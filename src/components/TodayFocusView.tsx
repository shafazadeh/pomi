import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  FolderCog,
  Loader2,
  Minus,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type {
  Category,
  CategoryGroup,
  DailyBlock,
  DailyRecord,
  NotionStatus,
  WeeklyBudget,
} from '../types/pomodoro.ts';
import {
  formatMinutesFa,
  getJalaliInfoFromIso,
  getJalaliWeekDays,
  getWeekRangeLabelFa,
  shiftJalaliIso,
  toPersianDigits,
} from '../utils/jalali.ts';
import { generateDailyMarkdown } from '../utils/markdown.ts';
import type { BrowserNotificationPermission } from '../utils/sound.ts';
import { PomiMascot, PomiMiniTomato, type PomiMood } from './PomiMascot.tsx';
import { TaxonomyDrawer } from './TaxonomyDrawer.tsx';

export type TimerMode = 'focus' | 'shortBreak' | 'longBreak';

interface TodayFocusViewProps {
  selectedDate: string;
  todayDate: string;
  onSelectDate: (date: string) => void;
  groups: CategoryGroup[];
  categories: Category[];
  onSaveTaxonomy: (groups: CategoryGroup[], categories: Category[]) => Promise<void>;
  onOpenBudgetTab: () => void;
  weeklyBudgets: Record<string, WeeklyBudget>;
  dailyRecords: Record<string, DailyRecord>;
  currentRecord: DailyRecord;
  onUpdateRecord: (record: DailyRecord) => void;
  onSaveMarkdown: (record: DailyRecord) => Promise<void>;
  savingMarkdown: boolean;
  notionStatus: NotionStatus;
  onSyncDayToNotion: (date: string) => Promise<void>;
  syncingNotion: boolean;
  timerMode: TimerMode;
  secondsLeft: number;
  totalSeconds: number;
  isRunning: boolean;
  justCompletedSession: boolean;
  activeBlockId: string | null;
  onSelectTimerMode: (mode: TimerMode) => void;
  onToggleTimer: () => void;
  onStartBlock: (blockId: string) => void;
  onQuickFocus: (title?: string) => Promise<void>;
  onResetTimer: () => void;
  onSelectActiveBlock: (blockId: string | null) => void;
  onCompleteActiveBlockNow: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onTestSound: () => void;
  notificationPermission: BrowserNotificationPermission;
  onRequestNotificationPermission: () => Promise<void>;
}

