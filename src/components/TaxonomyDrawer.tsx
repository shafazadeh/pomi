import React, { useEffect, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Check,
  Edit3,
  FolderPlus,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { Category, CategoryGroup } from '../types/pomodoro.ts';
import { toPersianDigits } from '../utils/jalali.ts';

const GROUP_PALETTE = [
  '#FF6347',
  '#65A875',
  '#D99B26',
  '#FF9B85',
  '#4F86C6',
  '#9C6ADE',
];

interface TaxonomyDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  groups: CategoryGroup[];
  categories: Category[];
  onSaveTaxonomy: (groups: CategoryGroup[], categories: Category[]) => Promise<void>;
}

export const TaxonomyDrawer: React.FC<TaxonomyDrawerProps> = ({
  isOpen,
  onClose,
  groups,
  categories,
  onSaveTaxonomy,
}) => {
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupColor, setNewGroupColor] = useState(GROUP_PALETTE[0]);
  const [newItemInputs, setNewItemInputs] = useState<Record<string, string>>({});
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState('');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingItemName, setEditingItemName] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  const [addingGroup, setAddingGroup] = useState(false);
  const [addingItemGroupId, setAddingItemGroupId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeGroups = groups.filter((g) => !g.archived);
  const archivedGroups = groups.filter((g) => g.archived);
  const activeItems = categories.filter((c) => !c.archived);
  const archivedItems = categories.filter((c) => c.archived);

  const handleAddGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newGroupName.trim();
    if (!trimmed || addingGroup) return;
    setAddingGroup(true);
    try {
      const nextGroup: CategoryGroup = {
        id: `grp-${crypto.randomUUID().slice(0, 8)}`,
        name: trimmed,
        color: newGroupColor,
      };
      await onSaveTaxonomy([...groups, nextGroup], categories);
      setNewGroupName('');
      setNewGroupColor(GROUP_PALETTE[(groups.length + 1) % GROUP_PALETTE.length]);
    } finally {
      setAddingGroup(false);
    }
  };

  const handleAddItem = async (groupId: string, e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = (newItemInputs[groupId] || '').trim();
    if (!trimmed || addingItemGroupId === groupId) return;
    setAddingItemGroupId(groupId);
    try {
      const nextItem: Category = {
        id: `cat-${crypto.randomUUID().slice(0, 8)}`,
        groupId,
        name: trimmed,
      };
      await onSaveTaxonomy(groups, [...categories, nextItem]);
      setNewItemInputs((prev) => ({ ...prev, [groupId]: '' }));
    } finally {
      setAddingItemGroupId(null);
    }
  };

  const handleRenameGroup = async (groupId: string) => {
    const trimmed = editingGroupName.trim();
    if (!trimmed) return;
    setBusyId(`rename-grp-${groupId}`);
    try {
      await onSaveTaxonomy(
        groups.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g)),
        categories
      );
      setEditingGroupId(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleRenameItem = async (itemId: string) => {
    const trimmed = editingItemName.trim();
    if (!trimmed) return;
    setBusyId(`rename-item-${itemId}`);
    try {
      await onSaveTaxonomy(
        groups,
        categories.map((c) => (c.id === itemId ? { ...c, name: trimmed } : c))
      );
      setEditingItemId(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleGroupArchived = async (groupId: string, archived: boolean) => {
    setBusyId(`arch-grp-${groupId}`);
    try {
      await onSaveTaxonomy(
        groups.map((g) => (g.id === groupId ? { ...g, archived } : g)),
        categories
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleItemArchived = async (itemId: string, archived: boolean) => {
    setBusyId(`arch-item-${itemId}`);
    try {
      await onSaveTaxonomy(
        groups,
        categories.map((c) => (c.id === itemId ? { ...c, archived } : c))
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteGroup = async (groupId: string) => {
    setBusyId(`del-grp-${groupId}`);
    try {
      await onSaveTaxonomy(
        groups.filter((g) => g.id !== groupId),
        categories.filter((c) => c.groupId !== groupId)
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    setBusyId(`del-item-${itemId}`);
    try {
      await onSaveTaxonomy(
        groups,
        categories.filter((c) => c.id !== itemId)
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[2px]"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="taxonomy-drawer-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg h-full bg-[var(--pomi-surface)] text-[var(--pomi-text)] border-r border-[var(--pomi-border)] shadow-2xl flex flex-col pomi-enter"
      >
        <div className="px-6 py-5 border-b border-[var(--pomi-border)] flex items-center justify-between gap-4">
          <div>
            <h2 id="taxonomy-drawer-title" className="text-base font-bold">
              مدیریت دسته‌بندی‌ها و فعالیت‌ها
            </h2>
            <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5">
              دسته‌های خودت رو بساز تا برای هر روز سریع انتخاب کنی
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره دسته‌بندی‌ها"
            className="w-10 h-10 inline-flex items-center justify-center rounded-[12px] border border-[var(--pomi-border)] text-[var(--pomi-text-secondary)] hover:bg-[var(--pomi-surface-muted)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Add Group Form */}
          <form onSubmit={handleAddGroup} className="space-y-3 pb-5 border-b border-[var(--pomi-border)]">
            <label
              htmlFor="drawer-new-group"
              className="block text-xs font-semibold text-[var(--pomi-text-secondary)]"
            >
              ساخت دسته‌بندی کلی جدید
            </label>
            <div className="flex items-center gap-2">
              <input
                id="drawer-new-group"
                type="text"
                required
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="مثلاً: مطالعه، پروژه، زبان..."
                className="flex-1 px-3.5 py-2.5 text-sm pomi-input"
              />
              <button
                type="submit"
                disabled={addingGroup || !newGroupName.trim()}
                className="pomi-btn-primary px-4 py-2.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
              >
                {addingGroup ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FolderPlus className="w-4 h-4" />
                )}
                <span>{addingGroup ? 'در حال ساخت...' : 'افزودن'}</span>
              </button>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[var(--pomi-text-secondary)]">رنگ دسته:</span>
              {GROUP_PALETTE.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewGroupColor(c)}
                  aria-label={`انتخاب رنگ ${c}`}
                  className={`w-5 h-5 rounded-md transition-transform ${
                    newGroupColor === c ? 'ring-2 ring-offset-2 ring-[var(--pomi-primary)] scale-110' : ''
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </form>

          {/* Active Groups */}
          {activeGroups.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--pomi-text-secondary)]">
              هنوز دسته‌بندی فعالی نداری. از کادر بالا اولین دسته‌ت رو بساز.
            </div>
          ) : (
            <div className="space-y-4">
              {activeGroups.map((group) => {
                const items = activeItems.filter((c) => c.groupId === group.id);
                return (
                  <div
                    key={group.id}
                    className="rounded-[18px] border border-[var(--pomi-border)] bg-[var(--pomi-bg)] overflow-hidden"
                  >
                    <div className="px-4 py-3 flex items-center justify-between gap-2 border-b border-[var(--pomi-border)] bg-[var(--pomi-surface)]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-3 h-3 rounded-sm shrink-0"
                          style={{ backgroundColor: group.color }}
                        />
                        {editingGroupId === group.id ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={editingGroupName}
                              onChange={(e) => setEditingGroupName(e.target.value)}
                              className="px-2 py-1 text-xs pomi-input"
                              autoFocus
                            />
                            <button
                              type="button"
                              disabled={busyId === `rename-grp-${group.id}`}
                              onClick={() => void handleRenameGroup(group.id)}
                              className="p-1.5 text-[var(--pomi-success-text)] disabled:opacity-50"
                              title="ذخیره"
                            >
                              {busyId === `rename-grp-${group.id}` ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Check className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingGroupId(null)}
                              className="p-1.5 text-[var(--pomi-text-muted)]"
                              title="انصراف"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <span className="text-sm font-bold truncate">{group.name}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGroupId(group.id);
                                setEditingGroupName(group.name);
                              }}
                              className="p-1 text-[var(--pomi-text-muted)] hover:text-[var(--pomi-text)]"
                              title="ویرایش نام"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={busyId === `arch-grp-${group.id}`}
                          onClick={() => void handleToggleGroupArchived(group.id, true)}
                          className="p-1.5 rounded-lg text-[var(--pomi-text-secondary)] hover:bg-[var(--pomi-surface-muted)] disabled:opacity-50"
                          title="غیرفعال کردن (سوابق در گزارش‌ها می‌ماند)"
                        >
                          {busyId === `arch-grp-${group.id}` ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Archive className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `del-grp-${group.id}`}
                          onClick={() => void handleDeleteGroup(group.id)}
                          className="p-1.5 rounded-lg text-[var(--pomi-text-muted)] hover:text-[var(--pomi-error)] disabled:opacity-50"
                          title="حذف کامل دسته"
                        >
                          {busyId === `del-grp-${group.id}` ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="divide-y divide-[var(--pomi-border)] px-4">
                      {items.length === 0 ? (
                        <div className="py-3 text-xs text-[var(--pomi-text-muted)]">
                          هنوز فعالیتی زیر این دسته اضافه نشده.
                        </div>
                      ) : (
                        items.map((item) => (
                          <div
                            key={item.id}
                            className="py-2.5 flex items-center justify-between gap-2"
                          >
                            {editingItemId === item.id ? (
                              <div className="flex items-center gap-1 flex-1">
                                <input
                                  type="text"
                                  value={editingItemName}
                                  onChange={(e) => setEditingItemName(e.target.value)}
                                  className="flex-1 px-2 py-1 text-xs pomi-input"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  disabled={busyId === `rename-item-${item.id}`}
                                  onClick={() => void handleRenameItem(item.id)}
                                  className="p-1 text-[var(--pomi-success-text)] disabled:opacity-50"
                                >
                                  {busyId === `rename-item-${item.id}` ? (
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
                              <>
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-xs font-medium truncate">
                                    {item.name}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingItemId(item.id);
                                      setEditingItemName(item.name);
                                    }}
                                    className="p-1 text-[var(--pomi-text-muted)] hover:text-[var(--pomi-text)]"
                                    title="ویرایش"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                  </button>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    disabled={busyId === `arch-item-${item.id}`}
                                    onClick={() => void handleToggleItemArchived(item.id, true)}
                                    className="p-1 text-[var(--pomi-text-muted)] hover:text-[var(--pomi-text)] disabled:opacity-50"
                                    title="غیرفعال کردن"
                                  >
                                    {busyId === `arch-item-${item.id}` ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Archive className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyId === `del-item-${item.id}`}
                                    onClick={() => void handleDeleteItem(item.id)}
                                    className="p-1 text-[var(--pomi-text-muted)] hover:text-[var(--pomi-error)] disabled:opacity-50"
                                    title="حذف"
                                  >
                                    {busyId === `del-item-${item.id}` ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Trash2 className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        ))
                      )}
                    </div>

                    <form
                      onSubmit={(e) => void handleAddItem(group.id, e)}
                      className="px-4 py-2.5 border-t border-[var(--pomi-border)] bg-[var(--pomi-surface)] flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={newItemInputs[group.id] || ''}
                        onChange={(e) =>
                          setNewItemInputs((prev) => ({ ...prev, [group.id]: e.target.value }))
                        }
                        placeholder={`فعالیت جدید زیر «${group.name}»...`}
                        className="flex-1 px-2.5 py-1.5 text-xs pomi-input"
                      />
                      <button
                        type="submit"
                        disabled={addingItemGroupId === group.id || !(newItemInputs[group.id] || '').trim()}
                        className="pomi-btn-secondary px-2.5 py-1.5 text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40"
                      >
                        {addingItemGroupId === group.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        <span>{addingItemGroupId === group.id ? 'در حال ثبت...' : 'افزودن'}</span>
                      </button>
                    </form>
                  </div>
                );
              })}
            </div>
          )}

          {/* Archived Toggle */}
          {(archivedGroups.length > 0 || archivedItems.length > 0) && (
            <div className="pt-2 border-t border-[var(--pomi-border)]">
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className="text-xs font-medium text-[var(--pomi-primary)] hover:underline"
              >
                {showArchived
                  ? 'بستن موارد غیرفعال'
                  : `نمایش ${toPersianDigits(archivedGroups.length + archivedItems.length)} مورد غیرفعال`}
              </button>

              {showArchived && (
                <div className="mt-3 space-y-2">
                  {archivedGroups.map((g) => (
                    <div
                      key={g.id}
                      className="px-3.5 py-2.5 rounded-[14px] border border-[var(--pomi-border)] flex items-center justify-between gap-2 text-xs"
                    >
                      <span>{g.name} (دسته‌بندی)</span>
                      <button
                        type="button"
                        disabled={busyId === `arch-grp-${g.id}`}
                        onClick={() => void handleToggleGroupArchived(g.id, false)}
                        className="inline-flex items-center gap-1 text-[var(--pomi-success-text)] font-medium disabled:opacity-50"
                      >
                        {busyId === `arch-grp-${g.id}` ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ArchiveRestore className="w-3.5 h-3.5" />
                        )}
                        <span>فعال‌سازی</span>
                      </button>
                    </div>
                  ))}
                  {archivedItems.map((item) => (
                    <div
                      key={item.id}
                      className="px-3.5 py-2.5 rounded-[14px] border border-[var(--pomi-border)] flex items-center justify-between gap-2 text-xs"
                    >
                      <span>{item.name}</span>
                      <button
                        type="button"
                        disabled={busyId === `arch-item-${item.id}`}
                        onClick={() => void handleToggleItemArchived(item.id, false)}
                        className="inline-flex items-center gap-1 text-[var(--pomi-success-text)] font-medium disabled:opacity-50"
                      >
                        {busyId === `arch-item-${item.id}` ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ArchiveRestore className="w-3.5 h-3.5" />
                        )}
                        <span>فعال‌سازی</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
