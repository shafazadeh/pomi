import React, { useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  CloudDownload,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  NotionRestorablePage,
  NotionStatus,
  NotionTarget,
  ParsedMarkdownDay,
} from '../types/pomodoro.ts';
import { formatMinutesFa, toPersianDigits } from '../utils/jalali.ts';
import { PomiMascot } from './PomiMascot.tsx';

interface FilesAndNotionViewProps {
  savedFiles: ParsedMarkdownDay[];
  selectedDate: string;
  todayDate: string;
  selectedWeekId: string;
  onOpenDay: (date: string) => void;
  onDeleteFile: (date: string) => Promise<void>;
  onImportExcel: (file: File) => Promise<void>;
  notionStatus: NotionStatus;
  notionTargets: NotionTarget[];
  loadingTargets: boolean;
  onRefreshNotionTargets: () => Promise<void>;
  onConnectNotionOAuth: () => Promise<void>;
  onConnectNotionToken: (token: string, useEnvToken?: boolean) => Promise<void>;
  onDisconnectNotion: () => Promise<void>;
  onSelectNotionTarget: (target: NotionTarget) => Promise<void>;
  onSyncDayToNotion: (date: string) => Promise<void>;
  onSyncWeekToNotion: (weekId: string) => Promise<void>;
  syncingNotion: boolean;
  notionPages: NotionRestorablePage[];
  loadingNotionPages: boolean;
  restoringNotion: boolean;
  onFetchNotionPages: () => Promise<void>;
  onRestoreFromNotion: (pageIds: string[]) => Promise<void>;
}

