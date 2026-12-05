import type {
  Category,
  CategoryGroup,
  DailyRecord,
  MarkdownCategorySummary,
  ParsedMarkdownDay,
} from '../types/pomodoro.ts';
import { formatMinutesFa, getJalaliInfoFromIso, toPersianDigits } from './jalali.ts';

export function summarizeDailyBlocks(
  blocks: DailyRecord['blocks'],
<<<<<<< HEAD
  catMap: Map<string, Category>,
  groupMap: Map<string, CategoryGroup>
): {
  totalPlannedBlocks: number;
  totalPlannedMinutes: number;
  totalCompletedBlocks: number;
  totalFocusMinutes: number;
  categories: MarkdownCategorySummary[];
} {
  let totalPlannedMinutes = 0;
  let totalCompletedBlocks = 0;
  let totalFocusMinutes = 0;

  const summaryMap = new Map<string, MarkdownCategorySummary>();

  for (const block of blocks) {
    const duration = block.durationMinutes || 25;
    totalPlannedMinutes += duration;

=======
  catMap: ReadonlyMap<string, Category>,
  groupMap: ReadonlyMap<string, CategoryGroup>
) {
  let totalPlannedMinutes = 0;
  let totalCompletedBlocks = 0;
  let totalFocusMinutes = 0;
  const summaryMap = new Map<string, MarkdownCategorySummary>();

  for (const block of blocks) {
>>>>>>> eaf0e2a (fix notion)
    const cat = catMap.get(block.categoryId);
    const group = cat ? groupMap.get(cat.groupId) : undefined;
    const groupName = group?.name ?? 'دسته‌بندی‌نشده';
    const categoryName = cat?.name ?? block.categoryId;
    const key = `${groupName}::${categoryName}`;
<<<<<<< HEAD

=======
    const minutes = block.durationMinutes || 25;
>>>>>>> eaf0e2a (fix notion)
    const existing = summaryMap.get(key) ?? {
      groupName,
      categoryName,
      plannedBlocks: 0,
      completedBlocks: 0,
      focusMinutes: 0,
    };
<<<<<<< HEAD

    existing.plannedBlocks += 1;
    if (block.status === 'completed') {
      totalCompletedBlocks += 1;
      totalFocusMinutes += duration;
      existing.completedBlocks += 1;
      existing.focusMinutes += duration;
    }

    summaryMap.set(key, existing);
  }

=======
    existing.plannedBlocks += 1;
    totalPlannedMinutes += minutes;
    if (block.status === 'completed') {
      existing.completedBlocks += 1;
      existing.focusMinutes += minutes;
      totalCompletedBlocks += 1;
      totalFocusMinutes += minutes;
    }
    summaryMap.set(key, existing);
  }
>>>>>>> eaf0e2a (fix notion)
  return {
    totalPlannedBlocks: blocks.length,
    totalPlannedMinutes,
    totalCompletedBlocks,
    totalFocusMinutes,
    categories: Array.from(summaryMap.values()),
  };
}

