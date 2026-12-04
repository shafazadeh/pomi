import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const workDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(workDir);
const base = 'http://127.0.0.1:3000';
const date = '1405-09-13';
const targetId = '42c9155c-1864-8075-aa33-d896b210b607';
const checkpoint = path.join(workDir, 'notion-test-page.json');
const baseline = path.join(workDir, 'before.md');
const file = path.join(workDir, 'data', 'daily', date + '.md');
const serverEntry = path.join(root, 'server.ts');

await new Promise((resolve, reject) => {
  const listener = net.createServer();
  listener.once('error', reject);
  listener.listen(3000, '0.0.0.0', () => listener.close(resolve));
});

const tsx = pathToFileURL(path.join(root, 'node_modules', 'tsx', 'dist', 'loader.mjs')).href;
const server = spawn(process.execPath, ['--import', tsx, serverEntry], {
  cwd: workDir,
  env: { ...process.env, NODE_ENV: 'production', DOTENV_CONFIG_PATH: path.join(root, '.env'), DOTENV_CONFIG_QUIET: 'true' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.pipe(process.stdout);
server.stderr.pipe(process.stderr);

let cookie = '';
async function request(method, route, body, expectedStatus = 200) {
  const response = await fetch(base + route, {
    method,
    headers: { 'Origin': base, 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });
  const data = await response.json();
  if (response.status !== expectedStatus) throw new Error(method + ' ' + route + ' → ' + response.status + ' ' + (data.error || ''));
  if (route === '/api/notion/connect-token') cookie = response.headers.get('set-cookie').split(';', 1)[0];
  return data;
}

const group = { id: 'test-group', name: 'آزمایش اتصال', color: '#2563EB' };
const category = { id: 'test-category', groupId: group.id, name: 'رفت و برگشت Notion' };
const blocks = [
  { id: 'test-completed', categoryId: category.id, title: 'بلوک تکمیل‌شده', durationMinutes: 25, status: 'completed', completedAt: '2026-12-04T07:30:00.000Z' },
  { id: 'test-pending', categoryId: category.id, title: 'بلوک در انتظار', durationMinutes: 35, status: 'pending' },
];
const dailyNote = [
  'این گزارش آزمایشی Pomi برای بررسی ارسال و بازیابی Markdown است.',
  ...Array.from({ length: 30 }, (_, i) => 'خط ' + (i + 1) + ' نمونهٔ فارسی برای بررسی کامل بودن یادداشت هنگام بازگشت از Notion.'),
  'پایان یادداشت آزمایشی',
].join('\n');

try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw new Error('Project server exited with code ' + server.exitCode);
    try {
      await request('GET', '/api/state');
      ready = true;
      break;
    } catch {
      await delay(250);
    }
  }
  assert(ready, 'Project server did not start');
  const savedRun = existsSync(checkpoint) ? JSON.parse(readFileSync(checkpoint, 'utf8')) : undefined;
  if (!savedRun && (!existsSync(baseline) || !existsSync(file))) {
    await request('PUT', '/api/taxonomy', { groups: [group], categories: [category] });
    const { markdown } = await request('POST', '/api/days/' + date + '/save-markdown', { blocks, dailyNote });
    assert.equal(readFileSync(file, 'utf8'), markdown);
    writeFileSync(baseline, markdown);
    console.log('Created local test Markdown through project API');
  }
  const connection = await request('POST', '/api/notion/connect-token', { useEnvToken: true });
  assert.equal(connection.connected, true);
  console.log('Connected through project API as ' + connection.botName + ' in ' + connection.workspaceName);
  assert(!savedRun || savedRun.targetId === targetId, 'Checkpoint belongs to another Notion page');
  const { targets } = await request('GET', '/api/notion/targets');
  const listedTarget = targets.find(candidate => candidate.id === targetId);
  const target = listedTarget ?? { id: targetId, title: 'pomi page', type: 'page' };
  console.log('Supplied page in project search: ' + Boolean(listedTarget));
  await request('POST', '/api/notion/target', target);
  const { pages: existingPages } = await request('GET', '/api/notion/pages');
  console.log('Verified read access to supplied page; child pages: ' + existingPages.length);
  let synced = savedRun;
  if (!synced) {
    const { notionPageId, notionUrl, ok } = await request('POST', '/api/notion/sync-day', { date });
    assert(ok && notionPageId);
    synced = { targetId: target.id, notionPageId, notionUrl };
    writeFileSync(checkpoint, JSON.stringify(synced));
  }
  console.log('Notion page: ' + synced.notionUrl);
  const { pages: restorablePages } = await request('GET', '/api/notion/pages');
  assert(restorablePages.some(page => page.id === synced.notionPageId && page.detectedDate === date));
  console.log('Test page is listed by project API');

  if (existsSync(file)) await request('DELETE', '/api/files/markdown/' + date);
  const store = path.join(workDir, 'data', 'store.json');
  if (existsSync(store)) unlinkSync(store);
  await request('GET', '/api/files/markdown/' + date, undefined, 404);
  const restored = await request('POST', '/api/notion/restore', { pageIds: [synced.notionPageId] });
  assert.equal(restored.restoredCount, 1);
  assert.deepEqual(restored.restoredDates, [date]);
  const record = restored.dailyRecords[date];
  const { content } = await request('GET', '/api/files/markdown/' + date);
  assert.equal(readFileSync(file, 'utf8'), content);
  writeFileSync(path.join(workDir, 'restored.md'), content);
  assert.equal(record.dailyNote, dailyNote);
  assert.equal(record.notionPageId, synced.notionPageId);
  assert.equal(record.blocks.length, blocks.length);
  for (const [i, block] of record.blocks.entries()) {
    const expected = blocks[i];
    for (const key of ['title', 'durationMinutes', 'status', 'completedAt']) assert.equal(block[key], expected[key]);
    const restoredCategory = restored.categories.find(candidate => candidate.id === block.categoryId);
    assert.equal(restoredCategory.name, category.name);
    assert.equal(restored.groups.find(candidate => candidate.id === restoredCategory.groupId).name, group.name);
  }
  const stripNotionMetadata = markdown => markdown.replace(/^(notion_synced_at|notion_page_id): .+\n/gm, '');
  assert.equal(stripNotionMetadata(content), readFileSync(baseline, 'utf8'));
  console.log('PASS: Restored 1 file, ' + record.blocks.length + ' blocks, and all ' + dailyNote.length + ' characters of the note; Markdown differs only in Notion metadata.');
} finally {
  server.kill();
}
