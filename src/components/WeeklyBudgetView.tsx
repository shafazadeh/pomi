import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Edit3,
  FolderPlus,
  Loader2,
  Minus,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Category,
  CategoryGroup,
  DailyBlock,
  DailyRecord,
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
import { PomiMascot, PomiMiniTomato } from './PomiMascot.tsx';

const PRESET_COLORS = [
  '#FF6347',
  '#65A875',
  '#D99B26',
  '#FF9B85',
  '#4F86C6',
  '#9C6ADE',
];

function normalizeDigitsToAscii(raw: string): string {
  return raw
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[^\d]/g, '');
}

interface WeeklyBudgetViewProps {
  selectedWeekId: string;
  currentWeekId: string;
  todayDate: string;
  onSelectWeekId: (weekId: string) => void;
  groups: CategoryGroup[];
  categories: Category[];
  onSaveTaxonomy: (groups: CategoryGroup[], categories: Category[]) => Promise<void>;
  weeklyBudgets: Record<string, WeeklyBudget>;
  dailyRecords: Record<string, DailyRecord>;
  onUpdateDailyRecord: (record: DailyRecord) => void;
  onSaveWeeklyBudget: (
    weekId: string,
    allocations: Record<string, number>,
    note: string
  ) => Promise<void>;
}