export const FilesAndNotionView: React.FC<FilesAndNotionViewProps> = ({
  savedFiles,
  selectedDate,
  todayDate,
  selectedWeekId,
  onOpenDay,
  onDeleteFile,
  onImportExcel,
  notionStatus,
  notionTargets,
  loadingTargets,
  onRefreshNotionTargets,
  onConnectNotionOAuth,
  onConnectNotionToken,
  onDisconnectNotion,
  onSelectNotionTarget,
  onSyncDayToNotion,
  onSyncWeekToNotion,
  syncingNotion,
  notionPages,
  loadingNotionPages,
  restoringNotion,
  onFetchNotionPages,
  onRestoreFromNotion,
}) => {
  const [viewingFile, setViewingFile] = useState<ParsedMarkdownDay | null>(null);
  const [tokenInput, setTokenInput] = useState('');
  const [connectingToken, setConnectingToken] = useState(false);
  const [connectingOAuth, setConnectingOAuth] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [selectingTargetId, setSelectingTargetId] = useState<string | null>(null);
  const [importingExcel, setImportingExcel] = useState(false);
  const [deletingDate, setDeletingDate] = useState<string | null>(null);
  const [selectedNotionPageIds, setSelectedNotionPageIds] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sortedFiles = [...savedFiles].sort((a, b) => b.date.localeCompare(a.date));

  const toggleNotionPageSelection = (pageId: string) => {
    setSelectedNotionPageIds((prev) =>
      prev.includes(pageId) ? prev.filter((id) => id !== pageId) : [...prev, pageId]
    );
  };

  const handleTokenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim() || connectingToken) return;
    setConnectingToken(true);
    try {
      await onConnectNotionToken(tokenInput.trim());
      setTokenInput('');
    } finally {
      setConnectingToken(false);
    }
  };

  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingExcel(true);
    try {
      await onImportExcel(file);
    } finally {
      setImportingExcel(false);
      e.target.value = '';
    }
  };

  const callbackUrl = `${window.location.origin}/auth/notion/callback`;

  return (
    <div className="space-y-6">
      {/* Top 2-Column: Notion Sync & Excel Backup */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Notion Integration Panel */}
        <section className="pomi-card min-w-0 space-y-5 p-3 sm:p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--pomi-border)]">
            <div>
              <h2 className="text-base font-bold text-[var(--pomi-text)]">
                همگام‌سازی و بازیابی با Notion
              </h2>
              <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5">
                گزارش‌های روزانه و خلاصه هفته رو در Notion ذخیره کن یا ازش برگردون
              </p>
            </div>
            {notionStatus.connected && (
              <button
                type="button"
                disabled={disconnecting}
                onClick={async () => {
                  setDisconnecting(true);
                  try {
                    await onDisconnectNotion();
                  } finally {
                    setDisconnecting(false);
                  }
                }}
                className="pomi-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--pomi-error)] disabled:opacity-50"
              >
                {disconnecting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LogOut className="w-3.5 h-3.5" />
                )}
                <span>{disconnecting ? 'در حال قطع...' : 'قطع اتصال'}</span>
              </button>
            )}
          </div>

          {!notionStatus.connected ? (
            <div className="space-y-5">
              {/* OAuth Option */}
              <div className="rounded-[16px] border border-[var(--pomi-border)] bg-[var(--pomi-bg)]/50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                      روش ۱: اتصال با حساب Notion (OAuth)
                    </h3>
                    <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5">
                      {notionStatus.oauthConfigured
                        ? 'تنظیمات OAuth آماده است. با یک کلیک وارد حسابت شو.'
                        : 'برای فعال‌سازی OAuth، مقادیر NOTION_CLIENT_ID و NOTION_CLIENT_SECRET رو در Secrets تنظیم کن.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      setConnectingOAuth(true);
                      try {
                        await onConnectNotionOAuth();
                      } finally {
                        setConnectingOAuth(false);
                      }
                    }}
                    disabled={!notionStatus.oauthConfigured || connectingOAuth}
                    className="pomi-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
                  >
                    {connectingOAuth ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ExternalLink className="w-3.5 h-3.5" />
                    )}
                    <span>{connectingOAuth ? 'در حال باز کردن...' : 'اتصال با Notion OAuth'}</span>
                  </button>
                </div>
                <div className="text-[11px] text-[var(--pomi-text-secondary)]">
                  آدرس Redirect URI:{' '}
                  <code dir="ltr" className="font-mono text-[var(--pomi-text)] select-all">
                    {callbackUrl}
                  </code>
                </div>
              </div>

              {/* Internal Integration Token Option */}
              <form
                onSubmit={handleTokenSubmit}
                className="rounded-[16px] border border-[var(--pomi-border)] bg-[var(--pomi-bg)]/50 p-4 space-y-3"
              >
                <div>
                  <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                    روش ۲: اتصال سریع با Internal Integration Token
                  </h3>
                  <p className="text-xs text-[var(--pomi-text-secondary)] mt-1 leading-relaxed">
                    در{' '}
                    <span dir="ltr" className="font-mono">
                      notion.so/my-integrations
                    </span>{' '}
                    یک Integration بساز، صفحه یا دیتابیس مقصد در Notion رو بهش Share کن و توکن رو وارد کن:
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-full min-w-0 sm:w-auto sm:min-w-[220px] sm:flex-1">
                    <KeyRound className="w-4 h-4 text-[var(--pomi-text-muted)] absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      dir="ltr"
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      placeholder="ntn_... یا secret_..."
                      aria-label="توکن داخلی Notion"
                      className="w-full pr-9 pl-3 py-2.5 text-xs font-mono pomi-input bg-[var(--pomi-surface)]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={connectingToken || !tokenInput.trim()}
                    className="pomi-btn-primary inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold disabled:opacity-50 whitespace-nowrap"
                  >
                    {connectingToken && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{connectingToken ? 'در حال بررسی...' : 'اتصال و تایید توکن'}</span>
                  </button>
                </div>

                {notionStatus.envTokenConfigured && (
                  <div className="pt-3 border-t border-[var(--pomi-border)] flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-[var(--pomi-text-secondary)]">
                      متغیر NOTION_INTEGRATION_TOKEN در سرور پیدا شد.
                    </span>
                    <button
                      type="button"
                      disabled={connectingToken}
                      onClick={async () => {
                        setConnectingToken(true);
                        try {
                          await onConnectNotionToken('', true);
                        } finally {
                          setConnectingToken(false);
                        }
                      }}
                      className="pomi-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--pomi-primary)] disabled:opacity-50 whitespace-nowrap"
                    >
                      {connectingToken && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{connectingToken ? 'در حال اتصال...' : 'اتصال با توکن سرور'}</span>
                    </button>
                  </div>
                )}
              </form>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm text-[var(--pomi-success-text)] font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  متصل به {notionStatus.workspaceName || 'Notion'}
                  {notionStatus.botName ? ` (${notionStatus.botName})` : ''}
                </span>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--pomi-text-secondary)]">
                    انتخاب دیتابیس یا صفحه مقصد در Notion
                  </span>
                  <button
                    type="button"
                    onClick={() => void onRefreshNotionTargets()}
                    disabled={loadingTargets}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--pomi-primary)] hover:underline disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingTargets ? 'animate-spin' : ''}`} />
                    <span>{loadingTargets ? 'در حال دریافت...' : 'به‌روزرسانی'}</span>
                  </button>
                </div>

                {notionTargets.length === 0 ? (
                  <p className="text-xs text-[var(--pomi-text-secondary)] py-3 border border-dashed border-[var(--pomi-border-strong)] rounded-[14px] px-3.5">
                    هنوز صفحه یا دیتابیسی با این Integration به اشتراک گذاشته نشده. در Notion از منوی صفحه گزینه Connections رو انتخاب کن.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-52 overflow-y-auto">
                    {notionTargets.map((target) => {
                      const isSelected = notionStatus.selectedTargetId === target.id;
                      const isSelecting = selectingTargetId === target.id;
                      return (
                        <button
                          key={target.id}
                          type="button"
                          disabled={isSelecting}
                          onClick={async () => {
                            setSelectingTargetId(target.id);
                            try {
                              await onSelectNotionTarget(target);
                            } finally {
                              setSelectingTargetId(null);
                            }
                          }}
                          className={`p-3 rounded-[14px] border text-right transition-colors disabled:opacity-60 ${
                            isSelected
                              ? 'border-[var(--pomi-primary)] bg-[var(--pomi-accent-surface)]'
                              : 'border-[var(--pomi-border)] bg-[var(--pomi-bg)]/50 hover:bg-[var(--pomi-surface-muted)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-xs font-bold text-[var(--pomi-text)] truncate">
                              {target.title}
                            </div>
                            {isSelecting && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--pomi-primary)] shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--pomi-text-secondary)] mt-0.5">
                            {target.type === 'database' ? 'دیتابیس Notion' : 'صفحه والد Notion'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {notionStatus.selectedTargetId && (
                <>
                  <div className="pt-3 border-t border-[var(--pomi-border)] flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => void onSyncDayToNotion(selectedDate)}
                      disabled={syncingNotion}
                      className="pomi-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold disabled:opacity-50"
                    >
                      {syncingNotion ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {syncingNotion ? 'در حال ارسال...' : `ارسال روز جاری (${selectedDate})`}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onSyncWeekToNotion(selectedWeekId)}
                      disabled={syncingNotion}
                      className="pomi-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-50"
                    >
                      {syncingNotion ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>{syncingNotion ? 'در حال ارسال...' : 'ارسال خلاصه هفته'}</span>
                    </button>
                  </div>

                  {/* Two-way Restore from Notion */}
                  <div className="pt-4 border-t border-[var(--pomi-border)] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold text-[var(--pomi-text)]">
                          بازیابی روزها از Notion
                        </h3>
                        <p className="text-[11px] text-[var(--pomi-text-secondary)] mt-0.5">
                          صفحات ذخیره‌شده در مقصد رو بخوان تا فایل‌های روزانه و گزارش‌ها بازسازی بشن
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onFetchNotionPages()}
                        disabled={loadingNotionPages}
                        className="pomi-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
                      >
                        {loadingNotionPages ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CloudDownload className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {loadingNotionPages ? 'در حال دریافت...' : 'دریافت صفحات'}
                        </span>
                      </button>
                    </div>

                    {notionPages.length > 0 && (
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedNotionPageIds(
                                  notionPages
                                    .filter((p) => p.detectedDate && !p.alreadySavedLocally)
                                    .map((p) => p.id)
                                )
                              }
                              className="text-[var(--pomi-primary)] hover:underline font-semibold"
                            >
                              فقط روزهای جدید
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedNotionPageIds(
                                  notionPages.filter((p) => p.detectedDate).map((p) => p.id)
                                )
                              }
                              className="text-[var(--pomi-text-secondary)] hover:underline"
                            >
                              انتخاب همه ({toPersianDigits(notionPages.filter((p) => p.detectedDate).length)})
                            </button>
                          </div>

                          <button
                            type="button"
                            disabled={restoringNotion || selectedNotionPageIds.length === 0}
                            onClick={async () => {
                              await onRestoreFromNotion(selectedNotionPageIds);
                              setSelectedNotionPageIds([]);
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[12px] bg-[var(--pomi-success)] hover:bg-[var(--pomi-success-hover)] disabled:opacity-40 text-white text-xs font-bold transition-colors"
                          >
                            {restoringNotion ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CloudDownload className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {restoringNotion
                                ? 'در حال بازیابی...'
                                : `بازیابی (${toPersianDigits(selectedNotionPageIds.length)})`}
                            </span>
                          </button>
                        </div>

                        <div className="max-h-56 overflow-y-auto divide-y divide-[var(--pomi-border)] border border-[var(--pomi-border)] rounded-[14px]">
                          {notionPages.map((page) => {
                            const checked = selectedNotionPageIds.includes(page.id);
                            return (
                              <label
                                key={page.id}
                                className="px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--pomi-bg)]/60"
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.preventDefault();
                                      toggleNotionPageSelection(page.id);
                                    }}
                                    className={`w-4 h-4 rounded-[5px] border flex items-center justify-center shrink-0 ${
                                      checked
                                        ? 'bg-[var(--pomi-primary)] border-[var(--pomi-primary)] text-white'
                                        : 'border-[var(--pomi-border-strong)]'
                                    }`}
                                    aria-label={`انتخاب ${page.title}`}
                                  >
                                    {checked && <Check className="w-3 h-3" />}
                                  </button>
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold text-[var(--pomi-text)] truncate">
                                      {page.title}
                                    </div>
                                    <div className="text-[11px] text-[var(--pomi-text-secondary)] mt-0.5">
                                      {page.detectedDate ? (
                                        <>
                                          <span dir="ltr" className="font-mono">
                                            {page.detectedDate}.md
                                          </span>
                                          {' · '}
                                          <span>
                                            {page.alreadySavedLocally
                                              ? 'موجود در سیستم (به‌روزرسانی می‌شود)'
                                              : 'جدید · آماده بازیابی'}
                                          </span>
                                        </>
                                      ) : (
                                        'صفحه بدون تاریخ شمسی'
                                      )}
                                    </div>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  disabled={restoringNotion || !page.detectedDate}
                                  onClick={(e) => {
                                    e.preventDefault();
                                    void onRestoreFromNotion([page.id]);
                                  }}
                                  className="pomi-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold disabled:opacity-40 whitespace-nowrap"
                                >
                                  {restoringNotion && <Loader2 className="w-3 h-3 animate-spin" />}
                                  <span>بازیابی</span>
                                </button>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </section>

        {/* Excel Backup & Import Card */}
        <section className="pomi-card min-w-0 space-y-4 p-3 sm:p-6 lg:col-span-5">
          <div className="flex items-center gap-2.5 pb-4 border-b border-[var(--pomi-border)]">
            <FileSpreadsheet className="w-5 h-5 text-[var(--pomi-success)]" />
            <div>
              <h2 className="text-base font-bold text-[var(--pomi-text)]">
                پشتیبان و خروجی اکسل (.xlsx)
              </h2>
              <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5">
                شامل گزارش روزانه، بودجه هفتگی، دسته‌بندی‌ها و گزارش ماهانه شمسی
              </p>
            </div>
          </div>

          <p className="text-xs text-[var(--pomi-text-secondary)] leading-relaxed">
            همه رکوردهای روزانه، برنامه‌های هفته و بودجه‌های هفتگی در فایل اکسل با تاریخ امروز (
            <span dir="ltr" className="font-mono font-semibold text-[var(--pomi-text)]">
              pomi-backup-{todayDate}.xlsx
            </span>
            ) ذخیره و قابل بازیابی مجدد هستند.
          </p>

          <div className="flex flex-col gap-2.5 pt-2">
            <a
              href={`/api/export/excel?date=${encodeURIComponent(todayDate)}`}
              download={`pomi-backup-${todayDate}.xlsx`}
              className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-[14px] bg-[var(--pomi-success)] hover:bg-[var(--pomi-success-hover)] text-white text-xs font-bold transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>دانلود فایل اکسل کامل ({todayDate})</span>
            </a>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={handleExcelFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={importingExcel}
              onClick={() => fileInputRef.current?.click()}
              className="pomi-btn-secondary inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold disabled:opacity-60"
            >
              {importingExcel ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" />
              )}
              <span>{importingExcel ? 'در حال ورود اطلاعات...' : 'ورود / بازیابی از فایل اکسل'}</span>
            </button>
          </div>
        </section>
      </div>

      {/* Saved Daily Markdown Files Table */}
      <section className="pomi-card overflow-hidden">
        <div className="p-5 border-b border-[var(--pomi-border)] flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-[var(--pomi-text)]">
              آرشیو فایل‌های Markdown روزانه
            </h3>
            <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5 tabular-nums">
              {toPersianDigits(sortedFiles.length)} فایل ذخیره شده در مسیر data/daily/
            </p>
          </div>
          <FileText className="w-4 h-4 text-[var(--pomi-primary)]" />
        </div>

        <div className="max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label="جدول فایل‌های ذخیره‌شده">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="border-b border-[var(--pomi-border)] bg-[var(--pomi-bg)]/60 text-xs font-semibold text-[var(--pomi-text-secondary)]">
                <th className="py-3 px-4">نام فایل</th>
                <th className="py-3 px-4">روز هفته</th>
                <th className="py-3 px-4">بلوک‌های تکمیل‌شده</th>
                <th className="py-3 px-4">مجموع تمرکز</th>
                <th className="py-3 px-4">وضعیت Notion</th>
                <th className="py-3 px-4 text-left">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pomi-border)] text-sm">
              {sortedFiles.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center">
                    <div className="flex flex-col items-center">
                      <PomiMascot mood="empty" size={52} />
                      <p className="mt-2 text-xs text-[var(--pomi-text-secondary)]">
                        هنوز فایل Markdown ذخیره نشده. از صفحه «تمرکز امروز» روی «ذخیره امروز» بزن.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                sortedFiles.map((file) => {
                  const isDeleting = deletingDate === file.date;
                  return (
                    <tr
                      key={file.date}
                      className="hover:bg-[var(--pomi-bg)]/50 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => onOpenDay(file.date)}
                          dir="ltr"
                          className="font-mono text-xs font-bold text-[var(--pomi-primary)] hover:underline"
                        >
                          {file.filename}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-xs text-[var(--pomi-text-secondary)]">
                        {file.weekdayName}
                      </td>
                      <td className="py-3 px-4 text-xs text-[var(--pomi-text)] tabular-nums">
                        {toPersianDigits(file.totalCompletedBlocks)} از{' '}
                        {toPersianDigits(file.totalPlannedBlocks)}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold text-[var(--pomi-text)] tabular-nums">
                        {formatMinutesFa(file.totalFocusMinutes)}
                      </td>
                      <td className="py-3 px-4 text-xs text-[var(--pomi-text-secondary)]">
                        {file.notionSyncedAt ? (
                          <span className="text-[var(--pomi-success-text)] font-medium">
                            همگام‌سازی شده
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingFile(file)}
                            className="p-1.5 rounded-lg text-[var(--pomi-text-secondary)] hover:text-[var(--pomi-text)] hover:bg-[var(--pomi-surface-muted)]"
                            title="مشاهده محتوای Markdown"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <a
                            href={`/api/files/markdown/${encodeURIComponent(file.date)}?download=1`}
                            className="p-1.5 rounded-lg text-[var(--pomi-text-secondary)] hover:text-[var(--pomi-primary)] hover:bg-[var(--pomi-surface-muted)]"
                            title="دانلود فایل .md"
                          >
                            <Download className="w-4 h-4" />
                          </a>
                          {notionStatus.connected && notionStatus.selectedTargetId && (
                            <button
                              type="button"
                              onClick={() => void onSyncDayToNotion(file.date)}
                              disabled={syncingNotion}
                              className="p-1.5 rounded-lg text-[var(--pomi-text-secondary)] hover:text-[var(--pomi-success-text)] hover:bg-[var(--pomi-success-soft)] disabled:opacity-40"
                              title="ارسال به Notion"
                            >
                              {syncingNotion ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Send className="w-4 h-4" />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={async () => {
                              setDeletingDate(file.date);
                              try {
                                await onDeleteFile(file.date);
                              } finally {
                                setDeletingDate(null);
                              }
                            }}
                            className="p-1.5 rounded-lg text-[var(--pomi-text-muted)] hover:text-[var(--pomi-error)] disabled:opacity-40"
                            title="حذف فایل"
                          >
                            {isDeleting ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Trash2 className="w-4 h-4" />
                            )}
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

        {viewingFile && (
          <div className="p-5 border-t border-[var(--pomi-border)] bg-[var(--pomi-bg)]/60 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--pomi-text)]">
                محتوای فایل <span dir="ltr">{viewingFile.filename}</span>
              </span>
              <button
                type="button"
                onClick={() => setViewingFile(null)}
                className="text-xs font-semibold text-[var(--pomi-primary)] hover:underline"
              >
                بستن پیش‌نمایش
              </button>
            </div>
            <pre
              dir="auto"
              className="p-4 rounded-[14px] bg-[#191716] text-[#F5EFEA] text-xs font-mono overflow-x-auto leading-relaxed whitespace-pre-wrap border border-[var(--pomi-border)]"
            >
              {viewingFile.rawMarkdown}
            </pre>
          </div>
        )}
      </section>
    </div>
  );
};
