import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowUpLeft,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  FolderPlus,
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
import { PomiMascot } from './PomiMascot.tsx';

const PRESET_COLORS = [
  '#FF6347',
  '#65A875',
  '#D99B26',
  '#FF9B85',
  '#4F86C6',
  '#9C6ADE',
];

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
  onOpenDay: (date: string) => void;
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
  onOpenDay,
}) => {
  const savedBudget = weeklyBudgets[selectedWeekId];
  const [draftAllocations, setDraftAllocations] = useState<Record<string, number>>(
    () => savedBudget?.allocations ?? {}
  );
  const [draftNote, setDraftNote] = useState<string>(() => savedBudget?.note ?? '');
  const [editingWeekRef, setEditingWeekRef] = useState(selectedWeekId);

  if (editingWeekRef !== selectedWeekId) {
    setEditingWeekRef(selectedWeekId);
    setDraftAllocations(weeklyBudgets[selectedWeekId]?.allocations ?? {});
    setDraftNote(weeklyBudgets[selectedWeekId]?.note ?? '');
  }

  const [focusedDayDate, setFocusedDayDate] = useState<string>(() => todayDate);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupColor, setNewGroupColor] = useState(PRESET_COLORS[0]);
  const [newItemInputs, setNewItemInputs] = useState<Record<string, string>>({});

  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState('');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingItemName, setEditingItemName] = useState('');

  const [savingBudget, setSavingBudget] = useState(false);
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

  // Per-item weekly totals + per-day breakdown
  const { weeklyActuals, dayItemCounts, dayTotals } = useMemo(() => {
    const actuals = new Map<string, { planned: number; completed: number }>();
    const perDayItem = new Map<string, { planned: number; completed: number; pending: number }>();
    const perDayTotal = new Map<string, { planned: number; completed: number }>();

    for (const day of weekDays) {
      const rec = dailyRecords[day.isoJalali];
      const daySummary = { planned: 0, completed: 0 };
      if (rec) {
        for (const blk of rec.blocks) {
          daySummary.planned += 1;
          if (blk.status === 'completed') daySummary.completed += 1;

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
        }
      }
      perDayTotal.set(day.isoJalali, daySummary);
    }

    return {
      weeklyActuals: actuals,
      dayItemCounts: perDayItem,
      dayTotals: perDayTotal,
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
  const totalCompletedBlocks = weekDays.reduce(
    (sum, day) => sum + (dayTotals.get(day.isoJalali)?.completed ?? 0),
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

  const handleAddBlockToDay = (isoDate: string, itemId: string) => {
    const rec = getOrCreateDayRecord(isoDate);
    const newBlock: DailyBlock = {
      id: `blk-${crypto.randomUUID().slice(0, 8)}`,
      categoryId: itemId,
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

  const handleSetAllocation = (itemId: string, value: number) => {
    const clamped = Math.max(0, Math.min(200, Math.floor(value) || 0));
    setDraftAllocations((prev) => ({ ...prev, [itemId]: clamped }));
  };

  const handleAddGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    const newGrp: CategoryGroup = {
      id: `grp-${crypto.randomUUID().slice(0, 8)}`,
      name: trimmed,
      color: newGroupColor,
    };
    await onSaveTaxonomy([...groups, newGrp], categories);
    setNewGroupName('');
    setNewGroupColor(PRESET_COLORS[(groups.length + 1) % PRESET_COLORS.length]);
  };

  const handleRenameGroup = async (groupId: string) => {
    const trimmed = editingGroupName.trim();
    if (!trimmed) return;
    await onSaveTaxonomy(
      groups.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g)),
      categories
    );
    setEditingGroupId(null);
  };

  const handleDeleteGroup = async (groupId: string) => {
    await onSaveTaxonomy(
      groups.filter((g) => g.id !== groupId),
      categories.filter((c) => c.groupId !== groupId)
    );
  };

  const handleToggleGroupArchived = async (groupId: string, archived: boolean) => {
    await onSaveTaxonomy(
      groups.map((g) => (g.id === groupId ? { ...g, archived } : g)),
      categories
    );
  };

  const handleAddItem = async (groupId: string, e: React.FormEvent) => {
    e.preventDefault();
    const rawName = (newItemInputs[groupId] || '').trim();
    if (!rawName) return;
    const newItem: Category = {
      id: `cat-${crypto.randomUUID().slice(0, 8)}`,
      groupId,
      name: rawName,
    };
    await onSaveTaxonomy(groups, [...categories, newItem]);
    setNewItemInputs((prev) => ({ ...prev, [groupId]: '' }));
  };

  const handleRenameItem = async (itemId: string) => {
    const trimmed = editingItemName.trim();
    if (!trimmed) return;
    await onSaveTaxonomy(
      groups,
      categories.map((c) => (c.id === itemId ? { ...c, name: trimmed } : c))
    );
    setEditingItemId(null);
  };

  const handleDeleteItem = async (itemId: string) => {
    await onSaveTaxonomy(
      groups,
      categories.filter((c) => c.id !== itemId)
    );
  };

  const handleToggleItemArchived = async (itemId: string, archived: boolean) => {
    await onSaveTaxonomy(
      groups,
      categories.map((c) => (c.id === itemId ? { ...c, archived } : c))
    );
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

  return (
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
              <h2 className="text-base sm:text-lg font-bold text-[var(--pomi-text)]">
                بودجه و برنامه هفته · {weekRangeLabel}
              </h2>
              <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5">
                بودجه کلی هر موضوع رو مشخص کن و بلوک‌های ۲۵ دقیقه‌ای رو روی روزهای شنبه تا جمعه بچین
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
              onClick={handleSave}
              disabled={savingBudget}
              className="pomi-btn-primary min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold disabled:opacity-60 whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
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
              {formatMinutesFa(totalScheduledBlocks * 25)}
            </div>
            <div className="text-[11px] text-[var(--pomi-text-muted)] tabular-nums">
              {toPersianDigits(totalScheduledBlocks)} بلوک روی روزهای هفته
            </div>
          </div>

          <div className="rounded-[16px] bg-[var(--pomi-success-soft)]/60 border border-[var(--pomi-success)]/25 p-3.5">
            <div className="text-xs text-[var(--pomi-success-text)]">انجام‌شده تا الان</div>
            <div className="mt-1 text-lg font-bold text-[var(--pomi-success-text)] tabular-nums">
              {formatMinutesFa(totalCompletedBlocks * 25)}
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

      {/* 2. 7-Day Week Overview Cards (شنبه تا جمعه) */}
      <section className="pomi-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[var(--pomi-primary)]" />
            <h3 className="text-sm font-bold text-[var(--pomi-text)]">
              برنامه روزهای هفته (شنبه تا جمعه)
            </h3>
          </div>
          <span className="text-xs text-[var(--pomi-text-secondary)]">
            روی هر روز کلیک کن تا ستونش هایلایت بشه، یا مستقیم وارد تایمر همون روز شو
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {weekDays.map((day) => {
            const isToday = day.isoJalali === todayDate;
            const isFocused = day.isoJalali === focusedDayDate;
            const rec = dailyRecords[day.isoJalali];
            const summary = dayTotals.get(day.isoJalali) ?? { planned: 0, completed: 0 };

            // Summarize items scheduled on this day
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
                onClick={() => setFocusedDayDate(day.isoJalali)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setFocusedDayDate(day.isoJalali);
                  }
                }}
                className={`rounded-[16px] border p-3 flex flex-col justify-between gap-2.5 cursor-pointer transition-colors min-h-[138px] ${
                  isFocused
                    ? 'border-[var(--pomi-primary)] bg-[var(--pomi-accent-surface)]/45'
                    : 'border-[var(--pomi-border)] bg-[var(--pomi-bg)]/60 hover:bg-[var(--pomi-surface-muted)]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-xs font-bold ${
                        isToday || isFocused
                          ? 'text-[var(--pomi-primary)]'
                          : 'text-[var(--pomi-text)]'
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

                  {/* Scheduled items preview */}
                  <div className="mt-2.5 space-y-1">
                    {dayItems.length === 0 ? (
                      <p className="text-[11px] text-[var(--pomi-text-muted)]">بدون برنامه</p>
                    ) : (
                      <>
                        {dayItems.slice(0, 2).map(([catId, cnt]) => {
                          const cat = itemMap.get(catId);
                          const grp = cat ? groupMap.get(cat.groupId) : undefined;
                          return (
                            <div
                              key={catId}
                              className="flex items-center justify-between gap-1 text-[11px] text-[var(--pomi-text)]"
                            >
                              <div className="flex items-center gap-1 min-w-0">
                                <span
                                  className="w-2 h-2 rounded-[3px] shrink-0"
                                  style={{ backgroundColor: grp?.color ?? '#FF6347' }}
                                />
                                <span className="truncate">{cat?.name ?? catId}</span>
                              </div>
                              <span className="font-bold tabular-nums shrink-0">
                                ×{toPersianDigits(cnt)}
                              </span>
                            </div>
                          );
                        })}
                        {dayItems.length > 2 && (
                          <div className="text-[10px] text-[var(--pomi-text-secondary)] tabular-nums">
                            +{toPersianDigits(dayItems.length - 2)} مورد دیگر
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-[var(--pomi-border)] flex items-center justify-between gap-1 text-[11px]">
                  <span className="font-semibold text-[var(--pomi-text)] tabular-nums">
                    {summary.planned > 0
                      ? `${toPersianDigits(summary.planned)} بلوک (${formatMinutesFa(summary.planned * 25)})`
                      : '۰ بلوک'}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenDay(day.isoJalali);
                    }}
                    title={`باز کردن ${day.weekdayName} در تمرکز امروز`}
                    className="p-1 rounded-[8px] text-[var(--pomi-primary)] hover:bg-[var(--pomi-surface)] transition-colors"
                    aria-label={`رفتن به تایمر ${day.weekdayName}`}
                  >
                    <ArrowUpLeft className="w-3.5 h-3.5" />
                  </button>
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
              className="pomi-btn-primary w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 py-2 px-4 text-xs font-bold whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>ساخت دسته</span>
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
                          onClick={() => void handleRenameGroup(group.id)}
                          className="p-1.5 text-[var(--pomi-success-text)] rounded-lg"
                          title="ذخیره نام"
                        >
                          <Check className="w-4 h-4" />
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
                      onClick={() => void handleToggleGroupArchived(group.id, true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[10px] text-[var(--pomi-text-secondary)] hover:bg-[var(--pomi-surface-muted)] transition-colors"
                      title="غیرفعال کردن دسته‌بندی (سوابق در گزارش‌ها می‌ماند)"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>غیرفعال‌سازی</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteGroup(group.id)}
                      className="p-1.5 rounded-[10px] text-[var(--pomi-text-muted)] hover:text-[var(--pomi-error)] transition-colors"
                      title="حذف کامل دسته‌بندی"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Day-by-Day Weekly Planning Matrix */}
                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse min-w-[920px]">
                    <thead>
                      <tr className="border-b border-[var(--pomi-border)] text-xs font-semibold text-[var(--pomi-text-secondary)]">
                        <th className="py-3 px-4 min-w-[170px]">فعالیت / آیتم</th>
                        <th className="py-3 px-3 text-center whitespace-nowrap">بودجه هفته</th>
                        {weekDays.map((day) => {
                          const isFocused = day.isoJalali === focusedDayDate;
                          const isToday = day.isoJalali === todayDate;
                          return (
                            <th
                              key={day.isoJalali}
                              className={`py-2.5 px-1.5 text-center whitespace-nowrap transition-colors ${
                                isFocused ? 'bg-[var(--pomi-accent-surface)]/50' : ''
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => onOpenDay(day.isoJalali)}
                                title={`باز کردن ${day.weekdayName} در تایمر امروز`}
                                className="inline-flex flex-col items-center hover:text-[var(--pomi-primary)] transition-colors"
                              >
                                <span className={isToday ? 'text-[var(--pomi-primary)] font-bold' : ''}>
                                  {day.weekdayName}
                                </span>
                                <span className="text-[10px] font-normal text-[var(--pomi-text-muted)] tabular-nums">
                                  {day.shortFa}
                                </span>
                              </button>
                            </th>
                          );
                        })}
                        <th className="py-3 px-3 text-center whitespace-nowrap">وضعیت تقسیم</th>
                        <th className="py-3 px-3 text-left whitespace-nowrap">عملیات</th>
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

                          return (
                            <tr
                              key={item.id}
                              className="hover:bg-[var(--pomi-bg)]/45 transition-colors"
                            >
                              {/* Item Name */}
                              <td className="py-3 px-4">
                                {editingItemId === item.id ? (
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="text"
                                      value={editingItemName}
                                      onChange={(e) => setEditingItemName(e.target.value)}
                                      className="px-2 py-1 text-xs pomi-input w-28"
                                      autoFocus
                                    />
                                    <button
                                      type="button"
                                      onClick={() => void handleRenameItem(item.id)}
                                      className="p-1 text-[var(--pomi-success-text)]"
                                    >
                                      <Check className="w-3.5 h-3.5" />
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
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-semibold text-[var(--pomi-text)]">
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
                                      هدف: {formatMinutesFa(budgetBlocks * 25)}
                                    </div>
                                  </div>
                                )}
                              </td>

                              {/* Weekly Budget Stepper */}
                              <td className="py-3 px-3 text-center">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSetAllocation(item.id, budgetBlocks - 1)
                                    }
                                    className="pomi-btn-secondary w-7 h-7 inline-flex items-center justify-center"
                                    aria-label={`کاهش بودجه هفته ${item.name}`}
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  <input
                                    type="number"
                                    min={0}
                                    max={200}
                                    value={budgetBlocks}
                                    onChange={(e) =>
                                      handleSetAllocation(item.id, Number(e.target.value))
                                    }
                                    aria-label={`بودجه هفته ${item.name}`}
                                    className="w-12 text-center py-1 text-xs font-bold pomi-input tabular-nums"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSetAllocation(item.id, budgetBlocks + 1)
                                    }
                                    className="pomi-btn-secondary w-7 h-7 inline-flex items-center justify-center"
                                    aria-label={`افزایش بودجه هفته ${item.name}`}
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>
                              </td>

                              {/* 7 Day Cells: Saturday -> Friday */}
                              {weekDays.map((day) => {
                                const isFocused = day.isoJalali === focusedDayDate;
                                const cell = dayItemCounts.get(`${day.isoJalali}::${item.id}`) ?? {
                                  planned: 0,
                                  completed: 0,
                                  pending: 0,
                                };

                                return (
                                  <td
                                    key={day.isoJalali}
                                    className={`py-2.5 px-1 text-center ${
                                      isFocused ? 'bg-[var(--pomi-accent-surface)]/35' : ''
                                    }`}
                                  >
                                    <div className="inline-flex items-center gap-0.5 rounded-[10px] border border-[var(--pomi-border)] bg-[var(--pomi-surface)] px-1 py-0.5">
                                      <button
                                        type="button"
                                        disabled={cell.pending === 0}
                                        onClick={() =>
                                          handleRemovePendingBlockFromDay(day.isoJalali, item.id)
                                        }
                                        aria-label={`کم کردن از ${day.weekdayName} برای ${item.name}`}
                                        className="w-6 h-6 inline-flex items-center justify-center rounded-[7px] text-[var(--pomi-text-secondary)] hover:bg-[var(--pomi-surface-muted)] disabled:opacity-25 transition-colors"
                                      >
                                        <Minus className="w-3 h-3" />
                                      </button>
                                      <span
                                        className={`min-w-[18px] text-xs font-bold tabular-nums ${
                                          cell.planned > 0
                                            ? cell.completed === cell.planned
                                              ? 'text-[var(--pomi-success-text)]'
                                              : 'text-[var(--pomi-primary)]'
                                            : 'text-[var(--pomi-text-muted)]'
                                        }`}
                                      >
                                        {toPersianDigits(cell.planned)}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleAddBlockToDay(day.isoJalali, item.id)
                                        }
                                        aria-label={`افزودن به ${day.weekdayName} برای ${item.name}`}
                                        className="w-6 h-6 inline-flex items-center justify-center rounded-[7px] text-[var(--pomi-text-secondary)] hover:bg-[var(--pomi-accent-surface)] hover:text-[var(--pomi-primary)] transition-colors"
                                      >
                                        <Plus className="w-3 h-3" />
                                      </button>
                                    </div>
                                    {cell.completed > 0 && (
                                      <div className="text-[10px] text-[var(--pomi-success-text)] font-medium tabular-nums mt-0.5">
                                        {toPersianDigits(cell.completed)} انجام‌شد
                                      </div>
                                    )}
                                  </td>
                                );
                              })}

                              {/* Distribution Status */}
                              <td className="py-3 px-3 text-center text-xs tabular-nums whitespace-nowrap">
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
                                    <div className="text-[11px] text-[var(--pomi-text-secondary)]">
                                      {toPersianDigits(unscheduled)} مانده برای پخش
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
                                    <div className="text-[11px] text-[var(--pomi-warning-text)]">
                                      {toPersianDigits(Math.abs(unscheduled))} مازاد
                                    </div>
                                  </div>
                                )}
                              </td>

                              {/* Row Actions */}
                              <td className="py-3 px-3 text-left">
                                <div className="inline-flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleItemArchived(item.id, true)}
                                    className="p-1.5 rounded-lg text-[var(--pomi-text-muted)] hover:text-[var(--pomi-warning-text)] transition-colors"
                                    title="غیرفعال کردن آیتم"
                                  >
                                    <Archive className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteItem(item.id)}
                                    className="p-1.5 rounded-lg text-[var(--pomi-text-muted)] hover:text-[var(--pomi-error)] transition-colors"
                                    title="حذف کامل"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>

                    {/* Group Day Totals Footer */}
                    {groupItems.length > 0 && (
                      <tfoot>
                        <tr className="border-t border-[var(--pomi-border)] bg-[var(--pomi-bg)]/40 text-[11px] font-semibold text-[var(--pomi-text-secondary)] tabular-nums">
                          <td className="py-2.5 px-4">جمع {group.name}</td>
                          <td className="py-2.5 px-3 text-center">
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
                                {sumDay > 0 ? `${toPersianDigits(sumDay)}` : '—'}
                              </td>
                            );
                          })}
                          <td className="py-2.5 px-3 text-center">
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
                    className="flex-1 min-w-[200px] px-3 py-2 text-xs pomi-input bg-[var(--pomi-surface)]"
                  />
                  <button
                    type="submit"
                    disabled={!(newItemInputs[group.id] || '').trim()}
                    className="pomi-btn-secondary min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>افزودن آیتم</span>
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
              <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5 tabular-nums">
                {toPersianDigits(archivedGroups.length + archivedItemsInActiveGroups.length)} مورد · سوابق این موارد همچنان در گزارش‌ها محفوظ است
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
                        <div className="text-[11px] text-[var(--pomi-text-muted)] tabular-nums">
                          دسته‌بندی کلی · {toPersianDigits(subItemsCount)} آیتم
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleToggleGroupArchived(grp.id, false)}
                        className="pomi-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--pomi-success-text)]"
                      >
                        <ArchiveRestore className="w-3.5 h-3.5" />
                        <span>فعال‌سازی مجدد</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteGroup(grp.id)}
                        className="p-1.5 rounded-lg text-[var(--pomi-text-muted)] hover:text-[var(--pomi-error)]"
                        title="حذف کامل"
                      >
                        <Trash2 className="w-4 h-4" />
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
                        onClick={() => void handleToggleItemArchived(item.id, false)}
                        className="pomi-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--pomi-success-text)]"
                      >
                        <ArchiveRestore className="w-3.5 h-3.5" />
                        <span>فعال‌سازی مجدد</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteItem(item.id)}
                        className="p-1.5 rounded-lg text-[var(--pomi-text-muted)] hover:text-[var(--pomi-error)]"
                        title="حذف کامل"
                      >
                        <Trash2 className="w-4 h-4" />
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
  );
};
