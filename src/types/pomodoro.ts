export interface CategoryGroup {
  id: string;
  name: string;
  color: string;
  archived?: boolean;
}

export interface Category {
  id: string;
  groupId: string;
  name: string;
  color?: string;
  archived?: boolean;
}

export interface WeeklyBudget {
  weekId: string; // Saturday's Jalali ISO date, e.g. "1405-09-07"
  allocations: Record<string, number>; // item (category) id -> planned 25-min blocks for the week
  note?: string;
  updatedAt?: string;
}

export type BlockStatus = 'pending' | 'completed';

export interface DailyBlock {
  id: string;
  categoryId: string; // item id
  title?: string;
  durationMinutes: number;
  status: BlockStatus;
  completedAt?: string;
}

export interface DailyRecord {
  date: string; // Jalali ISO "1405-09-13"
  weekId: string; // Saturday's Jalali ISO "1405-09-07"
  gDate: string; // Gregorian ISO "2026-12-04"
  weekdayName: string;
  blocks: DailyBlock[];
  dailyNote: string;
  savedAt?: string;
  markdownFilename?: string;
  notionSyncedAt?: string;
  notionPageId?: string;
}

export interface MarkdownCategorySummary {
  groupName: string;
  categoryName: string;
  plannedBlocks: number;
  completedBlocks: number;
  focusMinutes: number;
}

export interface ParsedMarkdownDay {
  filename: string;
  date: string;
  gDate: string;
  weekId: string;
  weekdayName: string;
  totalPlannedBlocks: number;
  totalCompletedBlocks: number;
  totalFocusMinutes: number;
  savedAt?: string;
  notionSyncedAt?: string;
  notionPageId?: string;
  categories: MarkdownCategorySummary[];
  blocks: Array<{
    groupName?: string;
    categoryName: string;
    durationMinutes: number;
    completed: boolean;
    completedAt?: string;
    title?: string;
  }>;
  dailyNote: string;
  rawMarkdown: string;
}

export interface WeeklyReportSummary {
  weekId: string;
  days: Array<{
    date: string;
    weekdayName: string;
    gDate: string;
    hasSavedFile: boolean;
    filename?: string;
    plannedBlocks: number;
    plannedMinutes: number;
    completedBlocks: number;
    focusMinutes: number;
    categories: MarkdownCategorySummary[];
    notionSyncedAt?: string;
  }>;
  totalPlannedBlocks: number;
  totalCompletedBlocks: number;
  totalFocusMinutes: number;
  groupTotals: Array<{
    groupName: string;
    budgetBlocks: number;
    plannedBlocks: number;
    completedBlocks: number;
    focusMinutes: number;
    archived?: boolean;
  }>;
  categoryTotals: Array<{
    groupName: string;
    categoryName: string;
    budgetBlocks: number;
    plannedBlocks: number;
    completedBlocks: number;
    focusMinutes: number;
    archived?: boolean;
  }>;
}

export interface MonthlyReportSummary {
  jy: number;
  jm: number;
  monthName: string;
  daysInMonth: number;
  activeDaysCount: number;
  totalPlannedBlocks: number;
  totalCompletedBlocks: number;
  totalFocusMinutes: number;
  days: Array<{
    day: number;
    date: string;
    weekdayName: string;
    hasSavedFile: boolean;
    plannedBlocks: number;
    completedBlocks: number;
    focusMinutes: number;
  }>;
  groupTotals: Array<{
    groupName: string;
    plannedBlocks: number;
    completedBlocks: number;
    focusMinutes: number;
    archived?: boolean;
  }>;
  categoryTotals: Array<{
    groupName: string;
    categoryName: string;
    plannedBlocks: number;
    completedBlocks: number;
    focusMinutes: number;
    daysActive: number;
    archived?: boolean;
  }>;
}

export interface YearlyReportSummary {
  jy: number;
  activeDaysCount: number;
  totalPlannedBlocks: number;
  totalCompletedBlocks: number;
  totalFocusMinutes: number;
  months: Array<{
    jm: number;
    monthName: string;
    activeDaysCount: number;
    plannedBlocks: number;
    completedBlocks: number;
    focusMinutes: number;
  }>;
  groupTotals: Array<{
    groupName: string;
    plannedBlocks: number;
    completedBlocks: number;
    focusMinutes: number;
    archived?: boolean;
  }>;
  categoryTotals: Array<{
    groupName: string;
    categoryName: string;
    plannedBlocks: number;
    completedBlocks: number;
    focusMinutes: number;
    daysActive: number;
    archived?: boolean;
  }>;
}

export interface NotionStatus {
  connected: boolean;
  oauthConfigured: boolean;
  envTokenConfigured?: boolean;
  mode?: 'oauth' | 'token';
  workspaceName?: string;
  botName?: string;
  selectedTargetId?: string;
  selectedTargetTitle?: string;
  selectedTargetType?: 'database' | 'page';
}

export interface NotionTarget {
  id: string;
  title: string;
  type: 'database' | 'page';
  url?: string;
}

export interface NotionRestorablePage {
  id: string;
  title: string;
  detectedDate?: string;
  lastEditedTime: string;
  url?: string;
  alreadySavedLocally: boolean;
}