export const WeeklyBudgetView: React.FC<WeeklyBudgetViewProps> = ({
  selectedWeekId,
  currentWeekId,
  todayDate,
  onSelectWeekId,
  groups,
  categories,
  onSaveTaxonomy,
  weeklyBudgets,
  dailyRecords,
  onUpdateDailyRecord,
  onSaveWeeklyBudget,
}) => {
  const savedBudget = weeklyBudgets[selectedWeekId];
  const [draftAllocations, setDraftAllocations] = useState<Record<string, number>>(
    () => savedBudget?.allocations ?? {}
  );
  const [draftNote, setDraftNote] = useState<string>(() => savedBudget?.note ?? '');
  const [editingWeekRef, setEditingWeekRef] = useState(selectedWeekId);
  const [syncedBudgetAtRef, setSyncedBudgetAtRef] = useState(savedBudget?.updatedAt ?? '');

  // Draft string states so direct typing in budget/day inputs handles empty & Persian/English digits smoothly
  const [budgetInputDrafts, setBudgetInputDrafts] = useState<Record<string, string>>({});
  const [cellInputDrafts, setCellInputDrafts] = useState<Record<string, string>>({});

  const currentBudgetUpdatedAt = savedBudget?.updatedAt ?? '';
  if (editingWeekRef !== selectedWeekId || syncedBudgetAtRef !== currentBudgetUpdatedAt) {
    setEditingWeekRef(selectedWeekId);
    setSyncedBudgetAtRef(currentBudgetUpdatedAt);
    setDraftAllocations(weeklyBudgets[selectedWeekId]?.allocations ?? {});
    setDraftNote(weeklyBudgets[selectedWeekId]?.note ?? '');
    setBudgetInputDrafts({});
    setCellInputDrafts({});
  }

  // Day Schedule Dialog state (opens on clicking a day card OR a day column header)
  const [dialogDayDate, setDialogDayDate] = useState<string | null>(null);
  const [dialogItemId, setDialogItemId] = useState<string>('');
  const [dialogBlockTitle, setDialogBlockTitle] = useState<string>('');

  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupColor, setNewGroupColor] = useState(PRESET_COLORS[0]);
  const [newItemInputs, setNewItemInputs] = useState<Record<string, string>>({});

  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState('');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingItemName, setEditingItemName] = useState('');

  // Loading states for async actions
  const [savingBudget, setSavingBudget] = useState(false);
  const [addingGroup, setAddingGroup] = useState(false);
  const [addingItemGroupId, setAddingItemGroupId] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [showArchivedSection, setShowArchivedSection] = useState(false);

  const weekDays = useMemo(() => getJalaliWeekDays(selectedWeekId), [selectedWeekId]);
  const weekRangeLabel = useMemo(
    () => getWeekRangeLabelFa(selectedWeekId),
    [selectedWeekId]
  );

  const activeGroups = useMemo(() => groups.filter((g) => !g.archived), [groups]);
  const archivedGroups = useMemo(() => groups.filter((g) => g.archived), [groups]);
  const activeItems = useMemo(() => categories.filter((c) => !c.archived), [categories]);
  const archivedItemsInActiveGroups = useMemo(() => {
    const activeGroupIds = new Set(activeGroups.map((g) => g.id));
    return categories.filter((c) => c.archived && activeGroupIds.has(c.groupId));
  }, [categories, activeGroups]);
  const groupMap = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);
  const itemMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  // Keep dialog quick-add item bound to a valid active item
  useEffect(() => {
    if (activeItems.length === 0) {
      if (dialogItemId) setDialogItemId('');
      return;
    }
    if (!activeItems.some((c) => c.id === dialogItemId)) {
      setDialogItemId(activeItems[0].id);
    }
  }, [activeItems, dialogItemId]);

  // Close Day Schedule Dialog on Escape
  useEffect(() => {
    if (!dialogDayDate) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDialogDayDate(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dialogDayDate]);

  // Per-item weekly totals + per-day breakdown + block notes (across ALL categories!)
  const { weeklyActuals, dayItemCounts, dayTotals, dayItemNotes, weeklyItemNotes } = useMemo(() => {
    const actuals = new Map<string, { planned: number; completed: number }>();
    const perDayItem = new Map<string, { planned: number; completed: number; pending: number }>();
    const perDayTotal = new Map<
      string,
      { planned: number; completed: number; minutes: number; completedMinutes: number }
    >();
    const perDayItemNotes = new Map<string, string[]>();
    const perWeekItemNotes = new Map<
      string,
      Array<{ isoJalali: string; weekdayName: string; titles: string[] }>
    >();

    for (const day of weekDays) {
      const rec = dailyRecords[day.isoJalali];
      const daySummary = { planned: 0, completed: 0, minutes: 0, completedMinutes: 0 };
      const dayNotesByItem = new Map<string, string[]>();

      if (rec) {
        for (const blk of rec.blocks) {
          const blkMins = blk.durationMinutes || 25;
          daySummary.planned += 1;
          daySummary.minutes += blkMins;
          if (blk.status === 'completed') {
            daySummary.completed += 1;
            daySummary.completedMinutes += blkMins;
          }

          const itemCur = actuals.get(blk.categoryId) ?? { planned: 0, completed: 0 };
          itemCur.planned += 1;
          if (blk.status === 'completed') itemCur.completed += 1;
          actuals.set(blk.categoryId, itemCur);

          const key = `${day.isoJalali}::${blk.categoryId}`;
          const cellCur = perDayItem.get(key) ?? { planned: 0, completed: 0, pending: 0 };
          cellCur.planned += 1;
          if (blk.status === 'completed') {
            cellCur.completed += 1;
          } else {
            cellCur.pending += 1;
          }
          perDayItem.set(key, cellCur);

          const trimmedTitle = blk.title?.trim();
          if (trimmedTitle) {
            const list = perDayItemNotes.get(key) ?? [];
            list.push(trimmedTitle);
            perDayItemNotes.set(key, list);

            const dayList = dayNotesByItem.get(blk.categoryId) ?? [];
            dayList.push(trimmedTitle);
            dayNotesByItem.set(blk.categoryId, dayList);
          }
        }
      }

      for (const [catId, titles] of dayNotesByItem.entries()) {
        const existing = perWeekItemNotes.get(catId) ?? [];
        existing.push({
          isoJalali: day.isoJalali,
          weekdayName: day.weekdayName,
          titles,
        });
        perWeekItemNotes.set(catId, existing);
      }

      perDayTotal.set(day.isoJalali, daySummary);
    }

    return {
      weeklyActuals: actuals,
      dayItemCounts: perDayItem,
      dayTotals: perDayTotal,
      dayItemNotes: perDayItemNotes,
      weeklyItemNotes: perWeekItemNotes,
    };
  }, [weekDays, dailyRecords]);

  const totalBudgetBlocks = activeItems.reduce(
    (sum, item) => sum + (draftAllocations[item.id] || 0),
    0
  );
  const totalScheduledBlocks = weekDays.reduce(
    (sum, day) => sum + (dayTotals.get(day.isoJalali)?.planned ?? 0),
    0
  );
  const totalScheduledMinutes = weekDays.reduce(
    (sum, day) => sum + (dayTotals.get(day.isoJalali)?.minutes ?? 0),
    0
  );
  const totalCompletedBlocks = weekDays.reduce(
    (sum, day) => sum + (dayTotals.get(day.isoJalali)?.completed ?? 0),
    0
  );
  const totalCompletedMinutes = weekDays.reduce(
    (sum, day) => sum + (dayTotals.get(day.isoJalali)?.completedMinutes ?? 0),
    0
  );
  const totalRemainingBlocks = Math.max(0, totalBudgetBlocks - totalCompletedBlocks);

  const getOrCreateDayRecord = (isoDate: string): DailyRecord => {
    const existing = dailyRecords[isoDate];
    if (existing) return existing;
    const info = getJalaliInfoFromIso(isoDate);
    return {
      date: isoDate,
      weekId: info.weekId,
      gDate: info.gDate,
      weekdayName: info.weekdayName,
      blocks: [],
      dailyNote: '',
    };
  };

  const handleAddBlockToDay = (isoDate: string, itemId: string, customTitle?: string) => {
    if (!itemId) return;
    const rec = getOrCreateDayRecord(isoDate);
    const newBlock: DailyBlock = {
      id: `blk-${crypto.randomUUID().slice(0, 8)}`,
      categoryId: itemId,
      title: customTitle?.trim() || undefined,
      durationMinutes: 25,
      status: 'pending',
    };
    onUpdateDailyRecord({
      ...rec,
      blocks: [...rec.blocks, newBlock],
    });
  };

  const handleRemovePendingBlockFromDay = (isoDate: string, itemId: string) => {
    const rec = dailyRecords[isoDate];
    if (!rec) return;
    const idxFromEnd = [...rec.blocks]
      .reverse()
      .findIndex((b) => b.categoryId === itemId && b.status === 'pending');
    if (idxFromEnd === -1) return;
    const targetIdx = rec.blocks.length - 1 - idxFromEnd;
    onUpdateDailyRecord({
      ...rec,
      blocks: rec.blocks.filter((_, i) => i !== targetIdx),
    });
  };

  const handleSetDayItemCount = (isoDate: string, itemId: string, targetCount: number) => {
    const rec = getOrCreateDayRecord(isoDate);
    const itemBlocks = rec.blocks.filter((b) => b.categoryId === itemId);
    const completedCount = itemBlocks.filter((b) => b.status === 'completed').length;
    const clamped = Math.max(completedCount, Math.min(50, Math.floor(targetCount) || 0));
    const currentCount = itemBlocks.length;

    if (clamped === currentCount) return;

    if (clamped > currentCount) {
      const toAdd = clamped - currentCount;
      const newBlocks: DailyBlock[] = Array.from({ length: toAdd }, () => ({
        id: `blk-${crypto.randomUUID().slice(0, 8)}`,
        categoryId: itemId,
        durationMinutes: 25,
        status: 'pending',
      }));
      onUpdateDailyRecord({
        ...rec,
        blocks: [...rec.blocks, ...newBlocks],
      });
    } else {
      let toRemove = currentCount - clamped;
      const reversedFiltered: DailyBlock[] = [];
      for (let i = rec.blocks.length - 1; i >= 0; i -= 1) {
        const blk = rec.blocks[i];
        if (blk.categoryId === itemId && blk.status === 'pending' && toRemove > 0) {
          toRemove -= 1;
          continue;
        }
        reversedFiltered.push(blk);
      }
      onUpdateDailyRecord({
        ...rec,
        blocks: reversedFiltered.reverse(),
      });
    }
  };

  const handleToggleBlockStatusInDialog = (isoDate: string, blockId: string) => {
    const rec = dailyRecords[isoDate];
    if (!rec) return;
    const nowTime = new Date().toLocaleTimeString('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const nextBlocks: DailyBlock[] = rec.blocks.map((b) => {
      if (b.id !== blockId) return b;
      if (b.status === 'completed') {
        return { ...b, status: 'pending', completedAt: undefined };
      }
      return { ...b, status: 'completed', completedAt: nowTime };
    });
    onUpdateDailyRecord({ ...rec, blocks: nextBlocks });
  };

  const handleDeleteBlockInDialog = (isoDate: string, blockId: string) => {
    const rec = dailyRecords[isoDate];
    if (!rec) return;
    onUpdateDailyRecord({
      ...rec,
      blocks: rec.blocks.filter((b) => b.id !== blockId),
    });
  };

  const handleSetAllocation = (itemId: string, value: number) => {
    const clamped = Math.max(0, Math.min(200, Math.floor(value) || 0));
    setDraftAllocations((prev) => ({ ...prev, [itemId]: clamped }));
  };

  const handleAddGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newGroupName.trim();
    if (!trimmed || addingGroup) return;
    setAddingGroup(true);
    try {
      const newGrp: CategoryGroup = {
        id: `grp-${crypto.randomUUID().slice(0, 8)}`,
        name: trimmed,
        color: newGroupColor,
      };
      await onSaveTaxonomy([...groups, newGrp], categories);
      setNewGroupName('');
      setNewGroupColor(PRESET_COLORS[(groups.length + 1) % PRESET_COLORS.length]);
    } finally {
      setAddingGroup(false);
    }
  };

  const handleRenameGroup = async (groupId: string) => {
    const trimmed = editingGroupName.trim();
    if (!trimmed) return;
    setBusyActionId(`rename-grp-${groupId}`);
    try {
      await onSaveTaxonomy(
        groups.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g)),
        categories
      );
      setEditingGroupId(null);
    } finally {
      setBusyActionId(null);
    }
  };

  const handleDeleteGroup = async (groupId: string) => {
    setBusyActionId(`del-grp-${groupId}`);
    try {
      await onSaveTaxonomy(
        groups.filter((g) => g.id !== groupId),
        categories.filter((c) => c.groupId !== groupId)
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const handleToggleGroupArchived = async (groupId: string, archived: boolean) => {
    setBusyActionId(`arch-grp-${groupId}`);
    try {
      await onSaveTaxonomy(
        groups.map((g) => (g.id === groupId ? { ...g, archived } : g)),
        categories
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const handleAddItem = async (groupId: string, e: React.FormEvent) => {
    e.preventDefault();
    const rawName = (newItemInputs[groupId] || '').trim();
    if (!rawName || addingItemGroupId === groupId) return;
    setAddingItemGroupId(groupId);
    try {
      const newItem: Category = {
        id: `cat-${crypto.randomUUID().slice(0, 8)}`,
        groupId,
        name: rawName,
      };
      await onSaveTaxonomy(groups, [...categories, newItem]);
      setNewItemInputs((prev) => ({ ...prev, [groupId]: '' }));
    } finally {
      setAddingItemGroupId(null);
    }
  };

  const handleRenameItem = async (itemId: string) => {
    const trimmed = editingItemName.trim();
    if (!trimmed) return;
    setBusyActionId(`rename-item-${itemId}`);
    try {
      await onSaveTaxonomy(
        groups,
        categories.map((c) => (c.id === itemId ? { ...c, name: trimmed } : c))
      );
      setEditingItemId(null);
    } finally {
      setBusyActionId(null);
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    setBusyActionId(`del-item-${itemId}`);
    try {
      await onSaveTaxonomy(
        groups,
        categories.filter((c) => c.id !== itemId)
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const handleToggleItemArchived = async (itemId: string, archived: boolean) => {
    setBusyActionId(`arch-item-${itemId}`);
    try {
      await onSaveTaxonomy(
        groups,
        categories.map((c) => (c.id === itemId ? { ...c, archived } : c))
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCopyPreviousWeek = () => {
    const prevWeekId = shiftJalaliIso(selectedWeekId, -7);
    const prevBudget = weeklyBudgets[prevWeekId];
    if (!prevBudget) return;
    setDraftAllocations({ ...prevBudget.allocations });
    if (prevBudget.note) setDraftNote(prevBudget.note);
  };

  const handleSave = async () => {
    setSavingBudget(true);
    try {
      await onSaveWeeklyBudget(selectedWeekId, draftAllocations, draftNote);
    } finally {
      setSavingBudget(false);
    }
  };

  const prevWeekExists = Boolean(weeklyBudgets[shiftJalaliIso(selectedWeekId, -7)]);

  // Data for the opened Day Schedule Dialog
  const dialogInfo = useMemo(
    () => (dialogDayDate ? getJalaliInfoFromIso(dialogDayDate) : null),
    [dialogDayDate]
  );
  const dialogRecord = useMemo(
    () => (dialogDayDate ? getOrCreateDayRecord(dialogDayDate) : null),
    [dialogDayDate, dailyRecords]
  );

  return (
    <>
      <div className="space-y-6">
        {/* 1. Week Header & Summary Metrics */}
        <section className="pomi-card p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onSelectWeekId(shiftJalaliIso(selectedWeekId, -7))}
                aria-label="هفته قبل"
                className="pomi-btn-secondary w-9 h-9 inline-flex items-center justify-center"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <div>
                <h2 className="text-base sm:text-lg font-bold text-[var(--pomi-text)] flex flex-wrap items-center gap-2">
                  <span>بودجه و برنامه هفته</span>
                  <span className="text-[var(--pomi-text-muted)] font-normal" aria-hidden="true">|</span>
                  <span>{weekRangeLabel}</span>
                </h2>
                <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5">
                  بودجه هر فعالیت رو تعیین کن و بلوک‌های ۲۵ دقیقه‌ای رو روی روزهای هفته بچین
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectWeekId(shiftJalaliIso(selectedWeekId, 7))}
                aria-label="هفته بعد"
                className="pomi-btn-secondary w-9 h-9 inline-flex items-center justify-center"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedWeekId !== currentWeekId && (
                <button
                  type="button"
                  onClick={() => onSelectWeekId(currentWeekId)}
                  className="pomi-btn-secondary min-h-[38px] px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                >
                  هفته جاری
                </button>
              )}
              {prevWeekExists && (
                <button
                  type="button"
                  onClick={handleCopyPreviousWeek}
                  className="pomi-btn-secondary min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>کپی بودجه هفته قبل</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={savingBudget}
                className="pomi-btn-primary min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold disabled:opacity-60 whitespace-nowrap"
              >
                {savingBudget ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>{savingBudget ? 'در حال ذخیره...' : 'ذخیره بودجه هفته'}</span>
              </button>
            </div>
          </div>

          {/* 4 Summary Tiles */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-[var(--pomi-border)]">
            <div className="rounded-[16px] bg-[var(--pomi-bg)] border border-[var(--pomi-border)] p-3.5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">بودجه هدف هفته</div>
              <div className="mt-1 text-lg font-bold text-[var(--pomi-text)] tabular-nums">
                {formatMinutesFa(totalBudgetBlocks * 25)}
              </div>
              <div className="text-[11px] text-[var(--pomi-text-muted)] tabular-nums">
                {toPersianDigits(totalBudgetBlocks)} بلوک ۲۵ دقیقه‌ای
              </div>
            </div>

            <div className="rounded-[16px] bg-[var(--pomi-bg)] border border-[var(--pomi-border)] p-3.5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">چیده‌شده در ۷ روز</div>
              <div className="mt-1 text-lg font-bold text-[var(--pomi-primary)] tabular-nums">
                {formatMinutesFa(totalScheduledMinutes)}
              </div>
              <div className="text-[11px] text-[var(--pomi-text-muted)] tabular-nums">
                {toPersianDigits(totalScheduledBlocks)} بلوک روی روزهای هفته
              </div>
            </div>

            <div className="rounded-[16px] bg-[var(--pomi-success-soft)]/60 border border-[var(--pomi-success)]/25 p-3.5">
              <div className="text-xs text-[var(--pomi-success-text)]">انجام‌شده تا الان</div>
              <div className="mt-1 text-lg font-bold text-[var(--pomi-success-text)] tabular-nums">
                {formatMinutesFa(totalCompletedMinutes)}
              </div>
              <div className="text-[11px] text-[var(--pomi-success-text)]/80 tabular-nums">
                {toPersianDigits(totalCompletedBlocks)} بلوک تکمیل‌شده
              </div>
            </div>

            <div className="rounded-[16px] bg-[var(--pomi-bg)] border border-[var(--pomi-border)] p-3.5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">باقی‌مانده از هدف</div>
              <div className="mt-1 text-lg font-bold text-[var(--pomi-text)] tabular-nums">
                {formatMinutesFa(totalRemainingBlocks * 25)}
              </div>
              <div className="text-[11px] text-[var(--pomi-text-muted)] tabular-nums">
                {toPersianDigits(totalRemainingBlocks)} بلوک تا پایان هفته
              </div>
            </div>
          </div>
        </section>

        {/* 2. 7-Day Week Overview Cards (Clicking any card opens Day Schedule Dialog) */}
        <section className="pomi-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[var(--pomi-primary)]" />
              <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                برنامه روزهای هفته (شنبه تا جمعه)
              </h3>
            </div>
            <span className="text-xs text-[var(--pomi-text-secondary)]">
              روی کارت هر روز کلیک کن تا برنامه کاملش باز بشه و بتونی ویرایش کنی
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {weekDays.map((day) => {
              const isToday = day.isoJalali === todayDate;
              const isSelectedDialog = day.isoJalali === dialogDayDate;
              const rec = dailyRecords[day.isoJalali];
              const summary = dayTotals.get(day.isoJalali) ?? {
                planned: 0,
                completed: 0,
                minutes: 0,
              };

              const itemCountsForDay = new Map<string, number>();
              if (rec) {
                for (const blk of rec.blocks) {
                  itemCountsForDay.set(
                    blk.categoryId,
                    (itemCountsForDay.get(blk.categoryId) ?? 0) + 1
                  );
                }
              }
              const dayItems = Array.from(itemCountsForDay.entries());

              return (
                <div
                  key={day.isoJalali}
                  onClick={() => setDialogDayDate(day.isoJalali)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setDialogDayDate(day.isoJalali);
                    }
                  }}
                  className={`rounded-[16px] border p-3 flex flex-col justify-between gap-2.5 cursor-pointer transition-colors min-h-[144px] ${
                    isSelectedDialog || isToday
                      ? 'border-[var(--pomi-primary)] bg-[var(--pomi-accent-surface)]/45'
                      : 'border-[var(--pomi-border)] bg-[var(--pomi-bg)]/60 hover:bg-[var(--pomi-surface-muted)]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-xs font-bold ${
                          isToday ? 'text-[var(--pomi-primary)]' : 'text-[var(--pomi-text)]'
                        }`}
                      >
                        {day.weekdayName}
                      </span>
                      {isToday && (
                        <span className="text-[10px] font-bold text-[var(--pomi-primary)]">
                          امروز
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--pomi-text-secondary)] tabular-nums mt-0.5">
                      {day.shortFa}
                    </div>

                    <div className="mt-2.5 space-y-1.5">
                      {dayItems.length === 0 ? (
                        <p className="text-[11px] text-[var(--pomi-text-muted)]">بدون برنامه</p>
                      ) : (
                        <>
                          {dayItems.slice(0, 3).map(([catId, cnt]) => {
                            const cat = itemMap.get(catId);
                            const grp = cat ? groupMap.get(cat.groupId) : undefined;
                            return (
                              <div
                                key={catId}
                                className="flex items-start justify-between gap-1.5 text-[11px] text-[var(--pomi-text)]"
                                title={grp ? `${grp.name} / ${cat?.name ?? catId}` : (cat?.name ?? catId)}
                              >
                                <div className="flex items-start gap-1.5 min-w-0 flex-1">
                                  <span
                                    className="w-2 h-2 rounded-[3px] shrink-0 mt-1"
                                    style={{ backgroundColor: grp?.color ?? '#FF6347' }}
                                  />
                                  <div className="min-w-0 flex-1">
                                    {grp && (
                                      <div className="text-[10px] text-[var(--pomi-text-secondary)] truncate leading-tight">
                                        {grp.name}
                                      </div>
                                    )}
                                    <div className="text-[11px] font-semibold text-[var(--pomi-text)] truncate leading-tight">
                                      {cat?.name ?? catId}
                                    </div>
                                  </div>
                                </div>
                                <span className="font-bold tabular-nums shrink-0 pt-0.5">
                                  ×{toPersianDigits(cnt)}
                                </span>
                              </div>
                            );
                          })}
                          {dayItems.length > 3 && (
                            <div className="text-[10px] text-[var(--pomi-text-secondary)] tabular-nums">
                              +{toPersianDigits(dayItems.length - 3)} مورد دیگر
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[var(--pomi-border)] flex flex-col gap-0.5 text-[11px] tabular-nums">
                    <span className="font-bold text-[var(--pomi-text)]">
                      {summary.planned > 0 ? `${toPersianDigits(summary.planned)} بلوک` : '۰ بلوک'}
                    </span>
                    <span className="text-[var(--pomi-text-secondary)]">
                      {formatMinutesFa(summary.minutes)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 3. Create New Main Category */}
        <section className="pomi-card p-5 sm:p-6">
          <div className="flex items-center gap-2 mb-3">
            <FolderPlus className="w-4 h-4 text-[var(--pomi-primary)]" />
            <h3 className="text-sm font-bold text-[var(--pomi-text)]">
              افزودن دسته‌بندی کلی جدید
            </h3>
          </div>
          <form onSubmit={handleAddGroup} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-6">
              <label
                htmlFor="budget-new-group-name"
                className="block text-xs text-[var(--pomi-text-secondary)] mb-1.5"
              >
                نام دسته‌بندی (مثلاً: مطالعه، پروژه‌ها، زبان، کار...)
              </label>
              <input
                id="budget-new-group-name"
                type="text"
                required
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="نام دسته‌بندی کلی رو بنویس..."
                className="w-full px-3.5 py-2.5 text-sm pomi-input"
              />
            </div>

            <div className="md:col-span-4">
              <span className="block text-xs text-[var(--pomi-text-secondary)] mb-1.5">
                رنگ دسته‌بندی
              </span>
              <div className="flex items-center gap-2.5 h-[42px]">
                {PRESET_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setNewGroupColor(color)}
                    className={`w-6 h-6 rounded-[8px] transition-transform ${
                      newGroupColor === color
                        ? 'ring-2 ring-offset-2 ring-[var(--pomi-primary)] scale-110'
                        : ''
                    }`}
                    style={{ backgroundColor: color }}
                    aria-label={`انتخاب رنگ ${color}`}
                  />
                ))}
              </div>
            </div>

            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={addingGroup || !newGroupName.trim()}
                className="pomi-btn-primary w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 py-2 px-4 text-xs font-bold whitespace-nowrap disabled:opacity-60"
              >
                {addingGroup ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                <span>{addingGroup ? 'در حال ساخت...' : 'ساخت دسته'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* 4. Category Groups & Day-by-Day Weekly Planning Matrix */}
        {activeGroups.length === 0 ? (
          <section className="pomi-card p-10 text-center flex flex-col items-center">
            <PomiMascot mood="empty" size={64} />
            <p className="mt-3 text-sm font-bold text-[var(--pomi-text)]">
              {groups.length === 0
                ? 'هنوز دسته‌بندی کلی تعریف نکردی'
                : 'همه دسته‌بندی‌های فعلی غیرفعال هستن'}
            </p>
            <p className="text-xs text-[var(--pomi-text-secondary)] mt-1 max-w-md">
              {groups.length === 0
                ? 'از کادر بالا اولین دسته‌بندی خودت رو بساز تا برای آیتم‌هاش بودجه هفتگی و برنامه روزهای هفته رو بچینی.'
                : 'می‌تونی از پایین صفحه دسته‌بندی‌های قبلی رو دوباره فعال کنی یا دسته جدید بسازی.'}
            </p>
          </section>
        ) : (
          <div className="space-y-5">
            {activeGroups.map((group) => {
              const groupItems = activeItems.filter((c) => c.groupId === group.id);
              const groupBudgetBlocks = groupItems.reduce(
                (s, item) => s + (draftAllocations[item.id] || 0),
                0
              );
              const groupScheduledBlocks = groupItems.reduce(
                (s, item) => s + (weeklyActuals.get(item.id)?.planned ?? 0),
                0
              );
              const groupCompletedBlocks = groupItems.reduce(
                (s, item) => s + (weeklyActuals.get(item.id)?.completed ?? 0),
                0
              );
              const isGroupBusy =
                busyActionId === `arch-grp-${group.id}` ||
                busyActionId === `del-grp-${group.id}` ||
                busyActionId === `rename-grp-${group.id}`;

              return (
                <section key={group.id} className="pomi-card overflow-hidden">
                  {/* Main Category Header */}
                  <div className="px-5 py-4 border-b border-[var(--pomi-border)] bg-[var(--pomi-bg)]/60 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-3.5 h-3.5 rounded-[5px] shrink-0"
                        style={{ backgroundColor: group.color }}
                      />
                      {editingGroupId === group.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editingGroupName}
                            onChange={(e) => setEditingGroupName(e.target.value)}
                            className="px-2.5 py-1 text-sm font-semibold pomi-input"
                            autoFocus
                          />
                          <button
                            type="button"
                            disabled={busyActionId === `rename-grp-${group.id}`}
                            onClick={() => void handleRenameGroup(group.id)}
                            className="p-1.5 text-[var(--pomi-success-text)] rounded-lg disabled:opacity-50"
                            title="ذخیره نام"
                          >
                            {busyActionId === `rename-grp-${group.id}` ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Check className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingGroupId(null)}
                            className="p-1.5 text-[var(--pomi-text-muted)] rounded-lg"
                            title="انصراف"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <h3 className="text-base font-bold text-[var(--pomi-text)]">
                            {group.name}
                          </h3>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGroupId(group.id);
                              setEditingGroupName(group.name);
                            }}
                            className="p-1 text-[var(--pomi-text-muted)] hover:text-[var(--pomi-text)] rounded-lg"
                            title="ویرایش نام دسته‌بندی"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--pomi-text-secondary)] tabular-nums">
                      <span>
                        بودجه: <strong className="text-[var(--pomi-text)]">{toPersianDigits(groupBudgetBlocks)}</strong> بلوک (
                        {formatMinutesFa(groupBudgetBlocks * 25)})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        چیده‌شده: <strong className="text-[var(--pomi-primary)]">{toPersianDigits(groupScheduledBlocks)}</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        تکمیل‌شده: <strong className="text-[var(--pomi-success-text)]">{toPersianDigits(groupCompletedBlocks)}</strong>
                      </span>
                      <button
                        type="button"
                        disabled={isGroupBusy}
                        onClick={() => void handleToggleGroupArchived(group.id, true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[10px] text-[var(--pomi-text-secondary)] hover:bg-[var(--pomi-surface-muted)] disabled:opacity-50 transition-colors"
                        title="غیرفعال کردن دسته‌بندی (سوابق در گزارش‌ها می‌ماند)"
                      >
                        {busyActionId === `arch-grp-${group.id}` ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Archive className="w-3.5 h-3.5" />
                        )}
                        <span>غیرفعال‌سازی</span>
                      </button>
                      <button
                        type="button"
                        disabled={isGroupBusy}
                        onClick={() => void handleDeleteGroup(group.id)}
                        className="p-1.5 rounded-[10px] text-[var(--pomi-text-muted)] hover:text-[var(--pomi-error)] disabled:opacity-50 transition-colors"
                        title="حذف کامل دسته‌بندی"
                      >
                        {busyActionId === `del-grp-${group.id}` ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Day-by-Day Weekly Planning Matrix */}
                  <div className="max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label={`جدول بودجهٔ ${group.name}`}>
                    <table className="w-full text-right border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--pomi-border)] text-xs font-semibold text-[var(--pomi-text-secondary)]">
                          <th className="py-3 px-3 min-w-[140px]">فعالیت / آیتم</th>
                          <th className="py-3 px-2 text-center whitespace-nowrap">بودجه هفته</th>
                          {weekDays.map((day) => {
                            const isToday = day.isoJalali === todayDate;
                            const totalDay = dayTotals.get(day.isoJalali) ?? {
                              planned: 0,
                              completed: 0,
                              minutes: 0,
                            };

                            return (
                              <th
                                key={day.isoJalali}
                                className={`py-2 px-1 text-center whitespace-nowrap transition-colors ${
                                  isToday ? 'bg-[var(--pomi-accent-surface)]/45' : ''
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => setDialogDayDate(day.isoJalali)}
                                  title={`مشاهده و ویرایش برنامه ${day.weekdayName} (${day.shortFa})`}
                                  className="w-full py-1 px-1 rounded-[10px] inline-flex flex-col items-center hover:bg-[var(--pomi-surface-muted)] transition-colors group"
                                >
                                  <span
                                    className={`text-xs font-bold group-hover:text-[var(--pomi-primary)] ${
                                      isToday
                                        ? 'text-[var(--pomi-primary)]'
                                        : 'text-[var(--pomi-text)]'
                                    }`}
                                  >
                                    {day.weekdayName}
                                  </span>
                                  <span className="text-[10px] font-normal text-[var(--pomi-text-muted)] tabular-nums">
                                    {day.shortFa}
                                  </span>
                                  <span
                                    className={`mt-1 text-[10px] font-semibold tabular-nums ${
                                      totalDay.minutes > 0
                                        ? 'text-[var(--pomi-primary)]'
                                        : 'text-[var(--pomi-text-muted)]'
                                    }`}
                                  >
                                    {totalDay.minutes > 0
                                      ? `پرشده: ${formatMinutesFa(totalDay.minutes)}`
                                      : 'خالی'}
                                  </span>
                                </button>
                              </th>
                            );
                          })}
                          <th className="py-3 px-2 text-center whitespace-nowrap">وضعیت تقسیم</th>
                          <th className="py-3 px-2 text-left whitespace-nowrap">عملیات</th>
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-[var(--pomi-border)] text-sm">
                        {groupItems.length === 0 ? (
                          <tr>
                            <td
                              colSpan={11}
                              className="py-6 px-5 text-center text-xs text-[var(--pomi-text-muted)]"
                            >
                              هنوز آیتمی زیر «{group.name}» اضافه نشده. از کادر پایین یکی بساز.
                            </td>
                          </tr>
                        ) : (
                          groupItems.map((item) => {
                            const budgetBlocks = draftAllocations[item.id] || 0;
                            const usage = weeklyActuals.get(item.id) ?? {
                              planned: 0,
                              completed: 0,
                            };
                            const unscheduled = budgetBlocks - usage.planned;
                            const isItemBusy =
                              busyActionId === `arch-item-${item.id}` ||
                              busyActionId === `del-item-${item.id}` ||
                              busyActionId === `rename-item-${item.id}`;

                            return (
                              <tr
                                key={item.id}
                                className="hover:bg-[var(--pomi-bg)]/45 transition-colors"
                              >
                                {/* Item Name */}
                                <td className="py-3 px-3">
                                  {editingItemId === item.id ? (
                                    <div className="flex items-center gap-1">
                                      <input
                                        type="text"
                                        value={editingItemName}
                                        onChange={(e) => setEditingItemName(e.target.value)}
                                        className="px-2 py-1 text-xs pomi-input w-24"
                                        autoFocus
                                      />
                                      <button
                                        type="button"
                                        disabled={busyActionId === `rename-item-${item.id}`}
                                        onClick={() => void handleRenameItem(item.id)}
                                        className="p-1 text-[var(--pomi-success-text)] disabled:opacity-50"
                                      >
                                        {busyActionId === `rename-item-${item.id}` ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <Check className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingItemId(null)}
                                        className="p-1 text-[var(--pomi-text-muted)]"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  ) : (
                                      <div>
                                        <div className="flex items-center gap-1">
                                          <span className="font-semibold text-[var(--pomi-text)] text-xs sm:text-sm">
                                            {item.name}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setEditingItemId(item.id);
                                              setEditingItemName(item.name);
                                            }}
                                            className="p-1 text-[var(--pomi-text-muted)] hover:text-[var(--pomi-text)]"
                                            title="ویرایش نام"
                                          >
                                            <Edit3 className="w-3 h-3" />
                                          </button>
                                        </div>
                                        <div className="text-[11px] text-[var(--pomi-text-muted)] tabular-nums">
                                          {formatMinutesFa(budgetBlocks * 25)}
                                        </div>
                                        {(weeklyItemNotes.get(item.id)?.length ?? 0) > 0 && (
                                          <div className="mt-1.5 space-y-0.5 max-w-[200px]">
                                            {weeklyItemNotes.get(item.id)!.map((entry) => (
                                              <button
                                                key={entry.isoJalali}
                                                type="button"
                                                onClick={() => setDialogDayDate(entry.isoJalali)}
                                                title={`${entry.weekdayName}: ${entry.titles.join('، ')}`}
                                                className="block w-full text-right text-[10px] text-[var(--pomi-text-secondary)] hover:text-[var(--pomi-primary)] truncate transition-colors"
                                              >
                                                <span className="font-semibold">{entry.weekdayName}:</span>{' '}
                                                <span>{entry.titles.join('، ')}</span>
                                              </button>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                  )}
                                </td>

                                {/* Weekly Budget Stepper (with direct number typing) */}
                                <td className="py-3 px-2 text-center">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setBudgetInputDrafts((p) => {
                                          const next = { ...p };
                                          delete next[item.id];
                                          return next;
                                        });
                                        handleSetAllocation(item.id, budgetBlocks - 1);
                                      }}
                                      className="pomi-btn-secondary w-6 h-7 inline-flex items-center justify-center"
                                      aria-label={`کاهش بودجه هفته ${item.name}`}
                                    >
                                      <Minus className="w-3 h-3" />
                                    </button>
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      dir="ltr"
                                      value={
                                        budgetInputDrafts[item.id] !== undefined
                                          ? budgetInputDrafts[item.id]
                                          : toPersianDigits(budgetBlocks)
                                      }
                                      onFocus={(e) => {
                                        const target = e.currentTarget;
                                        setBudgetInputDrafts((p) => ({
                                          ...p,
                                          [item.id]: String(budgetBlocks),
                                        }));
                                        requestAnimationFrame(() => target.select());
                                      }}
                                      onChange={(e) => {
                                        const ascii = normalizeDigitsToAscii(e.target.value);
                                        setBudgetInputDrafts((p) => ({
                                          ...p,
                                          [item.id]: ascii,
                                        }));
                                        if (ascii !== '') {
                                          handleSetAllocation(item.id, Number(ascii));
                                        }
                                      }}
                                      onBlur={() => {
                                        const draft = budgetInputDrafts[item.id];
                                        if (draft !== undefined) {
                                          handleSetAllocation(
                                            item.id,
                                            draft === '' ? 0 : Number(draft)
                                          );
                                          setBudgetInputDrafts((p) => {
                                            const next = { ...p };
                                            delete next[item.id];
                                            return next;
                                          });
                                        }
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.currentTarget.blur();
                                        } else if (e.key === 'Escape') {
                                          setBudgetInputDrafts((p) => {
                                            const next = { ...p };
                                            delete next[item.id];
                                            return next;
                                          });
                                          e.currentTarget.blur();
                                        } else if (e.key === 'ArrowUp') {
                                          e.preventDefault();
                                          const cur =
                                            Number(budgetInputDrafts[item.id] ?? budgetBlocks) || 0;
                                          const nextVal = Math.min(200, cur + 1);
                                          setBudgetInputDrafts((p) => ({
                                            ...p,
                                            [item.id]: String(nextVal),
                                          }));
                                          handleSetAllocation(item.id, nextVal);
                                        } else if (e.key === 'ArrowDown') {
                                          e.preventDefault();
                                          const cur =
                                            Number(budgetInputDrafts[item.id] ?? budgetBlocks) || 0;
                                          const nextVal = Math.max(0, cur - 1);
                                          setBudgetInputDrafts((p) => ({
                                            ...p,
                                            [item.id]: String(nextVal),
                                          }));
                                          handleSetAllocation(item.id, nextVal);
                                        }
                                      }}
                                      aria-label={`بودجه هفته ${item.name}`}
                                      className="w-11 text-center py-1 text-xs font-bold pomi-input tabular-nums"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setBudgetInputDrafts((p) => {
                                          const next = { ...p };
                                          delete next[item.id];
                                          return next;
                                        });
                                        handleSetAllocation(item.id, budgetBlocks + 1);
                                      }}
                                      className="pomi-btn-secondary w-6 h-7 inline-flex items-center justify-center"
                                      aria-label={`افزودن بودجه هفته ${item.name}`}
                                    >
                                      <Plus className="w-3 h-3" />
                                    </button>
                                  </div>
                                </td>

                                {/* 7 Day Cells: Saturday -> Friday (with direct number typing) */}
                                {weekDays.map((day) => {
                                  const isToday = day.isoJalali === todayDate;
                                  const cellKey = `${day.isoJalali}::${item.id}`;
                                  const cell = dayItemCounts.get(cellKey) ?? {
                                    planned: 0,
                                    completed: 0,
                                    pending: 0,
                                  };
                                  const cellNotes = dayItemNotes.get(cellKey) ?? [];
                                  const draftCellVal = cellInputDrafts[cellKey];

                                  return (
                                    <td
                                      key={day.isoJalali}
                                      className={`py-2.5 px-1 text-center ${
                                        isToday ? 'bg-[var(--pomi-accent-surface)]/30' : ''
                                      }`}
                                    >
                                      <div className="inline-flex items-center gap-0.5 rounded-[10px] border border-[var(--pomi-border)] bg-[var(--pomi-surface)] px-0.5 py-0.5">
                                        <button
                                          type="button"
                                          disabled={cell.pending === 0}
                                          onClick={() => {
                                            setCellInputDrafts((p) => {
                                              const next = { ...p };
                                              delete next[cellKey];
                                              return next;
                                            });
                                            handleRemovePendingBlockFromDay(day.isoJalali, item.id);
                                          }}
                                          aria-label={`کم کردن از ${day.weekdayName} برای ${item.name}`}
                                          className="w-5 h-6 inline-flex items-center justify-center rounded-[6px] text-[var(--pomi-text-secondary)] hover:bg-[var(--pomi-surface-muted)] disabled:opacity-25 transition-colors"
                                        >
                                          <Minus className="w-3 h-3" />
                                        </button>
                                        <input
                                          type="text"
                                          inputMode="numeric"
                                          dir="ltr"
                                          value={
                                            draftCellVal !== undefined
                                              ? draftCellVal
                                              : toPersianDigits(cell.planned)
                                          }
                                          onFocus={(e) => {
                                            const target = e.currentTarget;
                                            setCellInputDrafts((p) => ({
                                              ...p,
                                              [cellKey]: String(cell.planned),
                                            }));
                                            requestAnimationFrame(() => target.select());
                                          }}
                                          onChange={(e) => {
                                            const ascii = normalizeDigitsToAscii(e.target.value);
                                            setCellInputDrafts((p) => ({
                                              ...p,
                                              [cellKey]: ascii,
                                            }));
                                          }}
                                          onBlur={() => {
                                            const draft = cellInputDrafts[cellKey];
                                            if (draft !== undefined) {
                                              const parsed = draft === '' ? 0 : Number(draft);
                                              handleSetDayItemCount(
                                                day.isoJalali,
                                                item.id,
                                                parsed
                                              );
                                              setCellInputDrafts((p) => {
                                                const next = { ...p };
                                                delete next[cellKey];
                                                return next;
                                              });
                                            }
                                          }}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.currentTarget.blur();
                                            } else if (e.key === 'Escape') {
                                              setCellInputDrafts((p) => {
                                                const next = { ...p };
                                                delete next[cellKey];
                                                return next;
                                              });
                                              e.currentTarget.blur();
                                            } else if (e.key === 'ArrowUp') {
                                              e.preventDefault();
                                              const cur =
                                                Number(cellInputDrafts[cellKey] ?? cell.planned) ||
                                                0;
                                              const nextVal = Math.min(50, cur + 1);
                                              setCellInputDrafts((p) => ({
                                                ...p,
                                                [cellKey]: String(nextVal),
                                              }));
                                              handleSetDayItemCount(
                                                day.isoJalali,
                                                item.id,
                                                nextVal
                                              );
                                            } else if (e.key === 'ArrowDown') {
                                              e.preventDefault();
                                              const cur =
                                                Number(cellInputDrafts[cellKey] ?? cell.planned) ||
                                                0;
                                              const nextVal = Math.max(cell.completed, cur - 1);
                                              setCellInputDrafts((p) => ({
                                                ...p,
                                                [cellKey]: String(nextVal),
                                              }));
                                              handleSetDayItemCount(
                                                day.isoJalali,
                                                item.id,
                                                nextVal
                                              );
                                            }
                                          }}
                                          aria-label={`تعداد بلوک ${day.weekdayName} برای ${item.name}`}
                                          className={`w-7 text-center bg-transparent border-0 rounded-[6px] py-0.5 text-xs font-bold tabular-nums focus:bg-[var(--pomi-surface-muted)] ${
                                            cell.planned > 0
                                              ? cell.completed === cell.planned
                                                ? 'text-[var(--pomi-success-text)]'
                                                : 'text-[var(--pomi-primary)]'
                                              : 'text-[var(--pomi-text-muted)]'
                                          }`}
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setCellInputDrafts((p) => {
                                              const next = { ...p };
                                              delete next[cellKey];
                                              return next;
                                            });
                                            handleAddBlockToDay(day.isoJalali, item.id);
                                          }}
                                          aria-label={`افزودن به ${day.weekdayName} برای ${item.name}`}
                                          className="w-5 h-6 inline-flex items-center justify-center rounded-[6px] text-[var(--pomi-text-secondary)] hover:bg-[var(--pomi-accent-surface)] hover:text-[var(--pomi-primary)] transition-colors"
                                        >
                                          <Plus className="w-3 h-3" />
                                        </button>
                                      </div>
                                      {cell.completed > 0 && (
                                        <div className="text-[10px] text-[var(--pomi-success-text)] font-medium tabular-nums mt-0.5">
                                          {toPersianDigits(cell.completed)}✓
                                        </div>
                                      )}
                                      {cellNotes.length > 0 && (
                                        <button
                                          type="button"
                                          onClick={() => setDialogDayDate(day.isoJalali)}
                                          title={cellNotes.join('، ')}
                                          className="mt-0.5 block mx-auto max-w-[74px] truncate text-[10px] text-[var(--pomi-text-secondary)] hover:text-[var(--pomi-primary)] transition-colors"
                                        >
                                          {cellNotes.join('، ')}
                                        </button>
                                      )}
                                    </td>
                                  );
                                })}

                                {/* Distribution Status */}
                                <td className="py-3 px-2 text-center text-xs tabular-nums whitespace-nowrap">
                                  {budgetBlocks === 0 ? (
                                    <span className="text-[var(--pomi-text-secondary)]">
                                      {usage.planned > 0
                                        ? `${toPersianDigits(usage.planned)} چیده‌شده`
                                        : 'آزاد'}
                                    </span>
                                  ) : unscheduled > 0 ? (
                                    <div>
                                      <div className="font-bold text-[var(--pomi-text)]">
                                        {toPersianDigits(usage.planned)} از {toPersianDigits(budgetBlocks)}
                                      </div>
                                      <div className="text-[10px] text-[var(--pomi-text-secondary)]">
                                        {toPersianDigits(unscheduled)} مانده
                                      </div>
                                    </div>
                                  ) : unscheduled === 0 ? (
                                    <div className="font-bold text-[var(--pomi-success-text)]">
                                      کامل ({toPersianDigits(usage.planned)}/{toPersianDigits(budgetBlocks)})
                                    </div>
                                  ) : (
                                    <div>
                                      <div className="font-bold text-[var(--pomi-warning-text)]">
                                        {toPersianDigits(usage.planned)} از {toPersianDigits(budgetBlocks)}
                                      </div>
                                      <div className="text-[10px] text-[var(--pomi-warning-text)]">
                                        {toPersianDigits(Math.abs(unscheduled))} مازاد
                                      </div>
                                    </div>
                                  )}
                                </td>

                                {/* Row Actions */}
                                <td className="py-3 px-2 text-left">
                                  <div className="inline-flex items-center justify-end gap-0.5">
                                    <button
                                      type="button"
                                      disabled={isItemBusy}
                                      onClick={() => void handleToggleItemArchived(item.id, true)}
                                      className="p-1.5 rounded-lg text-[var(--pomi-text-muted)] hover:text-[var(--pomi-warning-text)] disabled:opacity-50 transition-colors"
                                      title="غیرفعال کردن آیتم"
                                    >
                                      {busyActionId === `arch-item-${item.id}` ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Archive className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isItemBusy}
                                      onClick={() => void handleDeleteItem(item.id)}
                                      className="p-1.5 rounded-lg text-[var(--pomi-text-muted)] hover:text-[var(--pomi-error)] disabled:opacity-50 transition-colors"
                                      title="حذف کامل"
                                    >
                                      {busyActionId === `del-item-${item.id}` ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Trash2 className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>

                      {/* Group + All-Week Filled Time Footer */}
                      {groupItems.length > 0 && (
                        <tfoot>
                          <tr className="border-t border-[var(--pomi-border)] bg-[var(--pomi-bg)]/45 text-[11px] font-semibold text-[var(--pomi-text-secondary)] tabular-nums">
                            <td className="py-2.5 px-3">جمع {group.name}</td>
                            <td className="py-2.5 px-2 text-center">
                              {toPersianDigits(groupBudgetBlocks)} بلوک
                            </td>
                            {weekDays.map((day) => {
                              const sumDay = groupItems.reduce(
                                (acc, item) =>
                                  acc +
                                  (dayItemCounts.get(`${day.isoJalali}::${item.id}`)?.planned ?? 0),
                                0
                              );
                              return (
                                <td key={day.isoJalali} className="py-2.5 px-1 text-center">
                                  {sumDay > 0 ? `${toPersianDigits(sumDay)} بلوک` : '—'}
                                </td>
                              );
                            })}
                            <td className="py-2.5 px-2 text-center">
                              {toPersianDigits(groupScheduledBlocks)} چیده‌شده
                            </td>
                            <td />
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  {/* Inline Add Item Footer */}
                  <form
                    onSubmit={(e) => void handleAddItem(group.id, e)}
                    className="px-5 py-3 border-t border-[var(--pomi-border)] bg-[var(--pomi-bg)]/40 flex flex-wrap items-center gap-2"
                  >
                    <input
                      type="text"
                      value={newItemInputs[group.id] || ''}
                      onChange={(e) =>
                        setNewItemInputs((prev) => ({
                          ...prev,
                          [group.id]: e.target.value,
                        }))
                      }
                      placeholder={`فعالیت جدید زیر «${group.name}»...`}
                      className="pomi-input w-full min-w-0 px-3 py-2 text-xs sm:w-auto sm:min-w-[200px] sm:flex-1"
                    />
                    <button
                      type="submit"
                      disabled={addingItemGroupId === group.id || !(newItemInputs[group.id] || '').trim()}
                      className="pomi-btn-secondary min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
                    >
                      {addingItemGroupId === group.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>{addingItemGroupId === group.id ? 'در حال افزودن...' : 'افزودن آیتم'}</span>
                    </button>
                  </form>
                </section>
              );
            })}
          </div>
        )}

        {/* Archived Section */}
        {(archivedGroups.length > 0 || archivedItemsInActiveGroups.length > 0) && (
          <section className="pomi-card overflow-hidden">
            <button
              type="button"
              onClick={() => setShowArchivedSection((v) => !v)}
              className="w-full px-5 py-4 flex items-center justify-between gap-3 text-right hover:bg-[var(--pomi-bg)]/50 transition-colors"
            >
              <div>
                <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                  موارد غیرفعال
                </h3>
                <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5 tabular-nums flex flex-wrap items-center gap-1.5">
                  <span>
                    {toPersianDigits(archivedGroups.length + archivedItemsInActiveGroups.length)} مورد
                  </span>
                  <span aria-hidden="true">|</span>
                  <span>سوابق این موارد همچنان در گزارش‌ها محفوظ است</span>
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--pomi-primary)] shrink-0">
                <span>{showArchivedSection ? 'بستن' : 'نمایش'}</span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform ${
                    showArchivedSection ? 'rotate-180' : ''
                  }`}
                />
              </span>
            </button>

            {showArchivedSection && (
              <div className="border-t border-[var(--pomi-border)] divide-y divide-[var(--pomi-border)]">
                {archivedGroups.map((grp) => {
                  const subItemsCount = categories.filter((c) => c.groupId === grp.id).length;
                  return (
                    <div
                      key={grp.id}
                      className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 bg-[var(--pomi-bg)]/40"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-3 h-3 rounded-[4px] shrink-0 opacity-60"
                          style={{ backgroundColor: grp.color }}
                        />
                        <div>
                          <div className="text-sm font-semibold text-[var(--pomi-text)]">
                            {grp.name}
                          </div>
                          <div className="text-[11px] text-[var(--pomi-text-muted)] tabular-nums flex items-center gap-1.5">
                            <span>دسته‌بندی کلی</span>
                            <span aria-hidden="true">|</span>
                            <span>{toPersianDigits(subItemsCount)} آیتم</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyActionId === `arch-grp-${grp.id}`}
                          onClick={() => void handleToggleGroupArchived(grp.id, false)}
                          className="pomi-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--pomi-success-text)] disabled:opacity-50"
                        >
                          {busyActionId === `arch-grp-${grp.id}` ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ArchiveRestore className="w-3.5 h-3.5" />
                          )}
                          <span>فعال‌سازی مجدد</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyActionId === `del-grp-${grp.id}`}
                          onClick={() => void handleDeleteGroup(grp.id)}
                          className="p-1.5 rounded-lg text-[var(--pomi-text-muted)] hover:text-[var(--pomi-error)] disabled:opacity-50"
                          title="حذف کامل"
                        >
                          {busyActionId === `del-grp-${grp.id}` ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}

                {archivedItemsInActiveGroups.map((item) => {
                  const parentGrp = groupMap.get(item.groupId);
                  return (
                    <div
                      key={item.id}
                      className="px-5 py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-2.5 h-2.5 rounded-[4px] shrink-0 opacity-60"
                          style={{ backgroundColor: parentGrp?.color ?? '#746B66' }}
                        />
                        <div>
                          <div className="text-sm font-medium text-[var(--pomi-text)]">
                            {item.name}
                          </div>
                          <div className="text-[11px] text-[var(--pomi-text-muted)]">
                            زیرمجموعه «{parentGrp?.name ?? '—'}»
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyActionId === `arch-item-${item.id}`}
                          onClick={() => void handleToggleItemArchived(item.id, false)}
                          className="pomi-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--pomi-success-text)] disabled:opacity-50"
                        >
                          {busyActionId === `arch-item-${item.id}` ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ArchiveRestore className="w-3.5 h-3.5" />
                          )}
                          <span>فعال‌سازی مجدد</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyActionId === `del-item-${item.id}`}
                          onClick={() => void handleDeleteItem(item.id)}
                          className="p-1.5 rounded-lg text-[var(--pomi-text-muted)] hover:text-[var(--pomi-error)] disabled:opacity-50"
                          title="حذف کامل"
                        >
                          {busyActionId === `del-item-${item.id}` ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Weekly Goal Note */}
        <section className="pomi-card p-5">
          <label
            htmlFor="week-note"
            className="block text-xs font-semibold text-[var(--pomi-text-secondary)] mb-2"
          >
            هدف و یادداشت کلی این هفته
          </label>
          <input
            id="week-note"
            type="text"
            value={draftNote}
            onChange={(e) => setDraftNote(e.target.value)}
            placeholder="مثلاً: اتمام فصل‌های ۱ تا ۴ کتاب و پیاده‌سازی نسخه اولیه..."
            className="w-full px-3.5 py-2.5 text-sm pomi-input"
          />
        </section>
      </div>

      {/* ================================================================= */}
      {/* DAY SCHEDULE MODAL DIALOG                                         */}
      {/* Opens when clicking any day card OR day column header in tables!  */}
      {/* ================================================================= */}
      {dialogDayDate && dialogInfo && dialogRecord && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px]"
          onClick={() => setDialogDayDate(null)}
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="day-schedule-dialog-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[85dvh] bg-[var(--pomi-surface)] text-[var(--pomi-text)] border border-[var(--pomi-border)] rounded-[22px] shadow-2xl flex flex-col overflow-hidden pomi-enter"
          >
            {/* Dialog Header */}
            <div className="px-6 py-4 border-b border-[var(--pomi-border)] bg-[var(--pomi-bg)]/60 flex items-center justify-between gap-3">
              <div>
                <h3 id="day-schedule-dialog-title" className="text-base font-bold">
                  برنامه {dialogInfo.formattedFa}
                </h3>
                <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5 tabular-nums flex flex-wrap items-center gap-1.5">
                  <span>{toPersianDigits(dialogRecord.blocks.length)} بلوک برنامه‌ریزی‌شده</span>
                  <span aria-hidden="true">|</span>
                  <span>
                    {formatMinutesFa(
                      dialogRecord.blocks.reduce((s, b) => s + (b.durationMinutes || 25), 0)
                    )}
                  </span>
                  <span aria-hidden="true">|</span>
                  <span>
                    {toPersianDigits(
                      dialogRecord.blocks.filter((b) => b.status === 'completed').length
                    )}{' '}
                    تکمیل‌شده
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDialogDayDate(null)}
                aria-label="بستن برنامه روز"
                className="pomi-btn-secondary w-9 h-9 inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Dialog Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* Quick Add Block to This Day */}
              {activeItems.length > 0 && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleAddBlockToDay(dialogDayDate, dialogItemId, dialogBlockTitle);
                    setDialogBlockTitle('');
                  }}
                  className="p-3 rounded-[16px] bg-[var(--pomi-bg)] border border-[var(--pomi-border)] flex flex-wrap items-center gap-2"
                >
                  <select
                    value={dialogItemId}
                    onChange={(e) => setDialogItemId(e.target.value)}
                    aria-label="انتخاب فعالیت برای افزودن به این روز"
                    className="flex-1 min-w-[150px] px-3 py-2 text-xs font-medium pomi-input bg-[var(--pomi-surface)]"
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
                    value={dialogBlockTitle}
                    onChange={(e) => setDialogBlockTitle(e.target.value)}
                    placeholder="عنوان جزئی (اختیاری)..."
                    className="flex-1 min-w-[130px] px-3 py-2 text-xs pomi-input bg-[var(--pomi-surface)]"
                  />
                  <button
                    type="submit"
                    className="pomi-btn-primary px-3.5 py-2 text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>افزودن</span>
                  </button>
                </form>
              )}

              {/* Blocks List for This Day */}
              {dialogRecord.blocks.length === 0 ? (
                <div className="py-8 text-center flex flex-col items-center">
                  <PomiMascot mood="empty" size={56} />
                  <p className="mt-3 text-sm font-bold text-[var(--pomi-text)]">
                    برای این روز هنوز بلوکی چیده نشده
                  </p>
                  <p className="mt-1 text-xs text-[var(--pomi-text-secondary)]">
                    از کادر بالا یا از جدول‌های بودجه می‌تونی بلوک ۲۵ دقیقه‌ای اضافه کنی.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {dialogRecord.blocks.map((blk, idx) => {
                    const item = itemMap.get(blk.categoryId);
                    const grp = item ? groupMap.get(item.groupId) : undefined;
                    const done = blk.status === 'completed';

                    return (
                      <div
                        key={blk.id}
                        className="px-3.5 py-2.5 rounded-[14px] border border-[var(--pomi-border)] bg-[var(--pomi-bg)]/50 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => handleToggleBlockStatusInDialog(dialogDayDate, blk.id)}
                            aria-label={done ? 'برگشت به در انتظار' : 'علامت تکمیل'}
                            className={`w-5 h-5 rounded-[6px] border flex items-center justify-center shrink-0 transition-colors ${
                              done
                                ? 'bg-[var(--pomi-success)] border-[var(--pomi-success)] text-white'
                                : 'border-[var(--pomi-border-strong)] bg-[var(--pomi-surface)] hover:border-[var(--pomi-primary)]'
                            }`}
                          >
                            {done && <Check className="w-3.5 h-3.5" />}
                          </button>

                          <span className="text-xs text-[var(--pomi-text-muted)] tabular-nums">
                            {toPersianDigits(idx + 1)}.
                          </span>

                          <span
                            className="w-2.5 h-2.5 rounded-[4px] shrink-0"
                            style={{ backgroundColor: grp?.color ?? '#FF6347' }}
                          />

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              {grp && (
                                <>
                                  <span className="text-[var(--pomi-text-secondary)]">
                                    {grp.name}
                                  </span>
                                  <span className="text-[var(--pomi-text-muted)]">/</span>
                                </>
                              )}
                              <span
                                className={`font-bold ${
                                  done
                                    ? 'line-through text-[var(--pomi-text-muted)]'
                                    : 'text-[var(--pomi-text)]'
                                }`}
                              >
                                {item?.name ?? blk.categoryId}
                              </span>
                              {blk.title && (
                                <>
                                  <span className="text-[var(--pomi-text-muted)]">·</span>
                                  <span className="text-[var(--pomi-text-secondary)] truncate">
                                    {blk.title}
                                  </span>
                                </>
                              )}
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--pomi-text-muted)] tabular-nums">
                              <Clock className="w-3 h-3" />
                              <span>{toPersianDigits(blk.durationMinutes || 25)} دقیقه</span>
                              {blk.completedAt && <span>· تکمیل در {blk.completedAt}</span>}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <PomiMiniTomato size={16} completed={done} />
                          <button
                            type="button"
                            onClick={() => handleDeleteBlockInDialog(dialogDayDate, blk.id)}
                            aria-label="حذف بلوک"
                            className="p-1.5 rounded-lg text-[var(--pomi-text-muted)] hover:text-[var(--pomi-error)] transition-colors"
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

            {/* Dialog Footer */}
            <div className="px-6 py-4 border-t border-[var(--pomi-border)] bg-[var(--pomi-bg)]/60 flex items-center justify-end">
              <button
                type="button"
                onClick={() => setDialogDayDate(null)}
                className="pomi-btn-secondary px-5 py-2 text-xs font-semibold"
              >
                بستن
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
