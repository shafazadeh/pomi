import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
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
  DailyRecord,
  WeeklyBudget,
} from '../types/pomodoro.ts';
import {
  formatMinutesFa,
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
  onSelectWeekId: (weekId: string) => void;
  groups: CategoryGroup[];
  categories: Category[];
  onSaveTaxonomy: (groups: CategoryGroup[], categories: Category[]) => Promise<void>;
  weeklyBudgets: Record<string, WeeklyBudget>;
  dailyRecords: Record<string, DailyRecord>;
  onSaveWeeklyBudget: (
    weekId: string,
    allocations: Record<string, number>,
    note: string
  ) => Promise<void>;
}

export const WeeklyBudgetView: React.FC<WeeklyBudgetViewProps> = ({
  selectedWeekId,
  currentWeekId,
  onSelectWeekId,
  groups,
  categories,
  onSaveTaxonomy,
  weeklyBudgets,
  dailyRecords,
  onSaveWeeklyBudget,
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

  const weeklyActuals = useMemo(() => {
    const map = new Map<string, { planned: number; completed: number }>();
    for (const day of weekDays) {
      const rec = dailyRecords[day.isoJalali];
      if (!rec) continue;
      for (const blk of rec.blocks) {
        const cur = map.get(blk.categoryId) ?? { planned: 0, completed: 0 };
        cur.planned += 1;
        if (blk.status === 'completed') cur.completed += 1;
        map.set(blk.categoryId, cur);
      }
    }
    return map;
  }, [weekDays, dailyRecords]);

  const totalBudgetBlocks = activeItems.reduce(
    (sum, item) => sum + (draftAllocations[item.id] || 0),
    0
  );
  const totalCompletedBlocks = activeItems.reduce(
    (sum, item) => sum + (weeklyActuals.get(item.id)?.completed ?? 0),
    0
  );
  const totalRemainingBlocks = Math.max(0, totalBudgetBlocks - totalCompletedBlocks);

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
      {/* Week Header & Planned vs Consumed Summary */}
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
                بودجه هفتگی · {weekRangeLabel}
              </h2>
              <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5">
                برنامه شنبه تا جمعه — مشخص کن این هفته چقدر می‌خوای روی هر موضوع وقت بذاری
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
                <span>کپی هفته قبل</span>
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

        {/* Clear Planned vs Consumed vs Remaining Overview */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-[var(--pomi-border)]">
          <div className="rounded-[16px] bg-[var(--pomi-bg)] border border-[var(--pomi-border)] p-3.5">
            <div className="text-xs text-[var(--pomi-text-secondary)]">زمان برنامه‌ریزی‌شده هفته</div>
            <div className="mt-1 text-lg font-bold text-[var(--pomi-text)] tabular-nums">
              {formatMinutesFa(totalBudgetBlocks * 25)}
            </div>
            <div className="text-[11px] text-[var(--pomi-text-muted)] tabular-nums">
              {toPersianDigits(totalBudgetBlocks)} بلوک ۲۵ دقیقه‌ای
            </div>
          </div>

          <div className="rounded-[16px] bg-[var(--pomi-success-soft)]/60 border border-[var(--pomi-success)]/25 p-3.5">
            <div className="text-xs text-[var(--pomi-success-text)]">زمان انجام‌شده تا الان</div>
            <div className="mt-1 text-lg font-bold text-[var(--pomi-success-text)] tabular-nums">
              {formatMinutesFa(totalCompletedBlocks * 25)}
            </div>
            <div className="text-[11px] text-[var(--pomi-success-text)]/80 tabular-nums">
              {toPersianDigits(totalCompletedBlocks)} بلوک تکمیل‌شده
            </div>
          </div>

          <div className="rounded-[16px] bg-[var(--pomi-bg)] border border-[var(--pomi-border)] p-3.5">
            <div className="text-xs text-[var(--pomi-text-secondary)]">زمان باقی‌مانده از هدف</div>
            <div className="mt-1 text-lg font-bold text-[var(--pomi-primary)] tabular-nums">
              {formatMinutesFa(totalRemainingBlocks * 25)}
            </div>
            <div className="text-[11px] text-[var(--pomi-text-muted)] tabular-nums">
              {toPersianDigits(totalRemainingBlocks)} بلوک باقی‌مانده
            </div>
          </div>
        </div>
      </section>

      {/* Create New Main Category */}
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

      {/* Category Groups & Item Budgets */}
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
              ? 'از کادر بالا اولین دسته‌بندی خودت رو بساز تا برای آیتم‌هاش بودجه هفتگی تعیین کنی.'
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
            const groupCompletedBlocks = groupItems.reduce(
              (s, item) => s + (weeklyActuals.get(item.id)?.completed ?? 0),
              0
            );

            return (
              <section key={group.id} className="pomi-card overflow-hidden">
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
                      انجام‌شده: <strong className="text-[var(--pomi-success-text)]">{toPersianDigits(groupCompletedBlocks)}</strong> بلوک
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

                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--pomi-border)] text-xs font-semibold text-[var(--pomi-text-secondary)]">
                        <th className="py-3 px-5">فعالیت / آیتم</th>
                        <th className="py-3 px-4">بودجه هفته (بلوک ۲۵د)</th>
                        <th className="py-3 px-4">زمان هدف</th>
                        <th className="py-3 px-4">چیده‌شده</th>
                        <th className="py-3 px-4">تکمیل‌شده</th>
                        <th className="py-3 px-4">باقی‌مانده</th>
                        <th className="py-3 px-4 text-left">عملیات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--pomi-border)] text-sm">
                      {groupItems.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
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
                          const remaining = budgetBlocks - usage.planned;
                          const pct =
                            budgetBlocks > 0
                              ? Math.min(100, Math.round((usage.completed / budgetBlocks) * 100))
                              : 0;

                          return (
                            <tr
                              key={item.id}
                              className="hover:bg-[var(--pomi-bg)]/50 transition-colors"
                            >
                              <td className="py-3.5 px-5">
                                {editingItemId === item.id ? (
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      value={editingItemName}
                                      onChange={(e) => setEditingItemName(e.target.value)}
                                      className="px-2 py-1 text-xs pomi-input"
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
                                  <div className="flex items-center gap-2">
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
                                )}
                              </td>
                              <td className="py-3.5 px-4">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSetAllocation(item.id, budgetBlocks - 1)
                                    }
                                    className="pomi-btn-secondary w-8 h-8 inline-flex items-center justify-center"
                                    aria-label="کاهش بودجه"
                                  >
                                    <Minus className="w-3.5 h-3.5" />
                                  </button>
                                  <input
                                    type="number"
                                    min={0}
                                    max={200}
                                    value={budgetBlocks}
                                    onChange={(e) =>
                                      handleSetAllocation(item.id, Number(e.target.value))
                                    }
                                    aria-label={`بودجه ${item.name}`}
                                    className="w-16 text-center py-1.5 text-sm font-bold pomi-input tabular-nums"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSetAllocation(item.id, budgetBlocks + 1)
                                    }
                                    className="pomi-btn-secondary w-8 h-8 inline-flex items-center justify-center"
                                    aria-label="افزایش بودجه"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                              <td className="py-3.5 px-4 text-xs text-[var(--pomi-text-secondary)] tabular-nums">
                                {formatMinutesFa(budgetBlocks * 25)}
                              </td>
                              <td className="py-3.5 px-4 text-xs text-[var(--pomi-text)] tabular-nums">
                                {toPersianDigits(usage.planned)} بلوک
                              </td>
                              <td className="py-3.5 px-4">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-bold text-[var(--pomi-text)] tabular-nums">
                                    {toPersianDigits(usage.completed)}
                                  </span>
                                  <div className="w-16 h-1.5 rounded-full bg-[var(--pomi-surface-muted)] overflow-hidden">
                                    <div
                                      className="h-full rounded-full transition-all"
                                      style={{
                                        width: `${pct}%`,
                                        backgroundColor:
                                          pct === 100 ? 'var(--pomi-success)' : group.color,
                                      }}
                                    />
                                  </div>
                                </div>
                              </td>
                              <td className="py-3.5 px-4 text-xs tabular-nums">
                                {budgetBlocks === 0 ? (
                                  <span className="text-[var(--pomi-text-muted)]">—</span>
                                ) : remaining >= 0 ? (
                                  <span className="text-[var(--pomi-text)]">
                                    {toPersianDigits(remaining)} بلوک
                                  </span>
                                ) : (
                                  <span className="text-[var(--pomi-warning-text)] font-semibold">
                                    {toPersianDigits(Math.abs(remaining))} مازاد
                                  </span>
                                )}
                              </td>
                              <td className="py-3.5 px-4 text-left">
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