export const TodayFocusView: React.FC<TodayFocusViewProps> = ({
  selectedDate,
  todayDate,
  onSelectDate,
  groups,
  categories,
  onSaveTaxonomy,
  onOpenBudgetTab,
  weeklyBudgets,
  dailyRecords,
  currentRecord,
  onUpdateRecord,
  onSaveMarkdown,
  savingMarkdown,
  notionStatus,
  onSyncDayToNotion,
  syncingNotion,
  timerMode,
  secondsLeft,
  totalSeconds,
  isRunning,
  justCompletedSession,
  activeBlockId,
  onSelectTimerMode,
  onToggleTimer,
  onStartBlock,
  onQuickFocus,
  onResetTimer,
  onSelectActiveBlock,
  onCompleteActiveBlockNow,
  soundEnabled,
  onToggleSound,
  onTestSound,
  notificationPermission,
  onRequestNotificationPermission,
}) => {
  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [blockTitleInput, setBlockTitleInput] = useState('');
  const [quickFocusTitle, setQuickFocusTitle] = useState('');
  const [startingQuickFocus, setStartingQuickFocus] = useState(false);
  const [requestingNotifications, setRequestingNotifications] = useState(false);

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [expandedActivities, setExpandedActivities] = useState<Record<string, boolean>>({});
  const [showNoteMenu, setShowNoteMenu] = useState(false);
  const [showMarkdownPreview, setShowMarkdownPreview] = useState(false);

  const selectedInfo = useMemo(() => getJalaliInfoFromIso(selectedDate), [selectedDate]);
  const weekDays = useMemo(() => getJalaliWeekDays(selectedInfo.weekId), [selectedInfo.weekId]);
  const weekRangeLabel = useMemo(
    () => getWeekRangeLabelFa(selectedInfo.weekId),
    [selectedInfo.weekId]
  );

  const activeGroups = useMemo(() => groups.filter((g) => !g.archived), [groups]);
  const groupMap = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);
  const activeItems = useMemo(() => categories.filter((c) => !c.archived), [categories]);
  const itemMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  // Keep quick-add select bound to a valid active item
  useEffect(() => {
    if (activeItems.length === 0) {
      if (selectedItemId) setSelectedItemId('');
      return;
    }
    const exists = activeItems.some((c) => c.id === selectedItemId);
    if (!exists) {
      setSelectedItemId(activeItems[0].id);
    }
  }, [activeItems, selectedItemId]);

  const currentBudget = weeklyBudgets[selectedInfo.weekId]?.allocations ?? {};

  const weeklyItemUsage = useMemo(() => {
    const usage = new Map<string, { planned: number; completed: number }>();
    for (const day of weekDays) {
      const rec = day.isoJalali === selectedDate ? currentRecord : dailyRecords[day.isoJalali];
      if (!rec) continue;
      for (const blk of rec.blocks) {
        const cur = usage.get(blk.categoryId) ?? { planned: 0, completed: 0 };
        cur.planned += 1;
        if (blk.status === 'completed') cur.completed += 1;
        usage.set(blk.categoryId, cur);
      }
    }
    return usage;
  }, [weekDays, selectedDate, currentRecord, dailyRecords]);

  // Group today's blocks into scannable activity cards (preserving insertion order)
  const activityCards = useMemo(() => {
    const order: string[] = [];
    const byCat = new Map<string, DailyBlock[]>();
    for (const blk of currentRecord.blocks) {
      if (!byCat.has(blk.categoryId)) {
        order.push(blk.categoryId);
        byCat.set(blk.categoryId, []);
      }
      byCat.get(blk.categoryId)!.push(blk);
    }
    return order.map((categoryId) => {
      const blocks = byCat.get(categoryId)!;
      const item = itemMap.get(categoryId);
      const group = item ? groupMap.get(item.groupId) : undefined;
      const completed = blocks.filter((b) => b.status === 'completed').length;
      const firstPending = blocks.find((b) => b.status === 'pending') ?? null;
      return {
        categoryId,
        item,
        group,
        blocks,
        completed,
        total: blocks.length,
        firstPending,
      };
    });
  }, [currentRecord.blocks, itemMap, groupMap]);

  const completedCount = currentRecord.blocks.filter((b) => b.status === 'completed').length;
  const totalBlocksCount = currentRecord.blocks.length;
  const completedMinutes = currentRecord.blocks
    .filter((b) => b.status === 'completed')
    .reduce((s, b) => s + (b.durationMinutes || 25), 0);

  const pendingBlocks = useMemo(
    () => currentRecord.blocks.filter((b) => b.status === 'pending'),
    [currentRecord.blocks]
  );

  const activeBlock = useMemo(
    () => currentRecord.blocks.find((b) => b.id === activeBlockId) ?? null,
    [currentRecord.blocks, activeBlockId]
  );
  const hasPendingBlock = Boolean(activeBlock && activeBlock.status === 'pending');

  const activeItem = activeBlock ? itemMap.get(activeBlock.categoryId) : undefined;
  const activeGroup = activeItem ? groupMap.get(activeItem.groupId) : undefined;

  // Mascot mood & status copy
  const mascotMood: PomiMood = useMemo(() => {
    if (timerMode !== 'focus') return 'break';
    if (justCompletedSession) return 'completed';
    if (isRunning) return 'focus';
    return 'ready';
  }, [timerMode, justCompletedSession, isRunning]);

  const timerStatusHeadline = useMemo(() => {
    if (timerMode !== 'focus') return 'وقت یه استراحت کوتاهه';
    if (justCompletedSession) return 'آفرین! یک جلسه تمرکز کامل شد';
    if (isRunning) return 'مشغول تمرکز...';
    return 'امروز روی چی تمرکز می‌کنیم؟';
  }, [timerMode, justCompletedSession, isRunning]);

  const minsStr = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secsStr = String(secondsLeft % 60).padStart(2, '0');
  const progressRatio = totalSeconds > 0 ? 1 - secondsLeft / totalSeconds : 0;
  const radius = 104;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progressRatio);

  const handleAddBlockForItem = (itemId: string, customTitle?: string) => {
    if (!itemId) return;
    const newBlock: DailyBlock = {
      id: `blk-${crypto.randomUUID().slice(0, 8)}`,
      categoryId: itemId,
      title: customTitle?.trim() || undefined,
      durationMinutes: 25,
      status: 'pending',
    };
    const updated: DailyRecord = {
      ...currentRecord,
      blocks: [...currentRecord.blocks, newBlock],
    };
    onUpdateRecord(updated);
    if (!activeBlockId) {
      onSelectActiveBlock(newBlock.id);
    }
  };

  const handleQuickAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItemId) {
      setIsDrawerOpen(true);
      return;
    }
    handleAddBlockForItem(selectedItemId, blockTitleInput);
    if (blockTitleInput.trim()) setBlockTitleInput('');
  };

  const handleRemoveLastPendingForItem = (itemId: string) => {
    const idx = [...currentRecord.blocks]
      .reverse()
      .findIndex((b) => b.categoryId === itemId && b.status === 'pending');
    if (idx === -1) return;
    const actualIdx = currentRecord.blocks.length - 1 - idx;
    const removed = currentRecord.blocks[actualIdx];
    if (removed && activeBlockId === removed.id) {
      onSelectActiveBlock(null);
    }
    onUpdateRecord({
      ...currentRecord,
      blocks: currentRecord.blocks.filter((_, i) => i !== actualIdx),
    });
  };

  const handleToggleBlockStatus = (blockId: string) => {
    const nowTime = new Date().toLocaleTimeString('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const nextBlocks: DailyBlock[] = currentRecord.blocks.map((b) => {
      if (b.id !== blockId) return b;
      if (b.status === 'completed') {
        return { ...b, status: 'pending', completedAt: undefined };
      }
      return { ...b, status: 'completed', completedAt: nowTime };
    });
    onUpdateRecord({ ...currentRecord, blocks: nextBlocks });
  };

  const handleDeleteBlock = (blockId: string) => {
    if (activeBlockId === blockId) {
      onSelectActiveBlock(null);
    }
    onUpdateRecord({
      ...currentRecord,
      blocks: currentRecord.blocks.filter((b) => b.id !== blockId),
    });
  };

  const handleStartQuickFocus = async (title?: string) => {
    if (startingQuickFocus) return;
    setStartingQuickFocus(true);
    try {
      await onQuickFocus(title ?? quickFocusTitle);
      setQuickFocusTitle('');
    } finally {
      setStartingQuickFocus(false);
    }
  };

  const generatedMarkdown = useMemo(
    () => generateDailyMarkdown(currentRecord, categories, groups),
    [currentRecord, categories, groups]
  );

  const handleDownloadMarkdown = () => {
    const blob = new Blob([generatedMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedDate}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Hero card ambient background based on current Pomodoro mode
  const heroBgClass =
    timerMode !== 'focus'
      ? 'bg-[var(--pomi-success-soft)]/55 border-[var(--pomi-success)]/30'
      : isRunning
        ? 'bg-[var(--pomi-accent-surface)]/45 border-[var(--pomi-primary)]/30'
        : 'bg-[var(--pomi-surface)] border-[var(--pomi-border)]';

  const dailyGoalCount = Math.max(totalBlocksCount, 4);
  const dailyProgressPct =
    totalBlocksCount > 0
      ? Math.round((completedCount / totalBlocksCount) * 100)
      : 0;

  return (
    <>
      <div className="grid grid-cols-1 items-start gap-4 sm:gap-6 lg:grid-cols-12">
        {/* =============================================================== */}
        {/* 1. HERO FOCUS TIMER (DOM-first so Mobile puts Timer at top!)     */}
        {/* =============================================================== */}
        <section
          aria-label="تایمر تمرکز پومودورو"
          className={`flex min-w-0 flex-col items-center rounded-[24px] border p-3 shadow-[var(--pomi-shadow-card)] transition-colors duration-300 sm:p-6 lg:sticky lg:top-6 lg:col-span-5 ${heroBgClass}`}
        >
          {/* Mode Segmented Switcher */}
          <div
            role="tablist"
            aria-label="حالت تایمر"
            className="grid w-full grid-cols-3 gap-1 rounded-[16px] border border-[var(--pomi-border)] bg-[var(--pomi-surface-muted)] p-1"
          >
            {(
              [
                { id: 'focus', label: 'تمرکز ۲۵د' },
                { id: 'shortBreak', label: 'استراحت ۵د' },
                { id: 'longBreak', label: 'استراحت ۱۵د' },
              ] as const
            ).map((mode) => {
              const active = timerMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectTimerMode(mode.id)}
                  className={`min-h-11 rounded-[12px] px-1 py-1.5 text-xs leading-tight font-semibold transition-colors sm:min-h-[38px] sm:px-2 ${
                    active
                      ? 'bg-[var(--pomi-surface)] text-[var(--pomi-text)] shadow-[var(--pomi-shadow-sm)]'
                      : 'text-[var(--pomi-text-secondary)] hover:text-[var(--pomi-text)]'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>

          {/* Pomi Mascot + Friendly Status */}
          <div className="mt-5 flex items-center gap-3 w-full justify-center">
            <PomiMascot mood={mascotMood} size={56} />
            <div className="text-right min-w-0">
              <p className="text-sm font-bold text-[var(--pomi-text)]">
                {timerStatusHeadline}
              </p>
              {timerMode === 'focus' && hasPendingBlock && activeBlock ? (
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--pomi-text-secondary)]">
                  <span
                    className="w-2.5 h-2.5 rounded-[4px] shrink-0"
                    style={{ backgroundColor: activeGroup?.color ?? '#FF6347' }}
                  />
                  {activeGroup && (
                    <>
                      <span>{activeGroup.name}</span>
                      <span aria-hidden="true">/</span>
                    </>
                  )}
                  <span className="font-semibold text-[var(--pomi-text)]">
                    {activeItem?.name ?? activeBlock.categoryId}
                  </span>
                  {activeBlock.title && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{activeBlock.title}</span>
                    </>
                  )}
                </div>
              ) : timerMode === 'focus' ? (
                <p className="mt-0.5 text-xs text-[var(--pomi-text-secondary)]">
                  یک فعالیت انتخاب کن یا با تمرکز سریع شروع کن
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-[var(--pomi-success-text)]">
                  یک لیوان آب یا چای بنوش و چشمات رو استراحت بده
                </p>
              )}
            </div>
          </div>

          {/* Pending Block Switcher if > 1 */}
          {timerMode === 'focus' && hasPendingBlock && pendingBlocks.length > 1 && activeBlock && (
            <div className="mt-3 w-full max-w-xs">
              <select
                value={activeBlock.id}
                disabled={isRunning}
                onChange={(e) => onSelectActiveBlock(e.target.value)}
                aria-label="تغییر بلوک فعال تایمر"
                className="w-full px-3 py-2 text-xs pomi-input disabled:opacity-60"
              >
                {pendingBlocks.map((blk, idx) => {
                  const it = itemMap.get(blk.categoryId);
                  const gr = it ? groupMap.get(it.groupId) : undefined;
                  const label = gr && it ? `${gr.name} / ${it.name}` : it?.name ?? blk.categoryId;
                  return (
                    <option key={blk.id} value={blk.id}>
                      بلوک {toPersianDigits(idx + 1)}: {label}
                      {blk.title ? ` (${blk.title})` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {/* Circular Timer */}
          <div className="relative my-4 flex aspect-square w-52 max-w-full items-center justify-center sm:my-5 sm:w-60">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 240 240" aria-hidden="true">
              <circle
                cx="120"
                cy="120"
                r={radius}
                fill="none"
                stroke="var(--pomi-surface-muted)"
                strokeWidth="10"
              />
              <circle
                cx="120"
                cy="120"
                r={radius}
                fill="none"
                stroke={timerMode === 'focus' ? 'var(--pomi-primary)' : 'var(--pomi-success)'}
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-all duration-300"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span
                dir="ltr"
                className="font-mono-tabular text-5xl font-bold tracking-tight text-[var(--pomi-text)]"
              >
                {minsStr}:{secsStr}
              </span>
              <span className="mt-2 text-xs font-medium text-[var(--pomi-text-secondary)]">
                {timerMode === 'focus' ? '۲۵ دقیقه تمرکز عمیق' : 'زمان استراحت'}
              </span>
            </div>
          </div>

          {/* Primary Controls or Instant Quick Focus */}
          {timerMode === 'focus' && !hasPendingBlock ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleStartQuickFocus();
              }}
              className="w-full space-y-2.5"
            >
              <input
                type="text"
                value={quickFocusTitle}
                onChange={(e) => setQuickFocusTitle(e.target.value)}
                placeholder="روی چی کار می‌کنی؟ (اختیاری)..."
                aria-label="عنوان تمرکز سریع"
                className="w-full px-3.5 py-2.5 text-xs pomi-input"
              />
              <div className="flex items-center gap-2.5">
                <button
                  type="submit"
                  disabled={startingQuickFocus}
                  className="pomi-btn-primary inline-flex min-h-[46px] min-w-0 flex-1 items-center justify-center gap-1.5 px-2 py-2.5 text-sm font-bold disabled:opacity-60 sm:gap-2 sm:px-5"
                >
                  {startingQuickFocus ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Zap className="w-4 h-4" />
                  )}
                  <span>{startingQuickFocus ? 'در حال شروع...' : 'شروع تمرکز سریع ۲۵د'}</span>
                </button>
                <button
                  type="button"
                  onClick={onResetTimer}
                  className="pomi-btn-secondary min-h-[46px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold"
                  title="ریست تایمر"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>ریست</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="w-full space-y-2.5">
              <div className="flex items-center gap-2.5 w-full">
                <button
                  type="button"
                  onClick={onToggleTimer}
                  className={`inline-flex min-h-[46px] min-w-0 flex-1 items-center justify-center gap-2 rounded-[14px] px-2 py-2.5 text-sm font-bold text-white transition-colors sm:px-5 ${
                    timerMode === 'focus'
                      ? 'bg-[var(--pomi-primary)] hover:bg-[var(--pomi-primary-hover)] active:bg-[var(--pomi-primary-active)]'
                      : 'bg-[var(--pomi-success)] hover:bg-[var(--pomi-success-hover)]'
                  }`}
                >
                  {isRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  <span>
                    {isRunning
                      ? 'توقف موقت'
                      : secondsLeft < totalSeconds
                        ? 'ادامه تایمر'
                        : 'شروع تمرکز'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onResetTimer}
                  className="pomi-btn-secondary min-h-[46px] inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-semibold whitespace-nowrap"
                  title="ریست تایمر"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>ریست</span>
                </button>
              </div>

              {timerMode === 'focus' && hasPendingBlock && (
                <button
                  type="button"
                  onClick={onCompleteActiveBlockNow}
                  className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 py-2 px-4 rounded-[14px] border border-[var(--pomi-success)]/35 bg-[var(--pomi-success-soft)] text-[var(--pomi-success-text)] hover:opacity-90 text-xs font-semibold transition-opacity"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>ثبت تکمیل همین بلوک</span>
                </button>
              )}
            </div>
          )}

          {/* Sound & Notification Controls */}
          <div className="mt-5 pt-4 border-t border-[var(--pomi-border)] w-full flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleSound}
                className="pomi-btn-secondary min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
              >
                {soundEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-[var(--pomi-primary)]" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-[var(--pomi-text-muted)]" />
                )}
                <span>{soundEnabled ? 'زنگ پایان: روشن' : 'زنگ پایان: خاموش'}</span>
              </button>
              {soundEnabled && (
                <button
                  type="button"
                  onClick={onTestSound}
                  className="min-h-[36px] px-2.5 py-1.5 rounded-[12px] text-[var(--pomi-text-secondary)] hover:text-[var(--pomi-text)] hover:bg-[var(--pomi-surface-muted)] transition-colors"
                >
                  تست صدا
                </button>
              )}
            </div>

            {notificationPermission === 'granted' ? (
              <span className="inline-flex items-center gap-1.5 text-[var(--pomi-success-text)] font-medium">
                <Bell className="w-3.5 h-3.5" />
                <span>اعلان مرورگر روشن</span>
              </span>
            ) : notificationPermission === 'default' ? (
              <button
                type="button"
                disabled={requestingNotifications}
                onClick={async () => {
                  setRequestingNotifications(true);
                  try {
                    await onRequestNotificationPermission();
                  } finally {
                    setRequestingNotifications(false);
                  }
                }}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] bg-[var(--pomi-accent-surface)] text-[var(--pomi-primary)] hover:opacity-90 disabled:opacity-60 font-semibold transition-opacity"
              >
                {requestingNotifications ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Bell className="w-3.5 h-3.5" />
                )}
                <span>{requestingNotifications ? 'در حال بررسی...' : 'روشن‌کردن اعلان مرورگر'}</span>
              </button>
            ) : notificationPermission === 'denied' ? (
              <span className="inline-flex items-center gap-1 text-[var(--pomi-text-muted)]">
                <BellOff className="w-3.5 h-3.5" />
                <span>اعلان مسدود است</span>
              </span>
            ) : null}
          </div>
        </section>

        {/* =============================================================== */}
        {/* 2. SECONDARY COLUMN: Plan -> Daily Progress -> Week -> Notes    */}
        {/* =============================================================== */}
        <div className="min-w-0 space-y-4 sm:space-y-6 lg:col-span-7">
          {/* 2A. Today's Plan (برنامه امروز) */}
          <section className="pomi-card space-y-5 p-3 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[var(--pomi-text)]">
                  برنامه امروز · {selectedInfo.weekdayName}
                </h2>
                <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5">
                  فعالیت‌هات رو انتخاب کن و با یک کلیک تایمر رو شروع کن
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsDrawerOpen(true)}
                  className="pomi-btn-secondary min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                >
                  <FolderCog className="w-3.5 h-3.5 text-[var(--pomi-primary)]" />
                  <span>مدیریت دسته‌بندی‌ها</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenBudgetTab}
                  className="min-h-[38px] px-2.5 py-1.5 rounded-[12px] text-xs font-medium text-[var(--pomi-text-secondary)] hover:text-[var(--pomi-primary)] hover:bg-[var(--pomi-surface-muted)] transition-colors whitespace-nowrap"
                >
                  بودجه هفتگی
                </button>
              </div>
            </div>

            {/* Fast Quick-Add Bar */}
            {activeItems.length > 0 ? (
              <form
                onSubmit={handleQuickAddSubmit}
                className="flex flex-col gap-2.5 rounded-[16px] border border-[var(--pomi-border)] bg-[var(--pomi-bg)] p-3 sm:flex-row sm:flex-wrap sm:items-center"
              >
                <select
                  value={selectedItemId}
                  onChange={(e) => setSelectedItemId(e.target.value)}
                  aria-label="انتخاب فعالیت از دسته‌بندی‌ها"
                  className="pomi-input w-full min-w-0 px-3 py-2.5 text-xs font-medium sm:w-auto sm:flex-1"
                >
                  {activeGroups.map((grp) => {
                    const grpItems = activeItems.filter((c) => c.groupId === grp.id);
                    if (grpItems.length === 0) return null;
                    return (
                      <optgroup key={grp.id} label={grp.name}>
                        {grpItems.map((it) => (
                          <option key={it.id} value={it.id}>
                            {grp.name} / {it.name}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>

                <input
                  type="text"
                  value={blockTitleInput}
                  onChange={(e) => setBlockTitleInput(e.target.value)}
                  placeholder="یادداشت کوتاه بلوک (اختیاری)..."
                  aria-label="عنوان جزئی بلوک"
                  className="pomi-input w-full min-w-0 px-3 py-2.5 text-xs sm:w-auto sm:flex-1"
                />

                <button
                  type="submit"
                  className="pomi-btn-primary inline-flex min-h-11 items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold whitespace-nowrap sm:min-h-10"
                >
                  <Plus className="w-4 h-4" />
                  <span>افزودن بلوک ۲۵د</span>
                </button>
              </form>
            ) : (
              <div className="p-4 rounded-[16px] bg-[var(--pomi-bg)] border border-[var(--pomi-border)] flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[var(--pomi-text-secondary)]">
                  می‌تونی دسته‌بندی بسازی یا مستقیم از «تمرکز سریع» تایمر رو روشن کنی.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsDrawerOpen(true)}
                    className="pomi-btn-secondary min-h-[38px] px-3 py-1.5 text-xs font-semibold"
                  >
                    ساخت دسته‌بندی
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStartQuickFocus()}
                    disabled={startingQuickFocus}
                    className="pomi-btn-primary min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold disabled:opacity-60"
                  >
                    {startingQuickFocus ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Zap className="w-3.5 h-3.5" />
                    )}
                    <span>{startingQuickFocus ? 'در حال آماده‌سازی...' : 'تمرکز سریع'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Quick-pick from this week's budget */}
            {activeItems.some((it) => (currentBudget[it.id] || 0) > 0) && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--pomi-text-secondary)]">
                  برداشت سریع از بودجه این هفته:
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeItems
                    .filter((it) => (currentBudget[it.id] || 0) > 0)
                    .map((it) => {
                      const budget = currentBudget[it.id] || 0;
                      const used = weeklyItemUsage.get(it.id)?.planned ?? 0;
                      const remaining = budget - used;
                      const grp = groupMap.get(it.groupId);
                      return (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => handleAddBlockForItem(it.id, blockTitleInput)}
                          className="pomi-btn-secondary inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium"
                          title={`افزودن یک بلوک ۲۵ دقیقه‌ای از «${it.name}» به امروز`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-[4px] shrink-0"
                            style={{ backgroundColor: grp?.color ?? '#FF6347' }}
                          />
                          <span className="font-semibold text-[var(--pomi-text)]">{it.name}</span>
                          <span className="text-[11px] text-[var(--pomi-text-secondary)] tabular-nums">
                            ({remaining > 0 ? `${toPersianDigits(remaining)} مانده` : `${toPersianDigits(used)}/${toPersianDigits(budget)}`})
                          </span>
                          <Plus className="w-3.5 h-3.5 text-[var(--pomi-primary)]" />
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            {/* Activity Cards or Friendly Empty State */}
            {activityCards.length === 0 ? (
              <div className="py-8 px-4 text-center flex flex-col items-center">
                <PomiMascot mood="empty" size={64} />
                <h3 className="mt-3 text-sm font-bold text-[var(--pomi-text)]">
                  هنوز برنامه‌ای برای امروز نداری
                </h3>
                <p className="mt-1 text-xs text-[var(--pomi-text-secondary)] max-w-sm leading-relaxed">
                  می‌تونی از کادر بالا یک بلوک ۲۵ دقیقه‌ای اضافه کنی یا همین الان بدون معطلی تمرکز رو شروع کنی.
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleStartQuickFocus()}
                    disabled={startingQuickFocus}
                    className="pomi-btn-primary min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-60"
                  >
                    {startingQuickFocus ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Zap className="w-4 h-4" />
                    )}
                    <span>{startingQuickFocus ? 'در حال آماده‌سازی...' : 'شروع تمرکز سریع ۲۵د'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsDrawerOpen(true)}
                    className="pomi-btn-secondary min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold"
                  >
                    <FolderCog className="w-4 h-4" />
                    <span>تعریف فعالیت‌ها</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {activityCards.map((card) => {
                  const pct =
                    card.total > 0 ? Math.round((card.completed / card.total) * 100) : 0;
                  const weekBudget = currentBudget[card.categoryId] || 0;
                  const weekUsed = weeklyItemUsage.get(card.categoryId)?.completed ?? 0;
                  const hasActiveTimerBlock = card.blocks.some((b) => b.id === activeBlockId);
                  const isExpanded = Boolean(expandedActivities[card.categoryId]);
                  const accentColor = card.group?.color ?? '#FF6347';

                  return (
                    <div
                      key={card.categoryId}
                      className={`rounded-[18px] border p-4 transition-colors ${
                        hasActiveTimerBlock
                          ? 'border-[var(--pomi-primary)]/45 bg-[var(--pomi-accent-surface)]/30'
                          : 'border-[var(--pomi-border)] bg-[var(--pomi-bg)]/50'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="w-3 h-3 rounded-[4px] shrink-0"
                              style={{ backgroundColor: accentColor }}
                            />
                            <h3 className="text-sm font-bold text-[var(--pomi-text)] truncate">
                              {card.item?.name ?? card.categoryId}
                            </h3>
                            {card.group && (
                              <>
                                <span className="text-xs text-[var(--pomi-text-muted)]" aria-hidden="true">
                                  ·
                                </span>
                                <span className="text-xs text-[var(--pomi-text-secondary)]">
                                  {card.group.name}
                                </span>
                              </>
                            )}
                            {(card.item?.archived || card.group?.archived) && (
                              <span className="text-[11px] text-[var(--pomi-text-muted)]">
                                (غیرفعال)
                              </span>
                            )}
                          </div>

                          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-[var(--pomi-text-secondary)] tabular-nums">
                            <span>
                              {toPersianDigits(card.completed)} از {toPersianDigits(card.total)} بلوک
                            </span>
                            {weekBudget > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  بودجه هفته: {toPersianDigits(weekUsed)}/{toPersianDigits(weekBudget)}
                                </span>
                              </>
                            )}
                          </div>

                          {(() => {
                            const notes = Array.from(
                              new Set(
                                card.blocks
                                  .map((b) => b.title?.trim())
                                  .filter((t): t is string => Boolean(t))
                              )
                            );
                            if (notes.length === 0) return null;
                            return (
                              <div className="mt-1 text-[11px] text-[var(--pomi-text-secondary)] truncate">
                                توضیحات: {notes.join('، ')}
                              </div>
                            );
                          })()}
                        </div>

                        {/* Direct Activity Controls */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          {card.firstPending && (
                            <button
                              type="button"
                              onClick={() => onStartBlock(card.firstPending!.id)}
                              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[12px] text-xs font-semibold transition-colors whitespace-nowrap ${
                                hasActiveTimerBlock && isRunning
                                  ? 'bg-[var(--pomi-accent-surface)] text-[var(--pomi-primary)] border border-[var(--pomi-primary)]/30'
                                  : 'pomi-btn-primary'
                              }`}
                            >
                              <Play className="w-3.5 h-3.5" />
                              <span>
                                {hasActiveTimerBlock && isRunning ? 'در حال تمرکز' : 'شروع تمرکز'}
                              </span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleRemoveLastPendingForItem(card.categoryId)}
                            disabled={!card.firstPending}
                            className="pomi-btn-secondary w-9 h-9 inline-flex items-center justify-center disabled:opacity-35"
                            aria-label={`کم کردن یک بلوک ${card.item?.name ?? ''}`}
                            title="کم کردن یک بلوک"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleAddBlockForItem(card.categoryId)}
                            className="pomi-btn-secondary w-9 h-9 inline-flex items-center justify-center"
                            aria-label={`افزودن یک بلوک ${card.item?.name ?? ''}`}
                            title="افزودن یک بلوک ۲۵د"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedActivities((prev) => ({
                                ...prev,
                                [card.categoryId]: !prev[card.categoryId],
                              }))
                            }
                            aria-expanded={isExpanded}
                            aria-label="جزئیات بلوک‌ها"
                            className="pomi-btn-secondary w-9 h-9 inline-flex items-center justify-center"
                            title="نمایش یا مدیریت بلوک‌ها"
                          >
                            <ChevronDown
                              className={`w-4 h-4 transition-transform ${
                                isExpanded ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                        </div>
                      </div>

                      {/* Tomato indicators + slim progress bar */}
                      <div className="mt-3 flex items-center gap-3">
                        <div className="flex flex-wrap items-center gap-1" aria-hidden="true">
                          {card.blocks.slice(0, 12).map((blk) => (
                            <PomiMiniTomato
                              key={blk.id}
                              size={17}
                              completed={blk.status === 'completed'}
                            />
                          ))}
                          {card.blocks.length > 12 && (
                            <span className="text-[11px] text-[var(--pomi-text-secondary)] tabular-nums">
                              +{toPersianDigits(card.blocks.length - 12)}
                            </span>
                          )}
                        </div>
                        <div className="flex-1 h-1.5 rounded-full bg-[var(--pomi-surface-muted)] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${pct}%`,
                              backgroundColor:
                                pct === 100 ? 'var(--pomi-success)' : accentColor,
                            }}
                          />
                        </div>
                      </div>

                      {/* Expanded Individual Blocks List */}
                      {isExpanded && (
                        <div className="mt-3 pt-3 border-t border-[var(--pomi-border)] space-y-1.5">
                          {card.blocks.map((blk, idx) => {
                            const done = blk.status === 'completed';
                            const isSelectedBlock = blk.id === activeBlockId;
                            return (
                              <div
                                key={blk.id}
                                className="flex items-center justify-between gap-2 py-1.5 px-2 rounded-[10px] hover:bg-[var(--pomi-surface)] transition-colors text-xs"
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleBlockStatus(blk.id)}
                                    aria-label={
                                      done ? 'برگشت به حالت در انتظار' : 'علامت تکمیل بلوک'
                                    }
                                    className={`w-5 h-5 rounded-[6px] border flex items-center justify-center shrink-0 transition-colors ${
                                      done
                                        ? 'bg-[var(--pomi-success)] border-[var(--pomi-success)] text-white'
                                        : 'border-[var(--pomi-border-strong)] bg-[var(--pomi-surface)] hover:border-[var(--pomi-primary)]'
                                    }`}
                                  >
                                    {done && <Check className="w-3.5 h-3.5" />}
                                  </button>

                                  <span className="text-[var(--pomi-text-muted)] tabular-nums">
                                    #{toPersianDigits(idx + 1)}
                                  </span>

                                  <span
                                    className={`truncate ${
                                      done
                                        ? 'line-through text-[var(--pomi-text-muted)]'
                                        : 'text-[var(--pomi-text)] font-medium'
                                    }`}
                                  >
                                    {blk.title || 'بلوک ۲۵ دقیقه‌ای'}
                                  </span>

                                  {blk.completedAt && (
                                    <span className="text-[11px] text-[var(--pomi-text-muted)] tabular-nums shrink-0">
                                      {blk.completedAt}
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  {!done && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onSelectTimerMode('focus');
                                        onSelectActiveBlock(blk.id);
                                      }}
                                      className={`px-2 py-1 rounded-[8px] text-[11px] font-medium transition-colors ${
                                        isSelectedBlock
                                          ? 'bg-[var(--pomi-accent-surface)] text-[var(--pomi-primary)]'
                                          : 'text-[var(--pomi-text-secondary)] hover:bg-[var(--pomi-surface-muted)]'
                                      }`}
                                    >
                                      {isSelectedBlock ? 'فعال در تایمر' : 'انتخاب'}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteBlock(blk.id)}
                                    aria-label="حذف بلوک"
                                    className="p-1.5 rounded-[8px] text-[var(--pomi-text-muted)] hover:text-[var(--pomi-error)] transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 2B. Daily Progress (پیشرفت روزانه) */}
          <section className="pomi-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-[var(--pomi-text)]">پیشرفت امروز</h3>
                <span className="text-xs text-[var(--pomi-text-secondary)] tabular-nums">
                  {toPersianDigits(completedCount)} از {toPersianDigits(totalBlocksCount)} پومودورو
                </span>
              </div>
              <span className="text-sm font-bold text-[var(--pomi-primary)] tabular-nums">
                {formatMinutesFa(completedMinutes)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 min-h-[22px]">
              {Array.from({ length: Math.max(dailyGoalCount, completedCount) }).map((_, i) => (
                <PomiMiniTomato
                  key={i}
                  size={20}
                  completed={i < completedCount}
                />
              ))}
            </div>

            <div className="w-full h-2 rounded-full bg-[var(--pomi-surface-muted)] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${dailyProgressPct}%`,
                  backgroundColor:
                    dailyProgressPct === 100 && totalBlocksCount > 0
                      ? 'var(--pomi-success)'
                      : 'var(--pomi-primary)',
                }}
              />
            </div>
          </section>

          {/* 2C. Compact Weekly Calendar (Saturday-first) */}
          <section className="pomi-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectDate(shiftJalaliIso(selectedDate, -7))}
                  aria-label="هفته قبل"
                  className="pomi-btn-secondary w-9 h-9 inline-flex items-center justify-center"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[var(--pomi-primary)] shrink-0" />
                  <div>
                    <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                      هفته {weekRangeLabel}
                    </h3>
                    <p className="text-[11px] text-[var(--pomi-text-secondary)]">
                      {selectedInfo.formattedFa}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectDate(shiftJalaliIso(selectedDate, 7))}
                  aria-label="هفته بعد"
                  className="pomi-btn-secondary w-9 h-9 inline-flex items-center justify-center"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>

              {selectedDate !== todayDate && (
                <button
                  type="button"
                  onClick={() => onSelectDate(todayDate)}
                  className="pomi-btn-secondary min-h-[34px] px-3 py-1 text-xs font-semibold"
                >
                  برگشت به امروز
                </button>
              )}
            </div>

            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7 sm:gap-2">
              {weekDays.map((day) => {
                const isSelected = day.isoJalali === selectedDate;
                const isToday = day.isoJalali === todayDate;
                const rec = dailyRecords[day.isoJalali];
                const doneCount = rec ? rec.blocks.filter((b) => b.status === 'completed').length : 0;
                const planCount = rec ? rec.blocks.length : 0;
                const isSaved = Boolean(rec?.savedAt);

                return (
                  <button
                    key={day.isoJalali}
                    type="button"
                    onClick={() => onSelectDate(day.isoJalali)}
                    aria-pressed={isSelected}
                    className={`flex flex-col items-center justify-between rounded-[14px] p-2 sm:p-2.5 border transition-colors min-h-[76px] ${
                      isSelected
                        ? 'border-[var(--pomi-primary)] bg-[var(--pomi-accent-surface)]'
                        : 'border-[var(--pomi-border)] bg-[var(--pomi-bg)]/50 hover:bg-[var(--pomi-surface-muted)]'
                    }`}
                  >
                    <span
                      className={`text-[11px] font-semibold truncate max-w-full ${
                        isSelected
                          ? 'text-[var(--pomi-primary)]'
                          : 'text-[var(--pomi-text)]'
                      }`}
                    >
                      {day.weekdayName}
                    </span>

                    <span className="text-[11px] text-[var(--pomi-text-secondary)] tabular-nums">
                      {day.shortFa}
                    </span>

                    <div className="flex items-center gap-1 text-[11px] tabular-nums">
                      {isToday && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-[var(--pomi-primary)]"
                          title="امروز"
                        />
                      )}
                      {planCount > 0 ? (
                        <span className="text-[var(--pomi-text)] font-semibold">
                          {toPersianDigits(doneCount)}/{toPersianDigits(planCount)}
                        </span>
                      ) : (
                        <span className="text-[var(--pomi-text-muted)]">—</span>
                      )}
                      {isSaved && (
                        <Check
                          className="w-3 h-3 text-[var(--pomi-success-text)] shrink-0"
                          aria-label="فایل ذخیره شده"
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2D. Simplified Daily Notes (یادداشت روز) */}
          <section className="pomi-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="daily-note-input"
                className="text-sm font-bold text-[var(--pomi-text)]"
              >
                یادداشت و جمع‌بندی روز
              </label>
              <span dir="ltr" className="text-xs font-mono text-[var(--pomi-text-muted)]">
                {selectedDate}.md
              </span>
            </div>

            <textarea
              id="daily-note-input"
              rows={3}
              value={currentRecord.dailyNote}
              onChange={(e) =>
                onUpdateRecord({ ...currentRecord, dailyNote: e.target.value })
              }
              placeholder="نکات مهم مطالعه، پیشرفت کار یا برنامه فردا رو بنویس..."
              className="w-full px-3.5 py-2.5 text-sm pomi-input"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void onSaveMarkdown(currentRecord)}
                  disabled={savingMarkdown}
                  className="pomi-btn-secondary min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold disabled:opacity-60"
                >
                  {savingMarkdown ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--pomi-primary)]" />
                  ) : (
                    <Save className="w-3.5 h-3.5 text-[var(--pomi-primary)]" />
                  )}
                  <span>
                    {savingMarkdown ? 'در حال ذخیره...' : `ذخیره فایل ${selectedDate}.md`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowNoteMenu((v) => !v)}
                  aria-expanded={showNoteMenu}
                  className="pomi-btn-secondary min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
                >
                  <MoreHorizontal className="w-4 h-4" />
                  <span>گزینه‌های فایل</span>
                </button>
              </div>

              {currentRecord.savedAt && (
                <span className="text-[11px] text-[var(--pomi-text-secondary)]">
                  آخرین ذخیره: {new Date(currentRecord.savedAt).toLocaleString('fa-IR')}
                  {currentRecord.notionSyncedAt ? ' · همگام با Notion' : ''}
                </span>
              )}
            </div>

            {showNoteMenu && (
              <div className="pt-3 border-t border-[var(--pomi-border)] flex flex-wrap items-center gap-2 pomi-enter">
                <button
                  type="button"
                  onClick={handleDownloadMarkdown}
                  className="pomi-btn-secondary min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>دانلود فایل .md</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowMarkdownPreview((v) => !v)}
                  className="pomi-btn-secondary min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{showMarkdownPreview ? 'بستن پیش‌نمایش' : 'پیش‌نمایش Markdown'}</span>
                </button>

                {notionStatus.connected && notionStatus.selectedTargetId && (
                  <button
                    type="button"
                    onClick={() => void onSyncDayToNotion(selectedDate)}
                    disabled={syncingNotion}
                    className="pomi-btn-secondary min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--pomi-primary)] disabled:opacity-50"
                  >
                    {syncingNotion ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>{syncingNotion ? 'در حال ارسال...' : 'ارسال به Notion'}</span>
                  </button>
                )}
              </div>
            )}

            {showMarkdownPreview && (
              <pre
                dir="auto"
                className="mt-2 p-4 rounded-[14px] bg-[#191716] text-[#F5EFEA] text-xs font-mono overflow-x-auto leading-relaxed whitespace-pre-wrap border border-[var(--pomi-border)]"
              >
                {generatedMarkdown}
              </pre>
            )}
          </section>
        </div>
      </div>

      {/* Category & Item Management Slide-over Drawer */}
      <TaxonomyDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        groups={groups}
        categories={categories}
        onSaveTaxonomy={onSaveTaxonomy}
      />
    </>
  );
};