export function generateDailyMarkdown(
  record: DailyRecord,
  categories: Category[],
  groups: CategoryGroup[] = []
): string {
  const info = getJalaliInfoFromIso(record.date);
<<<<<<< HEAD
  const groupMap = new Map<string, CategoryGroup>(groups.map((g) => [g.id, g]));
  const catMap = new Map<string, Category>(categories.map((c) => [c.id, c]));

=======
  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const catMap = new Map(categories.map((c) => [c.id, c]));
>>>>>>> eaf0e2a (fix notion)
  const {
    totalPlannedBlocks: totalPlanned,
    totalCompletedBlocks: totalCompleted,
    totalFocusMinutes,
<<<<<<< HEAD
    categories: categorySummaries,
=======
    categories: summary,
>>>>>>> eaf0e2a (fix notion)
  } = summarizeDailyBlocks(record.blocks, catMap, groupMap);

  const savedAtIso = record.savedAt ?? new Date().toISOString();

  const lines: string[] = [
    '---',
    `date: ${record.date}`,
    `gregorian_date: ${record.gDate || info.gDate}`,
    `week_id: ${record.weekId || info.weekId}`,
    `weekday: ${record.weekdayName || info.weekdayName}`,
    `total_planned_blocks: ${totalPlanned}`,
    `total_completed_blocks: ${totalCompleted}`,
    `total_focus_minutes: ${totalFocusMinutes}`,
    `saved_at: ${savedAtIso}`,
  ];

  if (record.notionSyncedAt) {
    lines.push(`notion_synced_at: ${record.notionSyncedAt}`);
  }
  if (record.notionPageId) {
    lines.push(`notion_page_id: ${record.notionPageId}`);
  }

  lines.push('---', '');
  lines.push(`# گزارش تمرکز روزانه — ${info.formattedFa} (${record.date})`);
  lines.push('');
  lines.push(
    `- **تعداد بلوک‌های تکمیل‌شده:** ${toPersianDigits(totalCompleted)} از ${toPersianDigits(totalPlanned)} بلوک (۲۵ دقیقه‌ای)`
  );
  lines.push(
    `- **مجموع زمان تمرکز:** ${formatMinutesFa(totalFocusMinutes)} (${toPersianDigits(totalFocusMinutes)} دقیقه)`
  );
  lines.push('');
  lines.push('## خلاصه بر اساس دسته‌بندی');
  lines.push('| دسته‌بندی کلی | آیتم | بلوک برنامه‌ریزی‌شده | بلوک تکمیل‌شده | زمان تمرکز (دقیقه) |');
  lines.push('| --- | --- | --- | --- | --- |');

<<<<<<< HEAD
  if (categorySummaries.length === 0) {
    lines.push('| بدون دسته‌بندی | بدون بلوک | 0 | 0 | 0 |');
  } else {
    for (const item of categorySummaries) {
=======
  if (summary.length === 0) {
    lines.push('| بدون دسته‌بندی | بدون بلوک | 0 | 0 | 0 |');
  } else {
    for (const item of summary) {
>>>>>>> eaf0e2a (fix notion)
      lines.push(
        `| ${item.groupName.replace(/\|/g, '-')} | ${item.categoryName.replace(/\|/g, '-')} | ${item.plannedBlocks} | ${item.completedBlocks} | ${item.focusMinutes} |`
      );
    }
  }

  lines.push('');
  lines.push('## فهرست بلوک‌های ۲۵ دقیقه‌ای');
  if (record.blocks.length === 0) {
    lines.push('- هنوز بلوکی برای این روز ثبت نشده است.');
  } else {
    for (const block of record.blocks) {
      const cat = catMap.get(block.categoryId);
      const group = cat ? groupMap.get(cat.groupId) : undefined;
      const label = group ? `${group.name} / ${cat?.name ?? block.categoryId}` : cat?.name ?? block.categoryId;
      const check = block.status === 'completed' ? 'x' : ' ';
      const timePart = block.completedAt ? ` — تکمیل در ${block.completedAt}` : ' — در انتظار';
      const titlePart = block.title?.trim() ? ` — ${block.title.trim()}` : '';
      lines.push(
        `- [${check}] **${label}** (${block.durationMinutes || 25} دقیقه)${timePart}${titlePart}`
      );
    }
  }

  lines.push('');
  lines.push('## یادداشت روزانه');
  lines.push(record.dailyNote?.trim() ? record.dailyNote.trim() : 'بدون یادداشت.');
  lines.push('');

  return lines.join('\n');
}

export function parseDailyMarkdown(
  rawMarkdown: string,
  filename = ''
): ParsedMarkdownDay | null {
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(rawMarkdown);
  const meta: Record<string, string> = {};
  if (fmMatch) {
    for (const line of fmMatch[1].split(/\r?\n/)) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        const key = line.slice(0, idx).trim();
        const val = line.slice(idx + 1).trim();
        meta[key] = val;
      }
    }
  }

  const dateFromFile = filename.replace(/\.md$/i, '');
  const date = meta.date || (/^\d{4}-\d{2}-\d{2}$/.test(dateFromFile) ? dateFromFile : '');
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return null;
  }

  let info;
  try {
    info = getJalaliInfoFromIso(date);
  } catch {
    return null;
  }

  const categories: MarkdownCategorySummary[] = [];
  const tableMatch = /## خلاصه بر اساس دسته‌بندی\r?\n(\|[^\n]+)\r?\n\|[^\n]+\r?\n([\s\S]*?)(?=\r?\n## |\s*$)/.exec(
    rawMarkdown
  );
  if (tableMatch) {
    const headerLine = tableMatch[1];
    const isNewFormat = headerLine.includes('دسته‌بندی کلی') && headerLine.includes('آیتم');
    const rows = tableMatch[2].trim().split(/\r?\n/);
    for (const row of rows) {
      if (!row.startsWith('|')) continue;
      const cells = row
        .split('|')
        .slice(1, -1)
        .map((c) => c.trim());
      if (cells.length >= 5) {
        if (isNewFormat) {
          const [groupName, categoryName, plannedStr, completedStr, minStr] = cells;
          if (categoryName === 'بدون بلوک') continue;
          categories.push({
            groupName,
            categoryName,
            plannedBlocks: Number(plannedStr) || 0,
            completedBlocks: Number(completedStr) || 0,
            focusMinutes: Number(minStr) || 0,
          });
        } else {
          // Backward compatibility for legacy single-level table (دسته‌بندی | نوع | ...)
          const [categoryName, groupName, plannedStr, completedStr, minStr] = cells;
          if (categoryName === 'بدون بلوک') continue;
          categories.push({
            groupName: groupName || 'سایر',
            categoryName,
            plannedBlocks: Number(plannedStr) || 0,
            completedBlocks: Number(completedStr) || 0,
            focusMinutes: Number(minStr) || 0,
          });
        }
      }
    }
  }

  const blocks: ParsedMarkdownDay['blocks'] = [];
  const blockSectionMatch = /## فهرست بلوک‌های ۲۵ دقیقه‌ای\r?\n([\s\S]*?)(?=\r?\n## |\s*$)/.exec(
    rawMarkdown
  );
  if (blockSectionMatch) {
    for (const line of blockSectionMatch[1].split(/\r?\n/)) {
      const m = /^- \[(x| )\] \*\*(.+?)\*\* \((\d+) دقیقه\)(.*)$/.exec(line.trim());
      if (m) {
        const completed = m[1] === 'x';
        const fullLabel = m[2].trim();
        const slashIdx = fullLabel.indexOf(' / ');
        const groupName = slashIdx > 0 ? fullLabel.slice(0, slashIdx).trim() : undefined;
        const categoryName = slashIdx > 0 ? fullLabel.slice(slashIdx + 3).trim() : fullLabel;
        const durationMinutes = Number(m[3]) || 25;
        const rest = m[4] || '';
        let completedAt: string | undefined;
        let title: string | undefined;
        const parts = rest
          .split(' — ')
          .map((s) => s.trim())
          .filter(Boolean);
        for (const p of parts) {
          if (p.startsWith('تکمیل در ')) {
            completedAt = p.replace('تکمیل در ', '').trim();
          } else if (p !== 'در انتظار') {
            title = p;
          }
        }
        blocks.push({ groupName, categoryName, durationMinutes, completed, completedAt, title });
      }
    }
  }

  const noteMatch = /## یادداشت روزانه\r?\n([\s\S]*)$/.exec(rawMarkdown);
  const rawNote = noteMatch ? noteMatch[1].trim() : '';
  const dailyNote = rawNote === 'بدون یادداشت.' ? '' : rawNote;

  return {
    filename: filename || `${date}.md`,
    date,
    gDate: meta.gregorian_date || info.gDate,
    weekId: meta.week_id || info.weekId,
    weekdayName: meta.weekday || info.weekdayName,
    totalPlannedBlocks: Number(meta.total_planned_blocks) || blocks.length,
    totalCompletedBlocks:
      Number(meta.total_completed_blocks) || blocks.filter((b) => b.completed).length,
    totalFocusMinutes:
      Number(meta.total_focus_minutes) ||
      blocks.filter((b) => b.completed).reduce((s, b) => s + b.durationMinutes, 0),
    savedAt: meta.saved_at,
    notionSyncedAt: meta.notion_synced_at,
    notionPageId: meta.notion_page_id,
    categories,
    blocks,
    dailyNote,
    rawMarkdown,
  };
}
