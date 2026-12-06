import 'dotenv/config';
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import * as XLSX from 'xlsx';

import type {
  Category,
  CategoryGroup,
  DailyRecord,
  MonthlyReportSummary,
  NotionRestorablePage,
  NotionStatus,
  NotionTarget,
  ParsedMarkdownDay,
  WeeklyBudget,
  WeeklyReportSummary,
  YearlyReportSummary,
} from './src/types/pomodoro.ts';
import {
  JALALI_MONTH_NAMES,
  formatMinutesFa,
  getJalaliInfoFromIso,
  getJalaliMonthDaysCount,
  getJalaliWeekDays,
  getWeekRangeLabelFa,
  pad2,
  toPersianDigits,
} from './src/utils/jalali.ts';
import {
  generateDailyMarkdown,
  parseDailyMarkdown,
  summarizeDailyBlocks,
} from './src/utils/markdown.ts';

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const userContext = new AsyncLocalStorage<string>();
const USERS_DIR = path.resolve(DATA_DIR, 'users');
const ACCOUNTS_PATH = path.resolve(DATA_DIR, 'accounts.json');
const sessions = new Map<string, { userId: string; expiresAt: number }>();
const loginAttempts = new Map<string, { count: number; until: number }>();
const SESSION_COOKIE = 'pomi_session';
type Account = { id: string; username: string; phone: string; salt: string; passwordHash: string };

function userPaths() {
  const userId = userContext.getStore();
  if (!userId) throw new Error('User context required');
  const directory = path.join(USERS_DIR, userId);
  return { directory, daily: path.join(directory, 'daily'), store: path.join(directory, 'store.json') };
}

function readAccounts(): Account[] {
  if (!fs.existsSync(ACCOUNTS_PATH)) return [];
  const accounts: unknown = JSON.parse(fs.readFileSync(ACCOUNTS_PATH, 'utf8'));
  if (!Array.isArray(accounts)) throw new Error('Invalid accounts file');
  return accounts as Account[];
}

function currentUser(req: Request): string | undefined {
  const sid = parseCookies(req)[SESSION_COOKIE];
  const session = sid && sessions.get(sid);
  if (!session) return undefined;
  if (session.expiresAt <= Date.now()) { sessions.delete(sid); return undefined; }
  return session.userId;
}

function setSession(req: Request, res: Response, userId: string): void {
  const old = parseCookies(req)[SESSION_COOKIE];
  if (old) sessions.delete(old);
  const sid = crypto.randomBytes(32).toString('hex');
  sessions.set(sid, { userId, expiresAt: Date.now() + 7 * 86400000 });
  res.cookie(SESSION_COOKIE, sid, { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/', maxAge: 7 * 86400000 });
}

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
const NOTION_COOKIE_NAME = 'nova_notion_sid';

interface AppStore {
  groups: CategoryGroup[];
  categories: Category[];
  weeklyBudgets: Record<string, WeeklyBudget>;
  dailyRecords: Record<string, DailyRecord>;
}

interface ExcelBackup extends AppStore {
  markdownByDate: Record<string, string>;
}

const EXCEL_BACKUP_SHEET = 'Pomi Backup v1';

function readExcelBackup(sheet: XLSX.WorkSheet): ExcelBackup {
  const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1 });
  if (rows.length === 0 || rows.some(([chunk]) => typeof chunk !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(chunk))) {
    throw new Error('Invalid Pomi backup data');
  }
  const backup = JSON.parse(
    Buffer.from(rows.map(([chunk]) => chunk).join(''), 'base64').toString('utf8')
  ) as ExcelBackup;

  const isMap = (value: unknown) => Boolean(value && typeof value === 'object' && !Array.isArray(value));
  if (
    !Array.isArray(backup?.groups) || backup.groups.some((group) =>
      typeof group?.id !== 'string' || typeof group.name !== 'string' || typeof group.color !== 'string'
    ) ||
    !Array.isArray(backup.categories) || backup.categories.some((category) =>
      typeof category?.id !== 'string' || typeof category.name !== 'string' || typeof category.groupId !== 'string'
    ) ||
    !isMap(backup.weeklyBudgets) || Object.entries(backup.weeklyBudgets).some(([weekId, budget]) =>
      !isValidJalaliDate(weekId) || budget?.weekId !== weekId || !isMap(budget.allocations) ||
      Object.values(budget.allocations).some((count) => !Number.isInteger(count) || count < 0)
    ) ||
    !isMap(backup.dailyRecords) || Object.entries(backup.dailyRecords).some(([date, day]) =>
      !isValidJalaliDate(date) || day?.date !== date || typeof day.dailyNote !== 'string' ||
      !Array.isArray(day.blocks) || day.blocks.some((block) =>
        typeof block?.id !== 'string' || typeof block.categoryId !== 'string' ||
        !Number.isFinite(block.durationMinutes) || !['pending', 'completed'].includes(block.status)
      )
    ) ||
    !isMap(backup.markdownByDate) || Object.entries(backup.markdownByDate).some(([date, markdown]) =>
      !isValidJalaliDate(date) || typeof markdown !== 'string' ||
      parseDailyMarkdown(markdown, `${date}.md`)?.date !== date
    )
  ) {
    throw new Error('Invalid Pomi backup structure');
  }
  return backup;
}

function mergeById<T extends { id: string }>(current: T[], imported: T[]): T[] {
  return [...new Map([...current, ...imported].map((item) => [item.id, item])).values()];
}

interface NotionSession {
  userId: string;
  accessToken: string;
  mode: 'oauth' | 'token';
  workspaceName?: string;
  botName?: string;
  selectedTargetId?: string;
  selectedTargetTitle?: string;
  selectedTargetType?: 'database' | 'page';
  createdAt: number;
}

const notionSessions = new Map<string, NotionSession>();
const oauthPendingStates = new Map<string, { expiresAt: number; userId: string }>();

function ensureDataDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const userId = userContext.getStore();
  if (userId) {
    fs.mkdirSync(userPaths().daily, { recursive: true });
  }
}

function readStore(): AppStore {
  ensureDataDirs();
  const STORE_PATH = userPaths().store;
  if (!fs.existsSync(STORE_PATH)) {
    const initial: AppStore = {
      groups: [],
      categories: [],
      weeklyBudgets: {},
      dailyRecords: {},
    };
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AppStore>;
    return {
      groups: Array.isArray(parsed.groups) ? parsed.groups : [],
      categories: Array.isArray(parsed.categories) ? parsed.categories : [],
      weeklyBudgets: parsed.weeklyBudgets && typeof parsed.weeklyBudgets === 'object'
        ? parsed.weeklyBudgets
        : {},
      dailyRecords: parsed.dailyRecords && typeof parsed.dailyRecords === 'object'
        ? parsed.dailyRecords
        : {},
    };
  } catch {
    return {
      groups: [],
      categories: [],
      weeklyBudgets: {},
      dailyRecords: {},
    };
  }
}

function writeStore(store: AppStore): void {
  ensureDataDirs();
  const STORE_PATH = userPaths().store;
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

function isValidJalaliDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  try {
    getJalaliInfoFromIso(date);
    return true;
  } catch {
    return false;
  }
}

function resolveDailyMarkdownPath(date: string): string | null {
  const DAILY_DIR = userPaths().daily;
  if (!isValidJalaliDate(date)) return null;
  const resolved = path.resolve(DAILY_DIR, `${date}.md`);
  if (!resolved.startsWith(DAILY_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function readAllSavedMarkdownDays(): ParsedMarkdownDay[] {
  ensureDataDirs();
  const DAILY_DIR = userPaths().daily;
  const files = fs.readdirSync(DAILY_DIR).filter((f) => f.endsWith('.md')).sort();
  const days: ParsedMarkdownDay[] = [];
  for (const filename of files) {
    const resolved = path.resolve(DAILY_DIR, filename);
    if (!resolved.startsWith(DAILY_DIR + path.sep)) continue;
    try {
      const content = fs.readFileSync(resolved, 'utf8');
      const parsed = parseDailyMarkdown(content, filename);
      if (parsed) {
        days.push(parsed);
      }
    } catch {
      // skip malformed files
    }
  }
  return days;
}

function importLegacyExcel(wb: XLSX.WorkBook, store: AppStore, markdownByDate: Map<string, string>) {
  const dailySheet = wb.Sheets['گزارش روزانه'] ?? wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(dailySheet);
  const groupByName = new Map<string, CategoryGroup>(store.groups.map((g) => [g.name, g]));
  const catByKey = new Map<string, Category>();
  for (const c of store.categories) {
    const gName = store.groups.find((g) => g.id === c.groupId)?.name ?? 'عمومی';
    catByKey.set(`${gName}::${c.name}`, c);
  }
  const palette = ['#DC2626', '#0D9488', '#D97706', '#BE185D', '#2563EB', '#7C3AED'];
  const ensureCategory = (groupName: string, itemName: string): Category => {
    let group = groupByName.get(groupName);
    if (!group) {
      group = {
        id: `grp-${crypto.randomUUID().slice(0, 8)}`,
        name: groupName,
        color: palette[store.groups.length % palette.length],
      };
      store.groups.push(group);
      groupByName.set(groupName, group);
    }
    const key = `${groupName}::${itemName}`;
    let category = catByKey.get(key);
    if (!category) {
      category = {
        id: `cat-${crypto.randomUUID().slice(0, 8)}`,
        groupId: group.id,
        name: itemName,
      };
      store.categories.push(category);
      catByKey.set(key, category);
    }
    return category;
  };

  const budgetSheet = wb.Sheets['بودجه هفتگی'];
  const importedWeeks = new Set<string>();
  if (budgetSheet) {
    for (const row of XLSX.utils.sheet_to_json<Record<string, unknown>>(budgetSheet)) {
      const weekId = String(row['شناسه هفته (شنبه)'] ?? '').trim();
      const itemName = String(row['آیتم'] ?? '').trim();
      const count = Number(row['بودجه هفتگی (بلوک ۲۵دقیقه‌ای)']);
      if (!isValidJalaliDate(weekId) || !itemName || itemName === '-' || !Number.isInteger(count) || count < 1 || count > 200) continue;
      const groupName = String(row['دسته‌بندی کلی'] ?? '').trim() || 'عمومی';
      const category = ensureCategory(groupName, itemName);
      const budget = store.weeklyBudgets[weekId] ?? { weekId, allocations: {} };
      budget.allocations[category.id] = count;
      budget.updatedAt = new Date().toISOString();
      store.weeklyBudgets[weekId] = budget;
      importedWeeks.add(weekId);
    }
  }

  let importedDays = 0;
  const rowsByDate = new Map<string, Array<Record<string, unknown>>>();
  for (const row of rows) {
    const dateStr = String(row['تاریخ شمسی'] || '').trim();
    if (!isValidJalaliDate(dateStr)) continue;
    const arr = rowsByDate.get(dateStr) ?? [];
    arr.push(row);
    rowsByDate.set(dateStr, arr);
  }

  for (const [dateStr, dayRows] of rowsByDate.entries()) {
    const info = getJalaliInfoFromIso(dateStr);
    const blocks: DailyRecord['blocks'] = [];
    let note = '';

    for (const row of dayRows) {
      if (typeof row['یادداشت'] === 'string' && row['یادداشت'].trim()) {
        note = row['یادداشت'].trim();
      }
      const groupName = String(row['دسته‌بندی کلی'] || row['نوع'] || '').trim() || 'عمومی';
      const itemName = String(row['آیتم'] || row['دسته‌بندی'] || '').trim();
      if (!itemName || itemName === '-') continue;
      const cat = ensureCategory(groupName, itemName);

      const planned = Math.max(0, Math.min(40, Number(row['بلوک برنامه‌ریزی‌شده']) || 0));
      const completed = Math.max(0, Math.min(planned, Number(row['بلوک تکمیل‌شده']) || 0));

      for (let i = 0; i < planned; i += 1) {
        blocks.push({
          id: `blk-${crypto.randomUUID().slice(0, 8)}`,
          categoryId: cat.id,
          durationMinutes: 25,
          status: i < completed ? 'completed' : 'pending',
          completedAt: i < completed ? 'واردشده از اکسل' : undefined,
        });
      }
    }

    if (blocks.length > 0 || note || dayRows.some((row) => row['آیتم'] === '-')) {
      const record: DailyRecord = {
        date: dateStr,
        weekId: info.weekId,
        gDate: info.gDate,
        weekdayName: info.weekdayName,
        blocks,
        dailyNote: note,
        savedAt: new Date().toISOString(),
        markdownFilename: `${dateStr}.md`,
      };
      store.dailyRecords[dateStr] = record;
      markdownByDate.set(dateStr, generateDailyMarkdown(record, store.categories, store.groups));
      importedDays += 1;
    }
  }

  return { importedDays, importedBudgets: importedWeeks.size };
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

function getNotionSessionId(req: Request): string | undefined {
  const cookies = parseCookies(req);
  return cookies[NOTION_COOKIE_NAME];
}

function getNotionSession(req: Request): NotionSession | undefined {
  const sid = getNotionSessionId(req);
  if (!sid) return undefined;
  const session = notionSessions.get(sid);
  return session?.userId === currentUser(req) ? session : undefined;
}

function setNotionSessionCookie(res: Response, sid: string): void {
  res.setHeader(
    'Set-Cookie',
    `${NOTION_COOKIE_NAME}=${encodeURIComponent(sid)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=2592000`
  );
}

function clearNotionSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${NOTION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
  );
}

function verifyRequestOrigin(req: Request): boolean {
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith === 'XMLHttpRequest') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host) as string | undefined;
  if (!origin || !host) return false;
  try {
    const originHost = new URL(origin).host;
    return originHost === host;
  } catch {
    return false;
  }
}

function getAppBaseUrl(req: Request): string {
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

async function notionFetch(
  token: string,
  endpoint: string,
  options: RequestInit = {}
): Promise<globalThis.Response> {
  return fetch(`${NOTION_API_BASE}${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_VERSION,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
}

function extractNotionTitle(obj: Record<string, unknown>): string {
  if (obj.object === 'database' && Array.isArray(obj.title)) {
    const text = (obj.title as Array<{ plain_text?: string }>)
      .map((t) => t.plain_text || '')
      .join('')
      .trim();
    return text || 'دیتابیس بدون عنوان';
  }
  if (obj.object === 'page' && obj.properties && typeof obj.properties === 'object') {
    const props = obj.properties as Record<string, Record<string, unknown>>;
    for (const prop of Object.values(props)) {
      if (prop.type === 'title' && Array.isArray(prop.title)) {
        const text = (prop.title as Array<{ plain_text?: string }>)
          .map((t) => t.plain_text || '')
          .join('')
          .trim();
        if (text) return text;
      }
    }
  }
  return 'صفحه بدون عنوان';
}

function buildWeeklyReport(
  weekId: string,
  store: AppStore,
  savedDays: ParsedMarkdownDay[],
  dailyRecords?: AppStore['dailyRecords']
): WeeklyReportSummary {
  const weekDays = getJalaliWeekDays(weekId);
  const savedMap = new Map<string, ParsedMarkdownDay>();
  for (const d of savedDays) {
    savedMap.set(d.date, d);
  }

  const groupMap = new Map<string, CategoryGroup>(store.groups.map((g) => [g.id, g]));
  const catMap = new Map(store.categories.map((c) => [c.id, c]));
  const groupArchivedByName = new Map<string, boolean>(
    store.groups.map((g) => [g.name, Boolean(g.archived)])
  );
  const itemArchivedByKey = new Map<string, boolean>();

  const budget = store.weeklyBudgets[weekId]?.allocations ?? {};
  const budgetByItemKey = new Map<string, number>();

  for (const cat of store.categories) {
    const grp = groupMap.get(cat.groupId);
    const groupName = grp?.name ?? 'دسته‌بندی‌نشده';
    const key = `${groupName}::${cat.name}`;
    const isArchived = Boolean(cat.archived || grp?.archived);
    itemArchivedByKey.set(key, isArchived);
    const b = budget[cat.id] || 0;
    if (b > 0 || !isArchived) {
      budgetByItemKey.set(key, b);
    }
  }

  const daysOut: WeeklyReportSummary['days'] = [];
  let totalPlannedBlocks = 0;
  let totalCompletedBlocks = 0;
  let totalFocusMinutes = 0;

  const aggMap = new Map<
    string,
    {
      groupName: string;
      categoryName: string;
      budgetBlocks: number;
      plannedBlocks: number;
      completedBlocks: number;
      focusMinutes: number;
      archived?: boolean;
    }
  >();

  for (const [key, budgetBlocks] of budgetByItemKey.entries()) {
    const [groupName, categoryName] = key.split('::');
    aggMap.set(key, {
      groupName,
      categoryName,
      budgetBlocks,
      plannedBlocks: 0,
      completedBlocks: 0,
      focusMinutes: 0,
      archived: itemArchivedByKey.get(key),
    });
  }

  for (const dayInfo of weekDays) {
    const saved = savedMap.get(dayInfo.isoJalali);
    const current = dailyRecords?.[dayInfo.isoJalali];
    const live = current ? summarizeDailyBlocks(current.blocks, catMap, groupMap) : undefined;
    const summary = live ?? saved;
    const plannedBlocks = summary?.totalPlannedBlocks ?? 0;
    const completedBlocks = summary?.totalCompletedBlocks ?? 0;
    const focusMinutes = summary?.totalFocusMinutes ?? 0;
    const categories = summary?.categories ?? [];
    const archivedMinutes = (saved?.blocks.reduce((sum, block) => sum + block.durationMinutes, 0) ?? 0)
      + Math.max(0, (saved?.totalPlannedBlocks ?? 0) - (saved?.blocks.length ?? 0)) * 25;
    const plannedMinutes = live?.totalPlannedMinutes ?? archivedMinutes;

    totalPlannedBlocks += plannedBlocks;
    totalCompletedBlocks += completedBlocks;
    totalFocusMinutes += focusMinutes;

    for (const c of categories) {
      const gName = c.groupName || 'دسته‌بندی‌نشده';
      const key = `${gName}::${c.categoryName}`;
      const existing = aggMap.get(key) ?? {
        groupName: gName,
        categoryName: c.categoryName,
        budgetBlocks: budgetByItemKey.get(key) ?? 0,
        plannedBlocks: 0,
        completedBlocks: 0,
        focusMinutes: 0,
        archived: itemArchivedByKey.get(key),
      };
      existing.plannedBlocks += c.plannedBlocks;
      existing.completedBlocks += c.completedBlocks;
      existing.focusMinutes += c.focusMinutes;
      aggMap.set(key, existing);
    }

    daysOut.push({
      date: dayInfo.isoJalali,
      weekdayName: dayInfo.weekdayName,
      gDate: dayInfo.gDate,
      hasSavedFile: Boolean(saved),
      filename: saved?.filename,
      plannedBlocks,
      plannedMinutes,
      completedBlocks,
      focusMinutes,
      categories,
      notionSyncedAt: saved?.notionSyncedAt,
    });
  }

  const categoryTotals = Array.from(aggMap.values());
  const groupAgg = new Map<
    string,
    {
      groupName: string;
      budgetBlocks: number;
      plannedBlocks: number;
      completedBlocks: number;
      focusMinutes: number;
      archived?: boolean;
    }
  >();
  for (const g of store.groups) {
    if (!g.archived) {
      groupAgg.set(g.name, {
        groupName: g.name,
        budgetBlocks: 0,
        plannedBlocks: 0,
        completedBlocks: 0,
        focusMinutes: 0,
        archived: false,
      });
    }
  }
  for (const item of categoryTotals) {
    const cur = groupAgg.get(item.groupName) ?? {
      groupName: item.groupName,
      budgetBlocks: 0,
      plannedBlocks: 0,
      completedBlocks: 0,
      focusMinutes: 0,
      archived: groupArchivedByName.get(item.groupName),
    };
    cur.budgetBlocks += item.budgetBlocks;
    cur.plannedBlocks += item.plannedBlocks;
    cur.completedBlocks += item.completedBlocks;
    cur.focusMinutes += item.focusMinutes;
    groupAgg.set(item.groupName, cur);
  }

  return {
    weekId,
    days: daysOut,
    totalPlannedBlocks,
    totalCompletedBlocks,
    totalFocusMinutes,
    groupTotals: Array.from(groupAgg.values()),
    categoryTotals,
  };
}

async function startServer(): Promise<void> {
  ensureDataDirs();
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));
  app.use((req, res, next) => {
    let pathname: string;
    try { pathname = decodeURIComponent(req.path).replace(/\\/g, '/'); } catch { res.sendStatus(400); return; }
    if (pathname.split('/').some((segment) => segment === 'data' || segment === '.git') || pathname.startsWith('/@fs/')) {
      res.sendStatus(404);
      return;
    }
    next();
  });

  app.use((req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.headers.origin;
      const host = req.headers.host;
      if (req.headers['sec-fetch-site'] === 'cross-site' || (origin && (!host || (() => {
        try { return new URL(origin).host !== host; } catch { return true; }
      })()))) {
        res.status(403).json({ error: 'درخواست نامعتبر است.' });
        return;
      }
    }
    next();
  });

  app.get('/api/auth/session', (req, res) => {
    const userId = currentUser(req);
    const account = userId && readAccounts().find((item) => item.id === userId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ user: account ? { username: account.username, phone: account.phone } : null });
  });

  app.post(['/api/auth/login', '/api/auth/register'], (req, res) => {
    const key = req.ip || 'unknown';
    const attempt = loginAttempts.get(key);
    if (attempt && attempt.until > Date.now() && attempt.count >= 10) {
      res.status(429).json({ error: 'تعداد تلاش‌ها زیاد است؛ چند دقیقه دیگر دوباره تلاش کنید.' });
      return;
    }
    loginAttempts.set(key, { count: attempt && attempt.until > Date.now() ? attempt.count + 1 : 1, until: attempt && attempt.until > Date.now() ? attempt.until : Date.now() + 15 * 60000 });
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().replace(/[۰-۹٠-٩]/g, (digit: string) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit) >= 0 ? '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit) : '٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).replace(/[\s-]/g, '') : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const accounts = readAccounts();
    if (req.path.endsWith('/register')) {
      if (!/^[a-z0-9_]{3,32}$/.test(username) || !/^09\d{9}$/.test(phone) || password.length < 8 || password.length > 128) {
        res.status(400).json({ error: 'نام کاربری باید ۳ تا ۳۲ حرف انگلیسی، عدد یا زیرخط باشد؛ شماره موبایل و رمز حداقل ۸ کاراکتری را بررسی کنید.' });
        return;
      }
      if (accounts.some((item) => item.username === username || item.phone === phone)) {
        res.status(409).json({ error: 'نام کاربری یا شماره موبایل قبلاً ثبت شده است.' });
        return;
      }
      const salt = crypto.randomBytes(16).toString('hex');
      const account: Account = { id: crypto.randomUUID(), username, phone, salt, passwordHash: crypto.scryptSync(password, salt, 64).toString('hex') };
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(ACCOUNTS_PATH, JSON.stringify([...accounts, account], null, 2), { mode: 0o600 });
      setSession(req, res, account.id);
      loginAttempts.delete(key);
      res.json({ user: { username, phone } });
      return;
    }
    const account = accounts.find((item) => item.username === username);
    const hash = crypto.scryptSync(password.slice(0, 128), account?.salt || '00000000000000000000000000000000', 64);
    if (!account || password.length > 128 || !crypto.timingSafeEqual(hash, Buffer.from(account.passwordHash, 'hex'))) {
      res.status(401).json({ error: 'نام کاربری یا رمز عبور نادرست است.' });
      return;
    }
    setSession(req, res, account.id);
    loginAttempts.delete(key);
    res.json({ user: { username: account.username, phone: account.phone } });
  });

  app.post('/api/auth/logout', (req, res) => {
    const sid = parseCookies(req)[SESSION_COOKIE];
    if (sid) sessions.delete(sid);
    const notionSid = getNotionSessionId(req);
    if (notionSid) notionSessions.delete(notionSid);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    clearNotionSessionCookie(res);
    res.json({ ok: true });
  });

  app.use(['/api', '/auth/notion'], (req, res, next) => {
    const userId = currentUser(req);
    if (!userId) { res.status(401).json({ error: 'ابتدا وارد حساب خود شوید.' }); return; }
    res.setHeader('Cache-Control', 'no-store');
    userContext.run(userId, next);
  });

  // Get full persisted application state + list of saved markdown files
  app.get('/api/state', (_req: Request, res: Response) => {
    const store = readStore();
    const savedFiles = readAllSavedMarkdownDays();
    res.json({
      groups: store.groups,
      categories: store.categories,
      weeklyBudgets: store.weeklyBudgets,
      dailyRecords: store.dailyRecords,
      savedFiles,
    });
  });

  // Save/update 2-level taxonomy (Main Categories + Items)
  app.put('/api/taxonomy', (req: Request, res: Response) => {
    const { groups, categories } = req.body as {
      groups?: CategoryGroup[];
      categories?: Category[];
    };
    if (!Array.isArray(groups) || !Array.isArray(categories)) {
      res.status(400).json({ error: 'ساختار دسته‌بندی‌ها نامعتبر است.' });
      return;
    }

    const cleanGroups: CategoryGroup[] = groups
      .filter((g) => g && typeof g.id === 'string' && typeof g.name === 'string' && g.name.trim())
      .map((g) => ({
        id: g.id.trim(),
        name: g.name.trim(),
        color: typeof g.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(g.color) ? g.color : '#DC2626',
        archived: Boolean(g.archived),
      }));

    const validGroupIds = new Set(cleanGroups.map((g) => g.id));
    const cleanCategories: Category[] = categories
      .filter(
        (c) =>
          c &&
          typeof c.id === 'string' &&
          typeof c.name === 'string' &&
          c.name.trim() &&
          typeof c.groupId === 'string' &&
          validGroupIds.has(c.groupId.trim())
      )
      .map((c) => ({
        id: c.id.trim(),
        groupId: c.groupId.trim(),
        name: c.name.trim(),
        color: typeof c.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c.color) ? c.color : undefined,
        archived: Boolean(c.archived),
      }));

    const store = readStore();
    store.groups = cleanGroups;
    store.categories = cleanCategories;
    writeStore(store);
    res.json({ groups: store.groups, categories: store.categories });
  });

  // Backward-compatible categories endpoint
  app.put('/api/categories', (req: Request, res: Response) => {
    const { categories } = req.body as { categories?: Category[] };
    if (!Array.isArray(categories)) {
      res.status(400).json({ error: 'فهرست آیتم‌ها نامعتبر است.' });
      return;
    }
    const store = readStore();
    store.categories = categories
      .filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string' && c.name.trim())
      .map((c) => ({
        id: c.id.trim(),
        groupId: typeof c.groupId === 'string' ? c.groupId.trim() : '',
        name: c.name.trim(),
        color: typeof c.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c.color) ? c.color : undefined,
        archived: Boolean(c.archived),
      }));
    writeStore(store);
    res.json({ categories: store.categories });
  });

  // Save weekly budget
  app.put('/api/budgets/:weekId', (req: Request, res: Response) => {
    const weekId = String(req.params.weekId || '');
    if (!isValidJalaliDate(weekId)) {
      res.status(400).json({ error: 'شناسه هفته شمسی نامعتبر است.' });
      return;
    }
    const { allocations, note } = req.body as {
      allocations?: Record<string, number>;
      note?: string;
    };
    const cleanAllocations: Record<string, number> = {};
    if (allocations && typeof allocations === 'object') {
      for (const [k, v] of Object.entries(allocations)) {
        const num = Math.max(0, Math.min(200, Math.floor(Number(v) || 0)));
        if (num > 0) {
          cleanAllocations[k] = num;
        }
      }
    }

    const store = readStore();
    const budget: WeeklyBudget = {
      weekId,
      allocations: cleanAllocations,
      note: typeof note === 'string' ? note.slice(0, 1000) : '',
      updatedAt: new Date().toISOString(),
    };
    store.weeklyBudgets[weekId] = budget;
    writeStore(store);
    res.json({ budget });
  });

  // Save daily draft / timer progress
  app.put('/api/days/:date', (req: Request, res: Response) => {
    const date = String(req.params.date || '');
    if (!isValidJalaliDate(date)) {
      res.status(400).json({ error: 'تاریخ شمسی نامعتبر است.' });
      return;
    }
    const info = getJalaliInfoFromIso(date);
    const body = req.body as Partial<DailyRecord>;
    const store = readStore();
    const prev = store.dailyRecords[date];

    const blocks = Array.isArray(body.blocks)
      ? body.blocks.map((b) => ({
          id: String(b.id || crypto.randomUUID()),
          categoryId: String(b.categoryId || ''),
          title: typeof b.title === 'string' ? b.title.slice(0, 120) : undefined,
          durationMinutes: Math.max(1, Math.min(180, Number(b.durationMinutes) || 25)),
          status: (b.status === 'completed' ? 'completed' : 'pending') as 'completed' | 'pending',
          completedAt: typeof b.completedAt === 'string' ? b.completedAt : undefined,
        }))
      : prev?.blocks ?? [];

    const record: DailyRecord = {
      date,
      weekId: info.weekId,
      gDate: info.gDate,
      weekdayName: info.weekdayName,
      blocks,
      dailyNote: typeof body.dailyNote === 'string' ? body.dailyNote.slice(0, 5000) : prev?.dailyNote ?? '',
      savedAt: prev?.savedAt,
      markdownFilename: prev?.markdownFilename,
      notionSyncedAt: prev?.notionSyncedAt,
      notionPageId: prev?.notionPageId,
    };

    store.dailyRecords[date] = record;
    writeStore(store);
    res.json({ record });
  });

  // Save daily record to a Jalali-dated .md file on disk
  app.post('/api/days/:date/save-markdown', (req: Request, res: Response) => {
    const date = String(req.params.date || '');
    const mdPath = resolveDailyMarkdownPath(date);
    if (!mdPath) {
      res.status(400).json({ error: 'تاریخ شمسی نامعتبر است.' });
      return;
    }

    const info = getJalaliInfoFromIso(date);
    const body = req.body as Partial<DailyRecord>;
    const store = readStore();
    const prev = store.dailyRecords[date];

    const blocks = Array.isArray(body.blocks)
      ? body.blocks.map((b) => ({
          id: String(b.id || crypto.randomUUID()),
          categoryId: String(b.categoryId || ''),
          title: typeof b.title === 'string' ? b.title.slice(0, 120) : undefined,
          durationMinutes: Math.max(1, Math.min(180, Number(b.durationMinutes) || 25)),
          status: (b.status === 'completed' ? 'completed' : 'pending') as 'completed' | 'pending',
          completedAt: typeof b.completedAt === 'string' ? b.completedAt : undefined,
        }))
      : prev?.blocks ?? [];

    const nowIso = new Date().toISOString();
    const filename = `${date}.md`;

    const record: DailyRecord = {
      date,
      weekId: info.weekId,
      gDate: info.gDate,
      weekdayName: info.weekdayName,
      blocks,
      dailyNote: typeof body.dailyNote === 'string' ? body.dailyNote.slice(0, 5000) : prev?.dailyNote ?? '',
      savedAt: nowIso,
      markdownFilename: filename,
      notionSyncedAt: prev?.notionSyncedAt,
      notionPageId: prev?.notionPageId,
    };

    const markdown = generateDailyMarkdown(record, store.categories, store.groups);
    fs.writeFileSync(mdPath, markdown, 'utf8');

    store.dailyRecords[date] = record;
    writeStore(store);

    res.json({
      record,
      markdown,
      filename,
      savedFiles: readAllSavedMarkdownDays(),
    });
  });

  // List saved .md files
  app.get('/api/files/markdown', (_req: Request, res: Response) => {
    const savedFiles = readAllSavedMarkdownDays();
    res.json({ files: savedFiles });
  });

  // Download or view specific .md file
  app.get('/api/files/markdown/:date', (req: Request, res: Response) => {
    const date = String(req.params.date || '').replace(/\.md$/i, '');
    const mdPath = resolveDailyMarkdownPath(date);
    if (!mdPath || !fs.existsSync(mdPath)) {
      res.status(404).json({ error: 'فایل Markdown برای این تاریخ پیدا نشد.' });
      return;
    }
    const content = fs.readFileSync(mdPath, 'utf8');
    if (req.query.download === '1') {
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${date}.md"`);
      res.send(content);
      return;
    }
    res.json({ filename: `${date}.md`, date, content });
  });

  // Delete saved .md file
  app.delete('/api/files/markdown/:date', (req: Request, res: Response) => {
    const date = String(req.params.date || '').replace(/\.md$/i, '');
    const mdPath = resolveDailyMarkdownPath(date);
    if (!mdPath) {
      res.status(400).json({ error: 'تاریخ نامعتبر است.' });
      return;
    }
    if (fs.existsSync(mdPath)) {
      fs.unlinkSync(mdPath);
    }
    const store = readStore();
    if (store.dailyRecords[date]) {
      delete store.dailyRecords[date].savedAt;
      delete store.dailyRecords[date].markdownFilename;
      writeStore(store);
    }
    res.json({ ok: true, savedFiles: readAllSavedMarkdownDays() });
  });

  // Weekly report generated directly from saved .md files
  app.get('/api/reports/weekly', (req: Request, res: Response) => {
    const weekId = String(req.query.weekId || '');
    if (!isValidJalaliDate(weekId)) {
      res.status(400).json({ error: 'شناسه هفته نامعتبر است.' });
      return;
    }
    const store = readStore();
    const savedDays = readAllSavedMarkdownDays();
    const report = buildWeeklyReport(weekId, store, savedDays);
    res.json({ report });
  });

  // Monthly Jalali report generated from saved .md files
  app.get('/api/reports/monthly', (req: Request, res: Response) => {
    const jy = Number(req.query.jy);
    const jm = Number(req.query.jm);
    if (!Number.isInteger(jy) || jy < 1300 || jy > 1500 || !Number.isInteger(jm) || jm < 1 || jm > 12) {
      res.status(400).json({ error: 'سال یا ماه شمسی نامعتبر است.' });
      return;
    }

    const store = readStore();
    const savedDays = readAllSavedMarkdownDays();
    const groupMap = new Map<string, CategoryGroup>(store.groups.map((g) => [g.id, g]));
    const groupArchivedByName = new Map<string, boolean>(
      store.groups.map((g) => [g.name, Boolean(g.archived)])
    );
    const itemArchivedByKey = new Map<string, boolean>();
    for (const cat of store.categories) {
      const grp = groupMap.get(cat.groupId);
      const gName = grp?.name ?? 'دسته‌بندی‌نشده';
      itemArchivedByKey.set(`${gName}::${cat.name}`, Boolean(cat.archived || grp?.archived));
    }

    const monthPrefix = `${jy}-${pad2(jm)}-`;
    const daysInMonth = getJalaliMonthDaysCount(jy, jm);
    const savedByDate = new Map<string, ParsedMarkdownDay>();
    for (const d of savedDays) {
      if (d.date.startsWith(monthPrefix)) {
        savedByDate.set(d.date, d);
      }
    }

    const daysOut: MonthlyReportSummary['days'] = [];
    let activeDaysCount = 0;
    let totalPlannedBlocks = 0;
    let totalCompletedBlocks = 0;
    let totalFocusMinutes = 0;

    const itemAgg = new Map<
      string,
      {
        groupName: string;
        categoryName: string;
        plannedBlocks: number;
        completedBlocks: number;
        focusMinutes: number;
        daysActive: number;
        archived?: boolean;
      }
    >();

    for (let dayNum = 1; dayNum <= daysInMonth; dayNum += 1) {
      const dateIso = `${jy}-${pad2(jm)}-${pad2(dayNum)}`;
      const info = getJalaliInfoFromIso(dateIso);
      const saved = savedByDate.get(dateIso);

      if (saved) {
        if (saved.totalCompletedBlocks > 0 || saved.totalPlannedBlocks > 0) {
          activeDaysCount += 1;
        }
        totalPlannedBlocks += saved.totalPlannedBlocks;
        totalCompletedBlocks += saved.totalCompletedBlocks;
        totalFocusMinutes += saved.totalFocusMinutes;

        for (const c of saved.categories) {
          const gName = c.groupName || 'دسته‌بندی‌نشده';
          const key = `${gName}::${c.categoryName}`;
          const cur = itemAgg.get(key) ?? {
            groupName: gName,
            categoryName: c.categoryName,
            plannedBlocks: 0,
            completedBlocks: 0,
            focusMinutes: 0,
            daysActive: 0,
            archived: itemArchivedByKey.get(key),
          };
          cur.plannedBlocks += c.plannedBlocks;
          cur.completedBlocks += c.completedBlocks;
          cur.focusMinutes += c.focusMinutes;
          if (c.completedBlocks > 0) cur.daysActive += 1;
          itemAgg.set(key, cur);
        }

        daysOut.push({
          day: dayNum,
          date: dateIso,
          weekdayName: info.weekdayName,
          hasSavedFile: true,
          plannedBlocks: saved.totalPlannedBlocks,
          completedBlocks: saved.totalCompletedBlocks,
          focusMinutes: saved.totalFocusMinutes,
        });
      } else {
        daysOut.push({
          day: dayNum,
          date: dateIso,
          weekdayName: info.weekdayName,
          hasSavedFile: false,
          plannedBlocks: 0,
          completedBlocks: 0,
          focusMinutes: 0,
        });
      }
    }

    const categoryTotals = Array.from(itemAgg.values());
    const groupAgg = new Map<
      string,
      {
        groupName: string;
        plannedBlocks: number;
        completedBlocks: number;
        focusMinutes: number;
        archived?: boolean;
      }
    >();
    for (const item of categoryTotals) {
      const cur = groupAgg.get(item.groupName) ?? {
        groupName: item.groupName,
        plannedBlocks: 0,
        completedBlocks: 0,
        focusMinutes: 0,
        archived: groupArchivedByName.get(item.groupName),
      };
      cur.plannedBlocks += item.plannedBlocks;
      cur.completedBlocks += item.completedBlocks;
      cur.focusMinutes += item.focusMinutes;
      groupAgg.set(item.groupName, cur);
    }

    const report: MonthlyReportSummary = {
      jy,
      jm,
      monthName: JALALI_MONTH_NAMES[jm - 1],
      daysInMonth,
      activeDaysCount,
      totalPlannedBlocks,
      totalCompletedBlocks,
      totalFocusMinutes,
      days: daysOut,
      groupTotals: Array.from(groupAgg.values()),
      categoryTotals,
    };

    res.json({ report });
  });

  // Yearly Jalali report generated from saved .md files
  app.get('/api/reports/yearly', (req: Request, res: Response) => {
    const jy = Number(req.query.jy);
    if (!Number.isInteger(jy) || jy < 1300 || jy > 1500) {
      res.status(400).json({ error: 'سال شمسی نامعتبر است.' });
      return;
    }

    const store = readStore();
    const savedDays = readAllSavedMarkdownDays();
    const groupMap = new Map<string, CategoryGroup>(store.groups.map((g) => [g.id, g]));
    const groupArchivedByName = new Map<string, boolean>(
      store.groups.map((g) => [g.name, Boolean(g.archived)])
    );
    const itemArchivedByKey = new Map<string, boolean>();
    for (const cat of store.categories) {
      const grp = groupMap.get(cat.groupId);
      const gName = grp?.name ?? 'دسته‌بندی‌نشده';
      itemArchivedByKey.set(`${gName}::${cat.name}`, Boolean(cat.archived || grp?.archived));
    }

    const yearPrefix = `${jy}-`;
    const monthsOut: YearlyReportSummary['months'] = Array.from({ length: 12 }, (_, i) => ({
      jm: i + 1,
      monthName: JALALI_MONTH_NAMES[i],
      activeDaysCount: 0,
      plannedBlocks: 0,
      completedBlocks: 0,
      focusMinutes: 0,
    }));

    let activeDaysCount = 0;
    let totalPlannedBlocks = 0;
    let totalCompletedBlocks = 0;
    let totalFocusMinutes = 0;

    const itemAgg = new Map<
      string,
      {
        groupName: string;
        categoryName: string;
        plannedBlocks: number;
        completedBlocks: number;
        focusMinutes: number;
        daysActive: number;
        archived?: boolean;
      }
    >();

    for (const day of savedDays) {
      if (!day.date.startsWith(yearPrefix)) continue;
      const jm = Number(day.date.slice(5, 7));
      if (jm < 1 || jm > 12) continue;
      const mBucket = monthsOut[jm - 1];

      if (day.totalCompletedBlocks > 0 || day.totalPlannedBlocks > 0) {
        activeDaysCount += 1;
        mBucket.activeDaysCount += 1;
      }
      totalPlannedBlocks += day.totalPlannedBlocks;
      totalCompletedBlocks += day.totalCompletedBlocks;
      totalFocusMinutes += day.totalFocusMinutes;

      mBucket.plannedBlocks += day.totalPlannedBlocks;
      mBucket.completedBlocks += day.totalCompletedBlocks;
      mBucket.focusMinutes += day.totalFocusMinutes;

      for (const c of day.categories) {
        const gName = c.groupName || 'دسته‌بندی‌نشده';
        const key = `${gName}::${c.categoryName}`;
        const cur = itemAgg.get(key) ?? {
          groupName: gName,
          categoryName: c.categoryName,
          plannedBlocks: 0,
          completedBlocks: 0,
          focusMinutes: 0,
          daysActive: 0,
          archived: itemArchivedByKey.get(key),
        };
        cur.plannedBlocks += c.plannedBlocks;
        cur.completedBlocks += c.completedBlocks;
        cur.focusMinutes += c.focusMinutes;
        if (c.completedBlocks > 0) cur.daysActive += 1;
        itemAgg.set(key, cur);
      }
    }

    const categoryTotals = Array.from(itemAgg.values());
    const groupAgg = new Map<
      string,
      {
        groupName: string;
        plannedBlocks: number;
        completedBlocks: number;
        focusMinutes: number;
        archived?: boolean;
      }
    >();
    for (const item of categoryTotals) {
      const cur = groupAgg.get(item.groupName) ?? {
        groupName: item.groupName,
        plannedBlocks: 0,
        completedBlocks: 0,
        focusMinutes: 0,
        archived: groupArchivedByName.get(item.groupName),
      };
      cur.plannedBlocks += item.plannedBlocks;
      cur.completedBlocks += item.completedBlocks;
      cur.focusMinutes += item.focusMinutes;
      groupAgg.set(item.groupName, cur);
    }

    const report: YearlyReportSummary = {
      jy,
      activeDaysCount,
      totalPlannedBlocks,
      totalCompletedBlocks,
      totalFocusMinutes,
      months: monthsOut,
      groupTotals: Array.from(groupAgg.values()),
      categoryTotals,
    };

    res.json({ report });
  });

  // All-time category totals parsed from all saved .md files
  app.get('/api/reports/totals', (_req: Request, res: Response) => {
    const savedDays = readAllSavedMarkdownDays();
    const store = readStore();
    const groupMap = new Map<string, CategoryGroup>(store.groups.map((g) => [g.id, g]));
    const groupArchivedByName = new Map<string, boolean>(
      store.groups.map((g) => [g.name, Boolean(g.archived)])
    );
    const itemArchivedByKey = new Map<string, boolean>();

    const catTotals = new Map<
      string,
      {
        groupName: string;
        categoryName: string;
        totalPlannedBlocks: number;
        totalCompletedBlocks: number;
        totalFocusMinutes: number;
        daysActive: number;
        archived?: boolean;
      }
    >();

    for (const cat of store.categories) {
      const grp = groupMap.get(cat.groupId);
      const gName = grp?.name ?? 'دسته‌بندی‌نشده';
      const key = `${gName}::${cat.name}`;
      const isArchived = Boolean(cat.archived || grp?.archived);
      itemArchivedByKey.set(key, isArchived);
      if (!isArchived) {
        catTotals.set(key, {
          groupName: gName,
          categoryName: cat.name,
          totalPlannedBlocks: 0,
          totalCompletedBlocks: 0,
          totalFocusMinutes: 0,
          daysActive: 0,
          archived: false,
        });
      }
    }

    for (const day of savedDays) {
      for (const c of day.categories) {
        const gName = c.groupName || 'دسته‌بندی‌نشده';
        const key = `${gName}::${c.categoryName}`;
        const current = catTotals.get(key) ?? {
          groupName: gName,
          categoryName: c.categoryName,
          totalPlannedBlocks: 0,
          totalCompletedBlocks: 0,
          totalFocusMinutes: 0,
          daysActive: 0,
          archived: itemArchivedByKey.get(key),
        };
        current.totalPlannedBlocks += c.plannedBlocks;
        current.totalCompletedBlocks += c.completedBlocks;
        current.totalFocusMinutes += c.focusMinutes;
        if (c.completedBlocks > 0) {
          current.daysActive += 1;
        }
        catTotals.set(key, current);
      }
    }

    const categoriesArr = Array.from(catTotals.values());
    const groupAgg = new Map<
      string,
      {
        groupName: string;
        totalPlannedBlocks: number;
        totalCompletedBlocks: number;
        totalFocusMinutes: number;
        archived?: boolean;
      }
    >();
    for (const g of store.groups) {
      if (!g.archived) {
        groupAgg.set(g.name, {
          groupName: g.name,
          totalPlannedBlocks: 0,
          totalCompletedBlocks: 0,
          totalFocusMinutes: 0,
          archived: false,
        });
      }
    }
    for (const item of categoriesArr) {
      const cur = groupAgg.get(item.groupName) ?? {
        groupName: item.groupName,
        totalPlannedBlocks: 0,
        totalCompletedBlocks: 0,
        totalFocusMinutes: 0,
        archived: groupArchivedByName.get(item.groupName),
      };
      cur.totalPlannedBlocks += item.totalPlannedBlocks;
      cur.totalCompletedBlocks += item.totalCompletedBlocks;
      cur.totalFocusMinutes += item.totalFocusMinutes;
      groupAgg.set(item.groupName, cur);
    }

    const totalMinutes = savedDays.reduce((s, d) => s + d.totalFocusMinutes, 0);
    const totalCompletedBlocks = savedDays.reduce((s, d) => s + d.totalCompletedBlocks, 0);

    res.json({
      totalSavedDays: savedDays.length,
      totalCompletedBlocks,
      totalFocusMinutes: totalMinutes,
      groups: Array.from(groupAgg.values()),
      categories: categoriesArr,
    });
  });

  // Export multi-sheet Excel (.xlsx) workbook from saved .md files & budgets
  app.get('/api/export/excel', (_req: Request, res: Response) => {
    const store = readStore();
    const savedDays = readAllSavedMarkdownDays();
    const groupById = new Map<string, CategoryGroup>(store.groups.map((g) => [g.id, g]));

    // Sheet 1: Daily breakdown per group & item
    const dailyRows: Array<Record<string, string | number>> = [];
    for (const day of savedDays) {
      if (day.categories.length === 0) {
        dailyRows.push({
          'تاریخ شمسی': day.date,
          'روز هفته': day.weekdayName,
          'شناسه هفته': day.weekId,
          'تاریخ میلادی': day.gDate,
          'دسته‌بندی کلی': '-',
          'آیتم': '-',
          'بلوک برنامه‌ریزی‌شده': day.totalPlannedBlocks,
          'بلوک تکمیل‌شده': day.totalCompletedBlocks,
          'دقایق تمرکز': day.totalFocusMinutes,
          'یادداشت': day.dailyNote || '',
        });
      } else {
        for (const c of day.categories) {
          dailyRows.push({
            'تاریخ شمسی': day.date,
            'روز هفته': day.weekdayName,
            'شناسه هفته': day.weekId,
            'تاریخ میلادی': day.gDate,
            'دسته‌بندی کلی': c.groupName || 'دسته‌بندی‌نشده',
            'آیتم': c.categoryName,
            'بلوک برنامه‌ریزی‌شده': c.plannedBlocks,
            'بلوک تکمیل‌شده': c.completedBlocks,
            'دقایق تمرکز': c.focusMinutes,
            'یادداشت': day.dailyNote || '',
          });
        }
      }
    }

    if (dailyRows.length === 0) {
      dailyRows.push({
        'تاریخ شمسی': '-',
        'روز هفته': '-',
        'شناسه هفته': '-',
        'تاریخ میلادی': '-',
        'دسته‌بندی کلی': '-',
        'آیتم': 'هنوز فایلی ذخیره نشده',
        'بلوک برنامه‌ریزی‌شده': 0,
        'بلوک تکمیل‌شده': 0,
        'دقایق تمرکز': 0,
        'یادداشت': '',
      });
    }

    // Sheet 2: Weekly budgets
    const budgetRows: Array<Record<string, string | number>> = [];
    const catById = new Map<string, Category>(store.categories.map((c) => [c.id, c]));
    for (const [weekId, wb] of Object.entries(store.weeklyBudgets)) {
      for (const [catId, blocks] of Object.entries(wb.allocations)) {
        const cat = catById.get(catId);
        const group = cat ? groupById.get(cat.groupId) : undefined;
        budgetRows.push({
          'شناسه هفته (شنبه)': weekId,
          'دسته‌بندی کلی': group?.name ?? 'دسته‌بندی‌نشده',
          'آیتم': cat?.name ?? catId,
          'بودجه هفتگی (بلوک ۲۵دقیقه‌ای)': blocks,
          'بودجه هفتگی (ساعت)': Number(((blocks * 25) / 60).toFixed(2)),
        });
      }
    }
    if (budgetRows.length === 0) {
      budgetRows.push({
        'شناسه هفته (شنبه)': '-',
        'دسته‌بندی کلی': '-',
        'آیتم': 'بودجه‌ای ثبت نشده',
        'بودجه هفتگی (بلوک ۲۵دقیقه‌ای)': 0,
        'بودجه هفتگی (ساعت)': 0,
      });
    }

    // Sheet 3: Total per group & item
    const catMap = new Map<string, { groupName: string; name: string; planned: number; completed: number; minutes: number }>();
    for (const day of savedDays) {
      for (const c of day.categories) {
        const gName = c.groupName || 'دسته‌بندی‌نشده';
        const key = `${gName}::${c.categoryName}`;
        const cur = catMap.get(key) ?? {
          groupName: gName,
          name: c.categoryName,
          planned: 0,
          completed: 0,
          minutes: 0,
        };
        cur.planned += c.plannedBlocks;
        cur.completed += c.completedBlocks;
        cur.minutes += c.focusMinutes;
        catMap.set(key, cur);
      }
    }
    const totalRows = Array.from(catMap.values()).map((val) => ({
      'دسته‌بندی کلی': val.groupName,
      'آیتم': val.name,
      'مجموع بلوک برنامه‌ریزی‌شده': val.planned,
      'مجموع بلوک تکمیل‌شده': val.completed,
      'مجموع دقایق': val.minutes,
      'مجموع ساعت': Number((val.minutes / 60).toFixed(2)),
    }));
    if (totalRows.length === 0) {
      totalRows.push({
        'دسته‌بندی کلی': '-',
        'آیتم': 'بدون داده',
        'مجموع بلوک برنامه‌ریزی‌شده': 0,
        'مجموع بلوک تکمیل‌شده': 0,
        'مجموع دقایق': 0,
        'مجموع ساعت': 0,
      });
    }

    // Sheet 4: Monthly Jalali summary
    const monthAgg = new Map<string, { ym: string; label: string; days: Set<string>; blocks: number; minutes: number }>();
    for (const day of savedDays) {
      const ym = day.date.slice(0, 7);
      const jyPart = ym.slice(0, 4);
      const jmNum = Number(ym.slice(5, 7));
      const mName = JALALI_MONTH_NAMES[jmNum - 1] || ym;
      const cur = monthAgg.get(ym) ?? {
        ym,
        label: `${mName} ${jyPart}`,
        days: new Set<string>(),
        blocks: 0,
        minutes: 0,
      };
      cur.days.add(day.date);
      cur.blocks += day.totalCompletedBlocks;
      cur.minutes += day.totalFocusMinutes;
      monthAgg.set(ym, cur);
    }
    const monthlyRows = Array.from(monthAgg.values())
      .sort((a, b) => b.ym.localeCompare(a.ym))
      .map((m) => ({
        'ماه شمسی': m.label,
        'کد ماه': m.ym,
        'تعداد روزهای ثبت‌شده': m.days.size,
        'مجموع بلوک تکمیل‌شده': m.blocks,
        'مجموع دقایق': m.minutes,
        'مجموع ساعت': Number((m.minutes / 60).toFixed(2)),
      }));
    if (monthlyRows.length === 0) {
      monthlyRows.push({
        'ماه شمسی': '-',
        'کد ماه': '-',
        'تعداد روزهای ثبت‌شده': 0,
        'مجموع بلوک تکمیل‌شده': 0,
        'مجموع دقایق': 0,
        'مجموع ساعت': 0,
      });
    }

    const wb = XLSX.utils.book_new();
    const wsDaily = XLSX.utils.json_to_sheet(dailyRows);
    const wsBudget = XLSX.utils.json_to_sheet(budgetRows);
    const wsTotals = XLSX.utils.json_to_sheet(totalRows);
    const wsMonthly = XLSX.utils.json_to_sheet(monthlyRows);

    XLSX.utils.book_append_sheet(wb, wsDaily, 'گزارش روزانه');
    XLSX.utils.book_append_sheet(wb, wsBudget, 'بودجه هفتگی');
    XLSX.utils.book_append_sheet(wb, wsTotals, 'مجموع دسته‌بندی‌ها');
    XLSX.utils.book_append_sheet(wb, wsMonthly, 'گزارش ماهانه شمسی');

    const backup: ExcelBackup = {
      ...store,
      markdownByDate: Object.fromEntries(savedDays.map((day) => [day.date, day.rawMarkdown])),
    };
    // Base64 chunks stay below Excel's per-cell text limit without splitting Unicode.
    const chunks = Buffer.from(JSON.stringify(backup), 'utf8').toString('base64').match(/.{1,16000}/g) ?? [];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(chunks.map((chunk) => [chunk])), EXCEL_BACKUP_SHEET);
    XLSX.utils.book_set_sheet_visibility(wb, EXCEL_BACKUP_SHEET, 1);

    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="pomodoro-records.xlsx"');
    res.send(buffer);
  });

  // Import Excel (.xlsx) backup
  app.post('/api/import/excel', (req: Request, res: Response) => {
    const { base64 } = req.body as { base64?: string };
    if (!base64 || typeof base64 !== 'string') {
      res.status(400).json({ error: 'فایل اکسل معتبر ارسال نشده است.' });
      return;
    }

    try {
      const buffer = Buffer.from(base64, 'base64');
      const wb = XLSX.read(buffer, { type: 'buffer' });
      const sheetName = wb.SheetNames[0];
      if (!sheetName) {
        res.status(400).json({ error: 'فایل اکسل خالی است.' });
        return;
      }

      const store = readStore();
      const markdownByDate = new Map<string, string>();
      let importedDays = 0;
      let importedBudgets = 0;
      let importedCategories = 0;
      const backupSheet = wb.Sheets[EXCEL_BACKUP_SHEET];
      if (backupSheet) {
        const backup = readExcelBackup(backupSheet);
        store.groups = mergeById(store.groups, backup.groups);
        store.categories = mergeById(store.categories, backup.categories);
        store.weeklyBudgets = { ...store.weeklyBudgets, ...backup.weeklyBudgets };
        store.dailyRecords = { ...store.dailyRecords, ...backup.dailyRecords };
        for (const [date, markdown] of Object.entries(backup.markdownByDate)) {
          markdownByDate.set(date, markdown);
        }
        importedDays = new Set([...Object.keys(backup.dailyRecords), ...markdownByDate.keys()]).size;
        importedBudgets = Object.keys(backup.weeklyBudgets).length;
        importedCategories = backup.groups.length + backup.categories.length;
      } else {
        const imported = importLegacyExcel(wb, store, markdownByDate);
        importedDays = imported.importedDays;
        importedBudgets = imported.importedBudgets;
      }

      if (importedDays + importedBudgets + importedCategories === 0) {
        res.status(400).json({ error: 'فایل اکسل روز، بودجه یا دسته‌بندی قابل بازیابی ندارد.' });
        return;
      }
      for (const [date, markdown] of markdownByDate) {
        const mdPath = resolveDailyMarkdownPath(date);
        if (mdPath) fs.writeFileSync(mdPath, markdown, 'utf8');
      }
      writeStore(store);
      res.json({
        importedDays,
        importedBudgets,
        importedCategories,
        ...store,
        savedFiles: readAllSavedMarkdownDays(),
      });
    } catch {
      res.status(400).json({ error: 'خطا در خواندن فایل اکسل. ساختار فایل را بررسی کنید.' });
    }
  });

  // =========================================================================
  // NOTION OAUTH & DIRECT INTEGRATION SYNC
  // =========================================================================

  app.get('/api/notion/status', (req: Request, res: Response) => {
    const oauthConfigured = Boolean(
      process.env.NOTION_CLIENT_ID && process.env.NOTION_CLIENT_SECRET
    );
    const envTokenConfigured = false;
    const session = getNotionSession(req);
    const status: NotionStatus = session
      ? {
          connected: true,
          oauthConfigured,
          envTokenConfigured,
          mode: session.mode,
          workspaceName: session.workspaceName,
          botName: session.botName,
          selectedTargetId: session.selectedTargetId,
          selectedTargetTitle: session.selectedTargetTitle,
          selectedTargetType: session.selectedTargetType,
        }
      : {
          connected: false,
          oauthConfigured,
          envTokenConfigured,
        };
    res.json(status);
  });

  app.get('/api/notion/auth/url', (req: Request, res: Response) => {
    const clientId = process.env.NOTION_CLIENT_ID;
    const clientSecret = process.env.NOTION_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      res.status(400).json({
        error: 'NOTION_CLIENT_ID و NOTION_CLIENT_SECRET تنظیم نشده‌اند. می‌توانید از توکن شخصی Integration در Notion استفاده کنید یا متغیرهای OAuth را در تنظیمات وارد نمایید.',
      });
      return;
    }

    const appUrl = getAppBaseUrl(req);
    const redirectUri = `${appUrl}/auth/notion/callback`;
    const state = crypto.randomBytes(24).toString('hex');
    oauthPendingStates.set(state, { expiresAt: Date.now() + 10 * 60 * 1000, userId: currentUser(req)! });

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      owner: 'user',
      redirect_uri: redirectUri,
      state,
    });

    res.json({
      url: `https://api.notion.com/v1/oauth/authorize?${params.toString()}`,
      redirectUri,
    });
  });

  app.get(['/auth/notion/callback', '/auth/notion/callback/'], async (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const errorParam = typeof req.query.error === 'string' ? req.query.error : '';

    if (errorParam) {
      res.send(`<!doctype html><html lang="fa" dir="rtl"><body><script>
        if (window.opener) {
          window.opener.postMessage({ type: 'NOTION_OAUTH_ERROR', error: ${JSON.stringify(errorParam)} }, '*');
          window.close();
        }
      </script><p>اتصال به Notion لغو شد.</p></body></html>`);
      return;
    }

    const pending = oauthPendingStates.get(state);
    oauthPendingStates.delete(state);
    if (!code || !pending || pending.expiresAt < Date.now() || pending.userId !== currentUser(req)) {
      res.status(400).send(`<!doctype html><html lang="fa" dir="rtl"><body><script>
        if (window.opener) {
          window.opener.postMessage({ type: 'NOTION_OAUTH_ERROR', error: 'invalid_state' }, '*');
          window.close();
        }
      </script><p>درخواست احراز هویت نامعتبر یا منقضی شده است.</p></body></html>`);
      return;
    }

    const clientId = process.env.NOTION_CLIENT_ID || '';
    const clientSecret = process.env.NOTION_CLIENT_SECRET || '';
    const appUrl = getAppBaseUrl(req);
    const redirectUri = `${appUrl}/auth/notion/callback`;

    try {
      const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
      const tokenRes = await fetch(`${NOTION_API_BASE}/oauth/token`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
        }),
      });

      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        workspace_name?: string;
        bot_id?: string;
        error?: string;
      };

      if (!tokenRes.ok || !tokenJson.access_token) {
        res.status(400).send(`<!doctype html><html lang="fa" dir="rtl"><body><script>
          if (window.opener) {
            window.opener.postMessage({ type: 'NOTION_OAUTH_ERROR', error: ${JSON.stringify(tokenJson.error || 'token_exchange_failed')} }, '*');
            window.close();
          }
        </script><p>خطا در دریافت توکن Notion.</p></body></html>`);
        return;
      }

      const sid = crypto.randomBytes(32).toString('hex');
      notionSessions.set(sid, {
        userId: currentUser(req)!,
        accessToken: tokenJson.access_token,
        mode: 'oauth',
        workspaceName: tokenJson.workspace_name || 'Notion Workspace',
        createdAt: Date.now(),
      });
      setNotionSessionCookie(res, sid);

      res.send(`<!doctype html><html lang="fa" dir="rtl"><body><script>
        if (window.opener) {
          window.opener.postMessage({ type: 'NOTION_OAUTH_SUCCESS' }, '*');
          window.close();
        } else {
          window.location.href = '/';
        }
      </script><p>اتصال به Notion با موفقیت انجام شد. این پنجره به‌زودی بسته می‌شود.</p></body></html>`);
    } catch {
      res.status(500).send('Notion OAuth Error');
    }
  });

  app.post('/api/notion/connect-token', async (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'درخواست نامعتبر است.' });
      return;
    }
    const { token, useEnvToken } = req.body as { token?: string; useEnvToken?: boolean };
    const cleanToken = useEnvToken
      ? ''
      : typeof token === 'string'
        ? token.trim()
        : '';
    if (!cleanToken) {
      res.status(400).json({ error: 'توکن Notion را وارد کنید.' });
      return;
    }

    try {
      const meRes = await notionFetch(cleanToken, '/users/me', { method: 'GET' });
      const meJson = (await meRes.json()) as {
        name?: string;
        bot?: { workspace_name?: string };
        message?: string;
      };
      if (!meRes.ok) {
        res.status(401).json({
          error: meJson.message || 'توکن Notion معتبر نیست یا دسترسی لازم را ندارد.',
        });
        return;
      }

      const sid = getNotionSessionId(req) || crypto.randomBytes(32).toString('hex');
      notionSessions.set(sid, {
        userId: currentUser(req)!,
        accessToken: cleanToken,
        mode: 'token',
        workspaceName: meJson.bot?.workspace_name || 'فضای کاری Notion',
        botName: meJson.name || 'Integration',
        createdAt: Date.now(),
      });
      setNotionSessionCookie(res, sid);

      res.json({
        connected: true,
        mode: 'token',
        workspaceName: meJson.bot?.workspace_name || 'فضای کاری Notion',
        botName: meJson.name || 'Integration',
      });
    } catch {
      res.status(502).json({ error: 'خطا در برقراری ارتباط با سرورهای Notion.' });
    }
  });

  app.post('/api/notion/disconnect', (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'درخواست نامعتبر است.' });
      return;
    }
    const sid = getNotionSessionId(req);
    if (sid) {
      notionSessions.delete(sid);
    }
    clearNotionSessionCookie(res);
    res.json({ connected: false });
  });

  app.get('/api/notion/targets', async (req: Request, res: Response) => {
    const session = getNotionSession(req);
    if (!session) {
      res.status(401).json({ error: 'ابتدا به حساب Notion متصل شوید.' });
      return;
    }
    try {
      const searchRes = await notionFetch(session.accessToken, '/search', {
        method: 'POST',
        body: JSON.stringify({
          page_size: 40,
          sort: { direction: 'descending', timestamp: 'last_edited_time' },
        }),
      });
      const data = (await searchRes.json()) as {
        results?: Array<Record<string, unknown>>;
        message?: string;
      };
      if (!searchRes.ok) {
        res.status(searchRes.status).json({ error: data.message || 'خطا در دریافت صفحات Notion.' });
        return;
      }

      const targets: NotionTarget[] = (data.results || [])
        .filter((r) => r.object === 'database' || r.object === 'page')
        .map((r) => ({
          id: String(r.id),
          title: extractNotionTitle(r),
          type: r.object === 'database' ? 'database' : 'page',
          url: typeof r.url === 'string' ? r.url : undefined,
        }));

      res.json({ targets });
    } catch {
      res.status(502).json({ error: 'خطا در ارتباط با Notion.' });
    }
  });

  app.post('/api/notion/target', (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'درخواست نامعتبر است.' });
      return;
    }
    const session = getNotionSession(req);
    if (!session) {
      res.status(401).json({ error: 'ابتدا به Notion متصل شوید.' });
      return;
    }
    const { id, title, type } = req.body as Partial<NotionTarget>;
    if (!id || !title || (type !== 'database' && type !== 'page')) {
      res.status(400).json({ error: 'مقصد Notion نامعتبر است.' });
      return;
    }
    session.selectedTargetId = id;
    session.selectedTargetTitle = title;
    session.selectedTargetType = type;
    res.json({
      selectedTargetId: id,
      selectedTargetTitle: title,
      selectedTargetType: type,
    });
  });

  app.post('/api/notion/sync-day', async (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'درخواست نامعتبر است.' });
      return;
    }
    const session = getNotionSession(req);
    if (!session) {
      res.status(401).json({ error: 'ابتدا به حساب Notion متصل شوید.' });
      return;
    }
    if (!session.selectedTargetId || !session.selectedTargetType) {
      res.status(400).json({ error: 'یک صفحه یا دیتابیس مقصد در Notion انتخاب کنید.' });
      return;
    }

    const { date } = req.body as { date?: string };
    if (!date || !isValidJalaliDate(date)) {
      res.status(400).json({ error: 'تاریخ شمسی نامعتبر است.' });
      return;
    }

    const store = readStore();
    const record = store.dailyRecords[date];
    if (!record) {
      res.status(404).json({ error: 'رکوردی برای این تاریخ وجود ندارد. ابتدا روز را ذخیره کنید.' });
      return;
    }

    const info = getJalaliInfoFromIso(date);
    const groupMap = new Map<string, CategoryGroup>(store.groups.map((g) => [g.id, g]));
    const catMap = new Map<string, Category>(store.categories.map((c) => [c.id, c]));
    const completedBlocks = record.blocks.filter((b) => b.status === 'completed');
    const totalMinutes = completedBlocks.reduce((s, b) => s + (b.durationMinutes || 25), 0);

    const pageTitle = `${date} — ${info.formattedFa} (${toPersianDigits(completedBlocks.length)} بلوک / ${formatMinutesFa(totalMinutes)})`;

    // Build Notion rich children blocks
    const children: Array<Record<string, unknown>> = [
      {
        object: 'block',
        type: 'callout',
        callout: {
          rich_text: [
            {
              type: 'text',
              text: {
                content: `تاریخ شمسی: ${info.formattedFa} (${date}) | بلوک‌های تکمیل‌شده: ${completedBlocks.length} از ${record.blocks.length} | مجموع تمرکز: ${totalMinutes} دقیقه`,
              },
            },
          ],
          icon: { type: 'emoji', emoji: '⏱️' },
        },
      },
      {
        object: 'block',
        type: 'heading_2',
        heading_2: {
          rich_text: [{ type: 'text', text: { content: 'خلاصه دسته‌بندی‌ها' } }],
        },
      },
    ];

    const catStats = new Map<string, { label: string; planned: number; completed: number; minutes: number }>();
    for (const blk of record.blocks) {
      const cat = catMap.get(blk.categoryId);
      const grp = cat ? groupMap.get(cat.groupId) : undefined;
      const label = grp ? `${grp.name} / ${cat?.name ?? blk.categoryId}` : cat?.name ?? blk.categoryId;
      const cur = catStats.get(label) ?? { label, planned: 0, completed: 0, minutes: 0 };
      cur.planned += 1;
      if (blk.status === 'completed') {
        cur.completed += 1;
        cur.minutes += blk.durationMinutes || 25;
      }
      catStats.set(label, cur);
    }

    for (const stat of catStats.values()) {
      children.push({
        object: 'block',
        type: 'bulleted_list_item',
        bulleted_list_item: {
          rich_text: [
            {
              type: 'text',
              text: {
                content: `${stat.label}: ${stat.completed} از ${stat.planned} بلوک (${stat.minutes} دقیقه)`,
              },
            },
          ],
        },
      });
    }

    children.push({
      object: 'block',
      type: 'heading_2',
      heading_2: {
        rich_text: [{ type: 'text', text: { content: 'بلوک‌های ۲۵ دقیقه‌ای' } }],
      },
    });

    for (const blk of record.blocks.slice(0, 60)) {
      const cat = catMap.get(blk.categoryId);
      const grp = cat ? groupMap.get(cat.groupId) : undefined;
      const name = grp ? `${grp.name} / ${cat?.name ?? blk.categoryId}` : cat?.name ?? blk.categoryId;
      const label = `${name} (${blk.durationMinutes || 25} دقیقه)${blk.title ? ` — ${blk.title}` : ''}${blk.completedAt ? ` — ${blk.completedAt}` : ''}`;
      children.push({
        object: 'block',
        type: 'to_do',
        to_do: {
          rich_text: [{ type: 'text', text: { content: label } }],
          checked: blk.status === 'completed',
        },
      });
    }

    if (record.dailyNote?.trim()) {
      children.push({
        object: 'block',
        type: 'heading_2',
        heading_2: {
          rich_text: [{ type: 'text', text: { content: 'یادداشت روزانه' } }],
        },
      });
      children.push({
        object: 'block',
        type: 'paragraph',
        paragraph: {
          rich_text: [{ type: 'text', text: { content: record.dailyNote.trim().slice(0, 1900) } }],
        },
      });
    }

    // Append collapsible toggle containing raw Markdown for lossless restore from Notion
    const rawMarkdownForNotion = generateDailyMarkdown(
      { ...record, savedAt: record.savedAt || new Date().toISOString() },
      store.categories,
      store.groups
    );
    const mdChunks: Array<{ type: 'text'; text: { content: string } }> = [];
    for (let i = 0; i < rawMarkdownForNotion.length; i += 1800) {
      mdChunks.push({
        type: 'text',
        text: { content: rawMarkdownForNotion.slice(i, i + 1800) },
      });
    }
    children.push({
      object: 'block',
      type: 'toggle',
      toggle: {
        rich_text: [{ type: 'text', text: { content: 'فایل Markdown خام (برای بازیابی در اپ)' } }],
        children: [
          {
            object: 'block',
            type: 'code',
            code: {
              language: 'markdown',
              rich_text: mdChunks.slice(0, 10),
            },
          },
        ],
      },
    });

    try {
      let parentPayload: Record<string, unknown>;
      let propertiesPayload: Record<string, unknown>;

      if (session.selectedTargetType === 'database') {
        const dbRes = await notionFetch(
          session.accessToken,
          `/databases/${session.selectedTargetId}`,
          { method: 'GET' }
        );
        const dbJson = (await dbRes.json()) as {
          properties?: Record<string, { type?: string }>;
          message?: string;
        };
        if (!dbRes.ok) {
          res.status(dbRes.status).json({
            error: dbJson.message || 'خطا در دسترسی به دیتابیس Notion.',
          });
          return;
        }
        let titlePropName = 'Name';
        if (dbJson.properties) {
          for (const [propName, propDef] of Object.entries(dbJson.properties)) {
            if (propDef.type === 'title') {
              titlePropName = propName;
              break;
            }
          }
        }
        parentPayload = { database_id: session.selectedTargetId };
        propertiesPayload = {
          [titlePropName]: {
            title: [{ type: 'text', text: { content: pageTitle } }],
          },
        };
        // Populate optional matching Date property if exists
        if (dbJson.properties) {
          for (const [propName, propDef] of Object.entries(dbJson.properties)) {
            if (propDef.type === 'date') {
              propertiesPayload[propName] = { date: { start: info.gDate } };
              break;
            }
          }
        }
      } else {
        parentPayload = { page_id: session.selectedTargetId };
        propertiesPayload = {
          title: [{ type: 'text', text: { content: pageTitle } }],
        };
      }

      // Archive previous Notion page for this date if re-syncing to avoid duplicates
      if (record.notionPageId) {
        try {
          await notionFetch(session.accessToken, `/pages/${record.notionPageId}`, {
            method: 'PATCH',
            body: JSON.stringify({ archived: true }),
          });
        } catch {
          // ignore if old page was manually deleted
        }
      }

      const createRes = await notionFetch(session.accessToken, '/pages', {
        method: 'POST',
        body: JSON.stringify({
          parent: parentPayload,
          properties: propertiesPayload,
          children: children.slice(0, 95),
        }),
      });
      const createJson = (await createRes.json()) as {
        id?: string;
        url?: string;
        message?: string;
      };

      if (!createRes.ok || !createJson.id) {
        res.status(createRes.status).json({
          error: createJson.message || 'ارسال صفحه به Notion با خطا مواجه شد.',
        });
        return;
      }

      const syncedAt = new Date().toISOString();
      record.notionSyncedAt = syncedAt;
      record.notionPageId = createJson.id;
      record.savedAt = record.savedAt || syncedAt;
      record.markdownFilename = record.markdownFilename || `${date}.md`;
      store.dailyRecords[date] = record;
      writeStore(store);

      const mdPath = resolveDailyMarkdownPath(date);
      if (mdPath) {
        fs.writeFileSync(
          mdPath,
          generateDailyMarkdown(record, store.categories, store.groups),
          'utf8'
        );
      }

      res.json({
        ok: true,
        notionPageId: createJson.id,
        notionUrl: createJson.url,
        notionSyncedAt: syncedAt,
        record,
        savedFiles: readAllSavedMarkdownDays(),
      });
    } catch {
      res.status(502).json({ error: 'خطا در همگام‌سازی با Notion.' });
    }
  });

  // List pages inside selected Notion target for restore
  app.get('/api/notion/pages', async (req: Request, res: Response) => {
    const session = getNotionSession(req);
    if (!session) {
      res.status(401).json({ error: 'ابتدا به حساب Notion متصل شوید.' });
      return;
    }
    if (!session.selectedTargetId || !session.selectedTargetType) {
      res.status(400).json({ error: 'یک صفحه یا دیتابیس مقصد در Notion انتخاب کنید.' });
      return;
    }

    try {
      const store = readStore();
      const pages: NotionRestorablePage[] = [];

      if (session.selectedTargetType === 'database') {
        const qRes = await notionFetch(
          session.accessToken,
          `/databases/${session.selectedTargetId}/query`,
          {
            method: 'POST',
            body: JSON.stringify({
              page_size: 100,
              sorts: [{ timestamp: 'last_edited_time', direction: 'descending' }],
            }),
          }
        );
        const qJson = (await qRes.json()) as {
          results?: Array<Record<string, unknown>>;
          message?: string;
        };
        if (!qRes.ok) {
          res.status(qRes.status).json({ error: qJson.message || 'خطا در خواندن دیتابیس Notion.' });
          return;
        }
        for (const p of qJson.results || []) {
          const title = extractNotionTitle(p);
          const dateMatch = /(\d{4}-\d{2}-\d{2})/.exec(title);
          const detectedDate =
            dateMatch && isValidJalaliDate(dateMatch[1]) ? dateMatch[1] : undefined;
          pages.push({
            id: String(p.id),
            title,
            detectedDate,
            lastEditedTime: String(p.last_edited_time || ''),
            url: typeof p.url === 'string' ? p.url : undefined,
            alreadySavedLocally: Boolean(detectedDate && store.dailyRecords[detectedDate]?.savedAt),
          });
        }
      } else {
        const chRes = await notionFetch(
          session.accessToken,
          `/blocks/${session.selectedTargetId}/children?page_size=100`,
          { method: 'GET' }
        );
        const chJson = (await chRes.json()) as {
          results?: Array<Record<string, unknown>>;
          message?: string;
        };
        if (!chRes.ok) {
          res.status(chRes.status).json({ error: chJson.message || 'خطا در خواندن صفحه Notion.' });
          return;
        }
        for (const blk of chJson.results || []) {
          if (blk.type === 'child_page') {
            const cp = blk.child_page as { title?: string } | undefined;
            const title = cp?.title || 'صفحه بدون عنوان';
            const dateMatch = /(\d{4}-\d{2}-\d{2})/.exec(title);
            const detectedDate =
              dateMatch && isValidJalaliDate(dateMatch[1]) ? dateMatch[1] : undefined;
            pages.push({
              id: String(blk.id),
              title,
              detectedDate,
              lastEditedTime: String(blk.last_edited_time || ''),
              alreadySavedLocally: Boolean(detectedDate && store.dailyRecords[detectedDate]?.savedAt),
            });
          }
        }
      }

      res.json({ pages });
    } catch {
      res.status(502).json({ error: 'خطا در خواندن صفحات Notion.' });
    }
  });

  // Restore daily .md files & records from Notion pages
  app.post('/api/notion/restore', async (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'درخواست نامعتبر است.' });
      return;
    }
    const session = getNotionSession(req);
    if (!session) {
      res.status(401).json({ error: 'ابتدا به حساب Notion متصل شوید.' });
      return;
    }

    const { pageIds } = req.body as { pageIds?: string[] };
    if (!Array.isArray(pageIds) || pageIds.length === 0) {
      res.status(400).json({ error: 'حداقل یک صفحه برای بازیابی انتخاب کنید.' });
      return;
    }

    const store = readStore();
    const palette = ['#DC2626', '#0D9488', '#D97706', '#BE185D', '#2563EB', '#7C3AED'];
    const groupByName = new Map<string, CategoryGroup>(store.groups.map((g) => [g.name, g]));
    const catByKey = new Map<string, Category>();
    for (const c of store.categories) {
      const gName = store.groups.find((g) => g.id === c.groupId)?.name ?? 'دسته‌بندی‌نشده';
      catByKey.set(`${gName}::${c.name}`, c);
    }

    const ensureItem = (groupName: string, itemName: string): Category => {
      const cleanGroup = groupName.trim() || 'بازیابی‌شده از نوشن';
      const cleanItem = itemName.trim() || 'بدون عنوان';
      let group = groupByName.get(cleanGroup);
      if (!group) {
        group = {
          id: `grp-${crypto.randomUUID().slice(0, 8)}`,
          name: cleanGroup,
          color: palette[store.groups.length % palette.length],
        };
        store.groups.push(group);
        groupByName.set(cleanGroup, group);
      }
      const key = `${cleanGroup}::${cleanItem}`;
      let cat = catByKey.get(key);
      if (!cat) {
        cat = {
          id: `cat-${crypto.randomUUID().slice(0, 8)}`,
          groupId: group.id,
          name: cleanItem,
        };
        store.categories.push(cat);
        catByKey.set(key, cat);
      }
      return cat;
    };

    const readRichText = (arr: unknown): string => {
      if (!Array.isArray(arr)) return '';
      return arr
        .map((t) => {
          const obj = t as { plain_text?: string; text?: { content?: string } };
          return obj.plain_text ?? obj.text?.content ?? '';
        })
        .join('');
    };

    const restoredDates: string[] = [];

    try {
      for (const pageId of pageIds.slice(0, 50)) {
        const pageRes = await notionFetch(session.accessToken, `/pages/${pageId}`, {
          method: 'GET',
        });
        if (!pageRes.ok) continue;
        const pageObj = (await pageRes.json()) as Record<string, unknown>;
        const pageTitle = extractNotionTitle(pageObj);

        const blocksRes = await notionFetch(
          session.accessToken,
          `/blocks/${pageId}/children?page_size=100`,
          { method: 'GET' }
        );
        if (!blocksRes.ok) continue;
        const blocksJson = (await blocksRes.json()) as {
          results?: Array<Record<string, unknown>>;
        };
        const topBlocks = blocksJson.results || [];

        // 1. Check for embedded raw Markdown code block (either top-level or inside toggle)
        let embeddedMarkdown = '';
        for (const blk of topBlocks) {
          if (blk.type === 'code') {
            const codeObj = blk.code as { rich_text?: unknown };
            const txt = readRichText(codeObj?.rich_text);
            if (txt.trim().startsWith('---')) {
              embeddedMarkdown = txt;
              break;
            }
          }
          if (blk.type === 'toggle' && blk.has_children) {
            const tRes = await notionFetch(
              session.accessToken,
              `/blocks/${String(blk.id)}/children?page_size=20`,
              { method: 'GET' }
            );
            if (tRes.ok) {
              const tJson = (await tRes.json()) as { results?: Array<Record<string, unknown>> };
              for (const child of tJson.results || []) {
                if (child.type === 'code') {
                  const codeObj = child.code as { rich_text?: unknown };
                  const txt = readRichText(codeObj?.rich_text);
                  if (txt.trim().startsWith('---')) {
                    embeddedMarkdown = txt;
                    break;
                  }
                }
              }
            }
          }
          if (embeddedMarkdown) break;
        }

        if (embeddedMarkdown) {
          const parsed = parseDailyMarkdown(embeddedMarkdown);
          if (parsed && isValidJalaliDate(parsed.date)) {
            const info = getJalaliInfoFromIso(parsed.date);
            const blocks: DailyRecord['blocks'] = parsed.blocks.map((b) => {
              const cat = ensureItem(b.groupName || 'بازیابی‌شده از نوشن', b.categoryName);
              return {
                id: `blk-${crypto.randomUUID().slice(0, 8)}`,
                categoryId: cat.id,
                title: b.title,
                durationMinutes: b.durationMinutes || 25,
                status: b.completed ? 'completed' : 'pending',
                completedAt: b.completedAt,
              };
            });

            const record: DailyRecord = {
              date: parsed.date,
              weekId: info.weekId,
              gDate: info.gDate,
              weekdayName: info.weekdayName,
              blocks,
              dailyNote: parsed.dailyNote,
              savedAt: parsed.savedAt || new Date().toISOString(),
              markdownFilename: `${parsed.date}.md`,
              notionSyncedAt: String(pageObj.last_edited_time || new Date().toISOString()),
              notionPageId: pageId,
            };

            store.dailyRecords[parsed.date] = record;
            const mdPath = resolveDailyMarkdownPath(parsed.date);
            if (mdPath) {
              fs.writeFileSync(
                mdPath,
                generateDailyMarkdown(record, store.categories, store.groups),
                'utf8'
              );
            }
            restoredDates.push(parsed.date);
            continue;
          }
        }

        // 2. Fallback: reconstruct from Notion to_do blocks + title date
        const dateMatch = /(\d{4}-\d{2}-\d{2})/.exec(pageTitle);
        const dateStr = dateMatch?.[1];
        if (!dateStr || !isValidJalaliDate(dateStr)) continue;

        const info = getJalaliInfoFromIso(dateStr);
        const blocks: DailyRecord['blocks'] = [];
        const noteLines: string[] = [];
        let inNoteSection = false;

        for (const blk of topBlocks) {
          if (blk.type === 'heading_2') {
            const headingTxt = readRichText(
              (blk.heading_2 as { rich_text?: unknown })?.rich_text
            );
            inNoteSection = headingTxt.includes('یادداشت');
            continue;
          }
          if (blk.type === 'to_do') {
            const todo = blk.to_do as { rich_text?: unknown; checked?: boolean };
            const txt = readRichText(todo?.rich_text);
            const m = /^(.+?)\s*\((\d+)\s*دقیقه\)(.*)$/.exec(txt.trim());
            let groupName = 'بازیابی‌شده از نوشن';
            let itemName = txt.trim();
            let duration = 25;
            let title: string | undefined;
            let completedAt: string | undefined;

            if (m) {
              const fullName = m[1].trim();
              const slashIdx = fullName.indexOf(' / ');
              if (slashIdx > 0) {
                groupName = fullName.slice(0, slashIdx).trim();
                itemName = fullName.slice(slashIdx + 3).trim();
              } else {
                itemName = fullName;
              }
              duration = Number(m[2]) || 25;
              const restParts = (m[3] || '')
                .split(' — ')
                .map((s) => s.trim())
                .filter(Boolean);
              for (const p of restParts) {
                if (/^\d{1,2}:\d{2}/.test(p)) {
                  completedAt = p;
                } else {
                  title = p;
                }
              }
            }

            const cat = ensureItem(groupName, itemName);
            blocks.push({
              id: `blk-${crypto.randomUUID().slice(0, 8)}`,
              categoryId: cat.id,
              title,
              durationMinutes: duration,
              status: todo?.checked ? 'completed' : 'pending',
              completedAt,
            });
          } else if (inNoteSection && blk.type === 'paragraph') {
            const pTxt = readRichText((blk.paragraph as { rich_text?: unknown })?.rich_text);
            if (pTxt.trim()) noteLines.push(pTxt.trim());
          }
        }

        const record: DailyRecord = {
          date: dateStr,
          weekId: info.weekId,
          gDate: info.gDate,
          weekdayName: info.weekdayName,
          blocks,
          dailyNote: noteLines.join('\n'),
          savedAt: new Date().toISOString(),
          markdownFilename: `${dateStr}.md`,
          notionSyncedAt: String(pageObj.last_edited_time || new Date().toISOString()),
          notionPageId: pageId,
        };

        store.dailyRecords[dateStr] = record;
        const mdPath = resolveDailyMarkdownPath(dateStr);
        if (mdPath) {
          fs.writeFileSync(
            mdPath,
            generateDailyMarkdown(record, store.categories, store.groups),
            'utf8'
          );
        }
        restoredDates.push(dateStr);
      }

      writeStore(store);
      res.json({
        restoredCount: restoredDates.length,
        restoredDates,
        groups: store.groups,
        categories: store.categories,
        dailyRecords: store.dailyRecords,
        savedFiles: readAllSavedMarkdownDays(),
      });
    } catch {
      res.status(502).json({ error: 'خطا در بازیابی اطلاعات از Notion.' });
    }
  });

  app.post('/api/notion/sync-week', async (req: Request, res: Response) => {
    if (!verifyRequestOrigin(req)) {
      res.status(403).json({ error: 'درخواست نامعتبر است.' });
      return;
    }
    const session = getNotionSession(req);
    if (!session) {
      res.status(401).json({ error: 'ابتدا به حساب Notion متصل شوید.' });
      return;
    }
    if (!session.selectedTargetId || !session.selectedTargetType) {
      res.status(400).json({ error: 'یک صفحه یا دیتابیس مقصد در Notion انتخاب کنید.' });
      return;
    }

    const { weekId } = req.body as { weekId?: string };
    if (!weekId || !isValidJalaliDate(weekId)) {
      res.status(400).json({ error: 'شناسه هفته شمسی نامعتبر است.' });
      return;
    }

    const store = readStore();
    const savedDays = readAllSavedMarkdownDays();
    const report = buildWeeklyReport(weekId, store, savedDays, store.dailyRecords);
    const rangeLabel = getWeekRangeLabelFa(weekId);
    const plannedMinutes = report.days.reduce((sum, day) => sum + day.plannedMinutes, 0);
    const pageTitle = `گزارش هفتگی ${rangeLabel} (برنامه: ${report.totalPlannedBlocks} بلوک، تکمیل: ${report.totalCompletedBlocks} بلوک)`;

    const children: Array<Record<string, unknown>> = [
      {
        object: 'block',
        type: 'callout',
        callout: {
          rich_text: [
            {
              type: 'text',
              text: {
                content: `بازه هفته (شنبه تا جمعه): ${rangeLabel} | برنامه: ${report.totalPlannedBlocks} بلوک (${plannedMinutes} دقیقه) | انجام‌شده: ${report.totalCompletedBlocks} بلوک (${report.totalFocusMinutes} دقیقه)`,
              },
            },
          ],
          icon: { type: 'emoji', emoji: '📊' },
        },
      },
      {
        object: 'block',
        type: 'heading_2',
        heading_2: {
          rich_text: [{ type: 'text', text: { content: 'بودجه، برنامه و عملکرد به تفکیک دسته‌بندی' } }],
        },
      },
      ...report.categoryTotals.map((c) => ({
        object: 'block',
        type: 'bulleted_list_item',
        bulleted_list_item: {
          rich_text: [
            {
              type: 'text',
              text: {
                content: `${c.groupName} / ${c.categoryName}: بودجه ${c.budgetBlocks} بلوک | برنامه ${c.plannedBlocks} بلوک | انجام‌شده ${c.completedBlocks} بلوک (${c.focusMinutes} دقیقه)`,
              },
            },
          ],
        },
      })),
      {
        object: 'block',
        type: 'heading_2',
        heading_2: {
          rich_text: [{ type: 'text', text: { content: 'جزئیات روزهای هفته' } }],
        },
      },
      ...report.days.map((day) => {
        const label = `${day.weekdayName} (${day.date})`;
        const items = day.categories.map((c) => `${c.groupName} / ${c.categoryName} × ${c.plannedBlocks}`);
        const details = items.length ? ` | ${items.join('، ')}` : '';
        const content = day.plannedBlocks > 0 || day.completedBlocks > 0
          ? `${label}: برنامه ${day.plannedBlocks} بلوک (${day.plannedMinutes} دقیقه) | انجام‌شده ${day.completedBlocks} بلوک (${day.focusMinutes} دقیقه)${details}`
          : `${label}: بدون برنامه`;
        return {
          object: 'block',
          type: 'bulleted_list_item',
          bulleted_list_item: {
            rich_text: (content.match(/.{1,900}/gsu) ?? []).map((chunk) => ({
              type: 'text',
              text: { content: chunk },
            })),
          },
        };
      }),
    ];

    try {
      let parentPayload: Record<string, unknown>;
      let propertiesPayload: Record<string, unknown>;

      if (session.selectedTargetType === 'database') {
        const dbRes = await notionFetch(
          session.accessToken,
          `/databases/${session.selectedTargetId}`,
          { method: 'GET' }
        );
        const dbJson = (await dbRes.json()) as {
          properties?: Record<string, { type?: string }>;
        };
        let titlePropName = 'Name';
        if (dbJson.properties) {
          for (const [propName, propDef] of Object.entries(dbJson.properties)) {
            if (propDef.type === 'title') {
              titlePropName = propName;
              break;
            }
          }
        }
        parentPayload = { database_id: session.selectedTargetId };
        propertiesPayload = {
          [titlePropName]: {
            title: [{ type: 'text', text: { content: pageTitle } }],
          },
        };
      } else {
        parentPayload = { page_id: session.selectedTargetId };
        propertiesPayload = {
          title: [{ type: 'text', text: { content: pageTitle } }],
        };
      }

      const createRes = await notionFetch(session.accessToken, '/pages', {
        method: 'POST',
        body: JSON.stringify({
          parent: parentPayload,
          properties: propertiesPayload,
          children,
        }),
      });
      const createJson = (await createRes.json()) as {
        id?: string;
        url?: string;
        message?: string;
      };
      if (!createRes.ok || !createJson.id) {
        res.status(createRes.status).json({
          error: createJson.message || 'خطا در ارسال گزارش هفتگی به Notion.',
        });
        return;
      }

      res.json({
        ok: true,
        notionPageId: createJson.id,
        notionUrl: createJson.url,
      });
    } catch {
      res.status(502).json({ error: 'خطا در همگام‌سازی گزارش هفتگی با Notion.' });
    }
  });

  // Vite middleware in development, static files in production
  if (process.env.NODE_ENV !== 'production' && !process.argv.includes('--production')) {
    const vite = await createViteServer({
      server: { middlewareMode: true, fs: { deny: ['.env', '.env.*', '**/data/**', '**/server.ts'] } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer();
