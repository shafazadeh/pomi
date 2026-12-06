import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCheck2,
  Loader2,
  RefreshCw,
  Send,
} from 'lucide-react';
import type {
  MonthlyReportSummary,
  NotionStatus,
  WeeklyReportSummary,
  YearlyReportSummary,
} from '../types/pomodoro.ts';
import {
  formatMinutesFa,
  getTodayJalaliInfo,
  getWeekRangeLabelFa,
  JALALI_MONTH_NAMES,
  shiftJalaliIso,
  toPersianDigits,
} from '../utils/jalali.ts';
import { PomiMascot } from './PomiMascot.tsx';

type ReportMode = 'weekly' | 'monthly' | 'yearly' | 'alltime';

interface AllTimeTotals {
  totalSavedDays: number;
  totalCompletedBlocks: number;
  totalFocusMinutes: number;
  groups: Array<{
    groupName: string;
    totalPlannedBlocks: number;
    totalCompletedBlocks: number;
    totalFocusMinutes: number;
    archived?: boolean;
  }>;
  categories: Array<{
    groupName: string;
    categoryName: string;
    totalPlannedBlocks: number;
    totalCompletedBlocks: number;
    totalFocusMinutes: number;
    daysActive: number;
    archived?: boolean;
  }>;
}

interface WeeklyReportViewProps {
  selectedWeekId: string;
  currentWeekId: string;
  onSelectWeekId: (weekId: string) => void;
  refreshTrigger: number;
  onOpenDay: (date: string) => void;
  notionStatus: NotionStatus;
  onSyncWeekToNotion: (weekId: string) => Promise<void>;
  syncingNotion: boolean;
}

export const WeeklyReportView: React.FC<WeeklyReportViewProps> = ({
  selectedWeekId,
  currentWeekId,
  onSelectWeekId,
  refreshTrigger,
  onOpenDay,
  notionStatus,
  onSyncWeekToNotion,
  syncingNotion,
}) => {
  const todayInfo = useMemo(() => getTodayJalaliInfo(), []);
  const [reportMode, setReportMode] = useState<ReportMode>('weekly');
  const [selectedYear, setSelectedYear] = useState<number>(todayInfo.jy);
  const [selectedMonth, setSelectedMonth] = useState<number>(todayInfo.jm);

  const [weeklyReport, setWeeklyReport] = useState<WeeklyReportSummary | null>(null);
  const [monthlyReport, setMonthlyReport] = useState<MonthlyReportSummary | null>(null);
  const [yearlyReport, setYearlyReport] = useState<YearlyReportSummary | null>(null);
  const [totals, setTotals] = useState<AllTimeTotals | null>(null);
  const [loading, setLoading] = useState(true);
  const [groupFilter, setGroupFilter] = useState<string>('همه');

  const fetchReports = useCallback(async () => {
    setLoading(true);
    try {
      const requests: Array<Promise<void>> = [
        fetch('/api/reports/totals').then(async (res) => {
          if (res.ok) {
            setTotals((await res.json()) as AllTimeTotals);
          }
        }),
      ];

      if (reportMode === 'weekly') {
        requests.push(
          fetch(`/api/reports/weekly?weekId=${encodeURIComponent(selectedWeekId)}`).then(
            async (res) => {
              if (res.ok) {
                const data = (await res.json()) as { report: WeeklyReportSummary };
                setWeeklyReport(data.report);
              }
            }
          )
        );
      } else if (reportMode === 'monthly') {
        requests.push(
          fetch(
            `/api/reports/monthly?jy=${encodeURIComponent(selectedYear)}&jm=${encodeURIComponent(selectedMonth)}`
          ).then(async (res) => {
            if (res.ok) {
              const data = (await res.json()) as { report: MonthlyReportSummary };
              setMonthlyReport(data.report);
            }
          })
        );
      } else if (reportMode === 'yearly') {
        requests.push(
          fetch(`/api/reports/yearly?jy=${encodeURIComponent(selectedYear)}`).then(
            async (res) => {
              if (res.ok) {
                const data = (await res.json()) as { report: YearlyReportSummary };
                setYearlyReport(data.report);
              }
            }
          )
        );
      }

      await Promise.all(requests);
    } finally {
      setLoading(false);
    }
  }, [reportMode, selectedWeekId, selectedYear, selectedMonth]);

  useEffect(() => {
    void fetchReports();
  }, [fetchReports, refreshTrigger]);

  const weekRangeLabel = useMemo(
    () => getWeekRangeLabelFa(selectedWeekId),
    [selectedWeekId]
  );

  const savedDaysCount = useMemo(
    () => (weeklyReport ? weeklyReport.days.filter((d) => d.hasSavedFile).length : 0),
    [weeklyReport]
  );

  const maxWeekDayMinutes = useMemo(() => {
    if (!weeklyReport) return 25;
    return Math.max(25, ...weeklyReport.days.map((d) => d.focusMinutes));
  }, [weeklyReport]);

  const maxMonthDayMinutes = useMemo(() => {
    if (!monthlyReport) return 25;
    return Math.max(25, ...monthlyReport.days.map((d) => d.focusMinutes));
  }, [monthlyReport]);

  const maxYearMonthMinutes = useMemo(() => {
    if (!yearlyReport) return 25;
    return Math.max(25, ...yearlyReport.months.map((m) => m.focusMinutes));
  }, [yearlyReport]);

  const topYearMonth = useMemo(() => {
    if (!yearlyReport) return null;
    const sorted = [...yearlyReport.months].sort((a, b) => b.focusMinutes - a.focusMinutes);
    return sorted[0]?.focusMinutes > 0 ? sorted[0] : null;
  }, [yearlyReport]);

  const availableGroupFilters = useMemo(() => {
    if (!totals) return ['همه'];
    const names = Array.from(new Set(totals.categories.map((c) => c.groupName))).filter(Boolean);
    return ['همه', ...names];
  }, [totals]);

  const filteredAllTimeCategories = useMemo(() => {
    if (!totals) return [];
    if (groupFilter === 'همه') return totals.categories;
    return totals.categories.filter((c) => c.groupName === groupFilter);
  }, [totals, groupFilter]);

  const handleShiftMonth = (delta: number) => {
    let nextM = selectedMonth + delta;
    let nextY = selectedYear;
    if (nextM < 1) {
      nextM = 12;
      nextY -= 1;
    } else if (nextM > 12) {
      nextM = 1;
      nextY += 1;
    }
    setSelectedYear(nextY);
    setSelectedMonth(nextM);
  };

  return (
    <div className="space-y-6">
      {/* Report Mode Bar + Period Controls */}
      <section className="pomi-card space-y-4 p-3 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="بازه گزارش"
            className="grid w-full grid-cols-4 items-center gap-1 rounded-[16px] border border-[var(--pomi-border)] bg-[var(--pomi-surface-muted)] p-1 sm:flex sm:w-auto"
          >
            {(
              [
                { id: 'weekly', label: 'هفتگی' },
                { id: 'monthly', label: 'ماهانه' },
                { id: 'yearly', label: 'سالانه' },
                { id: 'alltime', label: 'کل دوره' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                role="tab"
                aria-selected={reportMode === mode.id}
                onClick={() => setReportMode(mode.id)}
                className={`min-h-11 rounded-[12px] px-1 py-1.5 text-xs font-semibold transition-colors sm:min-h-0 sm:px-4 ${
                  reportMode === mode.id
                    ? 'bg-[var(--pomi-surface)] text-[var(--pomi-text)] shadow-[var(--pomi-shadow-sm)]'
                    : 'text-[var(--pomi-text-secondary)] hover:text-[var(--pomi-text)]'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchReports()}
              className="pomi-btn-secondary min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'در حال بارگذاری...' : 'به‌روزرسانی'}</span>
            </button>
            <a
              href="/api/export/excel"
              className="pomi-btn-secondary min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[var(--pomi-success-text)]" />
              <span>خروجی اکسل</span>
            </a>
            {reportMode === 'weekly' &&
              notionStatus.connected &&
              notionStatus.selectedTargetId && (
                <button
                  type="button"
                  onClick={() => void onSyncWeekToNotion(selectedWeekId)}
                  disabled={syncingNotion}
                  className="pomi-btn-primary min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
                >
                  {syncingNotion ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>{syncingNotion ? 'در حال ارسال...' : 'ارسال هفته به Notion'}</span>
                </button>
              )}
          </div>
        </div>

        {/* Period Navigation Strip */}
        <div className="pt-4 border-t border-[var(--pomi-border)] flex flex-wrap items-center justify-between gap-4">
          {reportMode === 'weekly' && (
            <>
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
                  <h2 className="text-base font-bold text-[var(--pomi-text)]">
                    هفته {weekRangeLabel}
                  </h2>
                  <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5">
                    خلاصه پیشرفت بر اساس فایل‌های روزانه (شنبه تا جمعه)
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
              {selectedWeekId !== currentWeekId && (
                <button
                  type="button"
                  onClick={() => onSelectWeekId(currentWeekId)}
                  className="pomi-btn-secondary px-3 py-1.5 text-xs font-semibold"
                >
                  برگشت به هفته جاری
                </button>
              )}
            </>
          )}

          {reportMode === 'monthly' && (
            <>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleShiftMonth(-1)}
                  aria-label="ماه قبل"
                  className="pomi-btn-secondary w-9 h-9 inline-flex items-center justify-center"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <div>
                  <h2 className="text-base font-bold text-[var(--pomi-text)]">
                    {JALALI_MONTH_NAMES[selectedMonth - 1]} {toPersianDigits(selectedYear)}
                  </h2>
                  <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5">
                    عملکرد ماهانه در تقویم شمسی
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleShiftMonth(1)}
                  aria-label="ماه بعد"
                  className="pomi-btn-secondary w-9 h-9 inline-flex items-center justify-center"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="px-3 py-1.5 text-xs font-semibold pomi-input"
                  aria-label="انتخاب ماه شمسی"
                >
                  {JALALI_MONTH_NAMES.map((name, idx) => (
                    <option key={name} value={idx + 1}>
                      {name}
                    </option>
                  ))}
                </select>
                {(selectedYear !== todayInfo.jy || selectedMonth !== todayInfo.jm) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedYear(todayInfo.jy);
                      setSelectedMonth(todayInfo.jm);
                    }}
                    className="pomi-btn-secondary px-3 py-1.5 text-xs font-semibold"
                  >
                    ماه جاری
                  </button>
                )}
              </div>
            </>
          )}

          {reportMode === 'yearly' && (
            <>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setSelectedYear((y) => y - 1)}
                  aria-label="سال قبل"
                  className="pomi-btn-secondary w-9 h-9 inline-flex items-center justify-center"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <div>
                  <h2 className="text-base font-bold text-[var(--pomi-text)]">
                    سال {toPersianDigits(selectedYear)} شمسی
                  </h2>
                  <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5">
                    تصویر ۱۲ ماهه از فروردین تا اسفند
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedYear((y) => y + 1)}
                  aria-label="سال بعد"
                  className="pomi-btn-secondary w-9 h-9 inline-flex items-center justify-center"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
              {selectedYear !== todayInfo.jy && (
                <button
                  type="button"
                  onClick={() => setSelectedYear(todayInfo.jy)}
                  className="pomi-btn-secondary px-3 py-1.5 text-xs font-semibold"
                >
                  سال جاری
                </button>
              )}
            </>
          )}

          {reportMode === 'alltime' && (
            <div>
              <h2 className="text-base font-bold text-[var(--pomi-text)]">
                کارنامه کلی تا امروز
              </h2>
              <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5">
                جمع تمام ساعت‌ها و بلوک‌های ۲۵ دقیقه‌ای ثبت‌شده (شامل دسته‌های غیرفعال)
              </p>
            </div>
          )}
        </div>
      </section>

      {/* WEEKLY MODE */}
      {reportMode === 'weekly' && (
        <>
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="pomi-card p-4 sm:p-5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">مجموع تمرکز هفته</div>
              <div className="mt-2 text-xl font-bold text-[var(--pomi-primary)] tabular-nums">
                {weeklyReport ? formatMinutesFa(weeklyReport.totalFocusMinutes) : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--pomi-text-muted)] tabular-nums">
                {weeklyReport ? `${toPersianDigits(weeklyReport.totalFocusMinutes)} دقیقه` : ''}
              </div>
            </div>

            <div className="pomi-card p-4 sm:p-5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">پومودوروهای تکمیل‌شده</div>
              <div className="mt-2 text-xl font-bold text-[var(--pomi-text)] tabular-nums">
                {weeklyReport ? `${toPersianDigits(weeklyReport.totalCompletedBlocks)} بلوک` : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--pomi-text-muted)] tabular-nums">
                {weeklyReport
                  ? `از ${toPersianDigits(weeklyReport.totalPlannedBlocks)} بلوک`
                  : ''}
              </div>
            </div>

            <div className="pomi-card p-4 sm:p-5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">روزهای ثبت‌شده</div>
              <div className="mt-2 text-xl font-bold text-[var(--pomi-success-text)] tabular-nums">
                {toPersianDigits(savedDaysCount)} از ۷ روز
              </div>
              <div className="mt-1 text-xs text-[var(--pomi-text-muted)]">بازه شنبه تا جمعه</div>
            </div>

            <div className="pomi-card p-4 sm:p-5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">کل زمان ذخیره‌شده</div>
              <div className="mt-2 text-xl font-bold text-[var(--pomi-text)] tabular-nums">
                {totals ? formatMinutesFa(totals.totalFocusMinutes) : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--pomi-text-muted)] tabular-nums">
                {totals ? `در ${toPersianDigits(totals.totalSavedDays)} فایل روزانه` : ''}
              </div>
            </div>
          </section>

          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 pomi-card p-5">
              <div className="flex items-center justify-between pb-4 border-b border-[var(--pomi-border)]">
                <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                  روند تمرکز روزهای هفته
                </h3>
                <BarChart3 className="w-4 h-4 text-[var(--pomi-primary)]" />
              </div>

              {!weeklyReport || weeklyReport.totalCompletedBlocks === 0 ? (
                <div className="py-10 text-center flex flex-col items-center">
                  <PomiMascot mood="empty" size={56} />
                  <p className="mt-3 text-xs text-[var(--pomi-text-secondary)]">
                    هنوز فایل روزانه‌ای برای این هفته ذخیره نشده.
                  </p>
                </div>
              ) : (
                <div className="pt-5 space-y-3.5">
                  {weeklyReport.days.map((day) => {
                    const widthPct = Math.round((day.focusMinutes / maxWeekDayMinutes) * 100);
                    return (
                      <div key={day.date} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <button
                            type="button"
                            onClick={() => onOpenDay(day.date)}
                            className="font-semibold text-[var(--pomi-text)] hover:text-[var(--pomi-primary)] transition-colors"
                          >
                            {day.weekdayName} ({day.date})
                          </button>
                          <span className="text-[var(--pomi-text-secondary)] tabular-nums inline-flex items-center gap-1.5">
                            {day.hasSavedFile ? (
                              <>
                                <span>{toPersianDigits(day.completedBlocks)} بلوک</span>
                                <span aria-hidden="true">|</span>
                                <span>{formatMinutesFa(day.focusMinutes)}</span>
                              </>
                            ) : (
                              'ثبت نشده'
                            )}
                          </span>
                        </div>
                        <div className="w-full h-2.5 rounded-full bg-[var(--pomi-surface-muted)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[var(--pomi-primary)] transition-all"
                            style={{ width: `${day.focusMinutes > 0 ? Math.max(4, widthPct) : 0}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="pomi-card min-w-0 overflow-hidden lg:col-span-6">
              <div className="p-5 border-b border-[var(--pomi-border)] flex items-center justify-between">
                <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                  مقایسه بودجه هفته و عملکرد
                </h3>
                <FileCheck2 className="w-4 h-4 text-[var(--pomi-success)]" />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--pomi-border)] bg-[var(--pomi-bg)]/60 text-xs font-semibold text-[var(--pomi-text-secondary)]">
                      <th className="py-2.5 px-4">فعالیت</th>
                      <th className="py-2.5 px-4">بودجه</th>
                      <th className="py-2.5 px-4">تکمیل‌شده</th>
                      <th className="py-2.5 px-4">زمان</th>
                      <th className="py-2.5 px-4">تحقق</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--pomi-border)] text-sm">
                    {!weeklyReport || weeklyReport.categoryTotals.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="py-10 text-center text-xs text-[var(--pomi-text-secondary)]"
                        >
                          داده‌ای برای این هفته ثبت نشده است.
                        </td>
                      </tr>
                    ) : (
                      weeklyReport.categoryTotals.map((cat) => {
                        const pct =
                          cat.budgetBlocks > 0
                            ? Math.round((cat.completedBlocks / cat.budgetBlocks) * 100)
                            : null;
                        return (
                          <tr key={`${cat.groupName}::${cat.categoryName}`}>
                            <td className="py-2.5 px-4">
                              <div className="font-semibold text-[var(--pomi-text)]">
                                {cat.categoryName}
                                {cat.archived && (
                                  <span className="mr-1.5 text-[11px] font-normal text-[var(--pomi-text-muted)]">
                                    (غیرفعال)
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[var(--pomi-text-muted)]">
                                {cat.groupName}
                              </div>
                            </td>
                            <td className="py-2.5 px-4 text-xs text-[var(--pomi-text-secondary)] tabular-nums">
                              {cat.budgetBlocks > 0
                                ? `${toPersianDigits(cat.budgetBlocks)} بلوک`
                                : '—'}
                            </td>
                            <td className="py-2.5 px-4 text-xs font-bold text-[var(--pomi-text)] tabular-nums">
                              {toPersianDigits(cat.completedBlocks)} بلوک
                            </td>
                            <td className="py-2.5 px-4 text-xs text-[var(--pomi-text-secondary)] tabular-nums">
                              {formatMinutesFa(cat.focusMinutes)}
                            </td>
                            <td className="py-2.5 px-4 text-xs font-bold tabular-nums">
                              {pct !== null ? (
                                <span
                                  className={
                                    pct >= 100
                                      ? 'text-[var(--pomi-success-text)]'
                                      : 'text-[var(--pomi-primary)]'
                                  }
                                >
                                  {toPersianDigits(pct)}٪
                                </span>
                              ) : (
                                <span className="text-[var(--pomi-text-muted)]">آزاد</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {weeklyReport && weeklyReport.groupTotals.length > 0 && (
            <section className="pomi-card overflow-hidden">
              <div className="p-5 border-b border-[var(--pomi-border)]">
                <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                  جمع هفته به تفکیک دسته‌بندی کلی
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[var(--pomi-border)]">
                {weeklyReport.groupTotals.map((grp) => (
                  <div key={grp.groupName} className="p-4">
                    <div className="text-sm font-semibold text-[var(--pomi-text)]">
                      {grp.groupName}
                      {grp.archived && (
                        <span className="mr-1.5 text-[11px] font-normal text-[var(--pomi-text-muted)]">
                          (غیرفعال)
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 text-lg font-bold text-[var(--pomi-primary)] tabular-nums">
                      {formatMinutesFa(grp.focusMinutes)}
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--pomi-text-secondary)] tabular-nums">
                      {toPersianDigits(grp.completedBlocks)} بلوک تکمیل‌شده
                      {grp.budgetBlocks > 0
                        ? ` از ${toPersianDigits(grp.budgetBlocks)} بودجه`
                        : ''}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* MONTHLY MODE */}
      {reportMode === 'monthly' && (
        <>
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="pomi-card p-4 sm:p-5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">مجموع تمرکز ماه</div>
              <div className="mt-2 text-xl font-bold text-[var(--pomi-primary)] tabular-nums">
                {monthlyReport ? formatMinutesFa(monthlyReport.totalFocusMinutes) : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--pomi-text-muted)] tabular-nums">
                {monthlyReport ? `${toPersianDigits(monthlyReport.totalFocusMinutes)} دقیقه` : ''}
              </div>
            </div>

            <div className="pomi-card p-4 sm:p-5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">بلوک‌های تکمیل‌شده</div>
              <div className="mt-2 text-xl font-bold text-[var(--pomi-text)] tabular-nums">
                {monthlyReport ? `${toPersianDigits(monthlyReport.totalCompletedBlocks)} بلوک` : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--pomi-text-muted)] tabular-nums">
                {monthlyReport
                  ? `از ${toPersianDigits(monthlyReport.totalPlannedBlocks)} بلوک`
                  : ''}
              </div>
            </div>

            <div className="pomi-card p-4 sm:p-5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">روزهای فعال در ماه</div>
              <div className="mt-2 text-xl font-bold text-[var(--pomi-success-text)] tabular-nums">
                {monthlyReport
                  ? `${toPersianDigits(monthlyReport.activeDaysCount)} از ${toPersianDigits(monthlyReport.daysInMonth)}`
                  : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--pomi-text-muted)]">روزهای دارای رکورد</div>
            </div>

            <div className="pomi-card p-4 sm:p-5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">میانگین روز فعال</div>
              <div className="mt-2 text-xl font-bold text-[var(--pomi-text)] tabular-nums">
                {monthlyReport && monthlyReport.activeDaysCount > 0
                  ? formatMinutesFa(
                      Math.round(monthlyReport.totalFocusMinutes / monthlyReport.activeDaysCount)
                    )
                  : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--pomi-text-muted)]">در روزهای فعال ماه</div>
            </div>
          </section>

          <section className="pomi-card p-5">
            <div className="flex items-center justify-between pb-4 border-b border-[var(--pomi-border)]">
              <div>
                <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                  نمودار روزبه‌روز {JALALI_MONTH_NAMES[selectedMonth - 1]}
                </h3>
                <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5">
                  برای رفتن به هر روز روی ستون آن کلیک کن
                </p>
              </div>
              <CalendarDays className="w-4 h-4 text-[var(--pomi-primary)]" />
            </div>

            {!monthlyReport || monthlyReport.totalFocusMinutes === 0 ? (
              <div className="py-10 text-center flex flex-col items-center">
                <PomiMascot mood="empty" size={56} />
                <p className="mt-3 text-xs text-[var(--pomi-text-secondary)]">
                  هنوز فایل ذخیره‌شده‌ای در این ماه ثبت نشده.
                </p>
              </div>
            ) : (
              <div className="pt-6">
                <div className="h-44 flex items-end gap-1 sm:gap-1.5 border-b border-[var(--pomi-border)] pb-2">
                  {monthlyReport.days.map((d) => {
                    const heightPct =
                      d.focusMinutes > 0
                        ? Math.max(8, Math.round((d.focusMinutes / maxMonthDayMinutes) * 100))
                        : 4;
                    return (
                      <button
                        key={d.date}
                        type="button"
                        onClick={() => onOpenDay(d.date)}
                        title={`${d.weekdayName} ${toPersianDigits(d.day)} ${monthlyReport.monthName}: ${formatMinutesFa(d.focusMinutes)} (${toPersianDigits(d.completedBlocks)} بلوک)`}
                        className="flex-1 h-full flex flex-col justify-end items-center group"
                      >
                        <div
                          className={`w-full rounded-t-[6px] transition-all ${
                            d.focusMinutes > 0
                              ? 'bg-[var(--pomi-primary)] group-hover:bg-[var(--pomi-primary-hover)]'
                              : 'bg-[var(--pomi-surface-muted)] group-hover:bg-[var(--pomi-border-strong)]'
                          }`}
                          style={{ height: `${heightPct}%` }}
                        />
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-1 sm:gap-1.5 pt-2">
                  {monthlyReport.days.map((d) => (
                    <div
                      key={d.date}
                      className="flex-1 text-center text-[10px] text-[var(--pomi-text-muted)] tabular-nums"
                    >
                      {d.day === 1 || d.day % 5 === 0 || d.day === monthlyReport.daysInMonth
                        ? toPersianDigits(d.day)
                        : ''}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {monthlyReport && monthlyReport.groupTotals.length > 0 && (
            <section className="pomi-card overflow-hidden">
              <div className="p-5 border-b border-[var(--pomi-border)]">
                <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                  جمع ماهانه به تفکیک دسته‌بندی کلی
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[var(--pomi-border)]">
                {monthlyReport.groupTotals.map((grp) => (
                  <div key={grp.groupName} className="p-4">
                    <div className="text-sm font-semibold text-[var(--pomi-text)]">
                      {grp.groupName}
                      {grp.archived && (
                        <span className="mr-1.5 text-[11px] font-normal text-[var(--pomi-text-muted)]">
                          (غیرفعال)
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 text-lg font-bold text-[var(--pomi-primary)] tabular-nums">
                      {formatMinutesFa(grp.focusMinutes)}
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--pomi-text-secondary)] tabular-nums">
                      {toPersianDigits(grp.completedBlocks)} بلوک تکمیل‌شده
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="pomi-card overflow-hidden">
            <div className="p-5 border-b border-[var(--pomi-border)]">
              <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                جزئیات فعالیت‌ها در ماه {JALALI_MONTH_NAMES[selectedMonth - 1]}
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="border-b border-[var(--pomi-border)] bg-[var(--pomi-bg)]/60 text-xs font-semibold text-[var(--pomi-text-secondary)]">
                    <th className="py-3 px-4">دسته‌بندی کلی</th>
                    <th className="py-3 px-4">آیتم</th>
                    <th className="py-3 px-4">روزهای فعال</th>
                    <th className="py-3 px-4">بلوک تکمیل‌شده</th>
                    <th className="py-3 px-4">مجموع زمان</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pomi-border)] text-sm">
                  {!monthlyReport || monthlyReport.categoryTotals.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-10 text-center text-xs text-[var(--pomi-text-secondary)]"
                      >
                        داده‌ای برای این ماه ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    monthlyReport.categoryTotals.map((c) => (
                      <tr key={`${c.groupName}::${c.categoryName}`}>
                        <td className="py-3 px-4 text-xs text-[var(--pomi-text-secondary)]">
                          {c.groupName}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[var(--pomi-text)]">
                          {c.categoryName}
                          {c.archived && (
                            <span className="mr-1.5 text-[11px] font-normal text-[var(--pomi-text-muted)]">
                              (غیرفعال)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-[var(--pomi-text-secondary)] tabular-nums">
                          {toPersianDigits(c.daysActive)} روز
                        </td>
                        <td className="py-3 px-4 text-xs font-bold text-[var(--pomi-text)] tabular-nums">
                          {toPersianDigits(c.completedBlocks)} بلوک
                        </td>
                        <td className="py-3 px-4 text-xs font-bold text-[var(--pomi-primary)] tabular-nums">
                          {formatMinutesFa(c.focusMinutes)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* YEARLY MODE */}
      {reportMode === 'yearly' && (
        <>
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="pomi-card p-4 sm:p-5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">مجموع تمرکز سال</div>
              <div className="mt-2 text-xl font-bold text-[var(--pomi-primary)] tabular-nums">
                {yearlyReport ? formatMinutesFa(yearlyReport.totalFocusMinutes) : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--pomi-text-muted)] tabular-nums">
                {yearlyReport ? `${toPersianDigits(yearlyReport.totalFocusMinutes)} دقیقه` : ''}
              </div>
            </div>

            <div className="pomi-card p-4 sm:p-5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">بلوک‌های تکمیل‌شده</div>
              <div className="mt-2 text-xl font-bold text-[var(--pomi-text)] tabular-nums">
                {yearlyReport ? `${toPersianDigits(yearlyReport.totalCompletedBlocks)} بلوک` : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--pomi-text-muted)] tabular-nums">
                {yearlyReport
                  ? `از ${toPersianDigits(yearlyReport.totalPlannedBlocks)} بلوک`
                  : ''}
              </div>
            </div>

            <div className="pomi-card p-4 sm:p-5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">روزهای فعال در سال</div>
              <div className="mt-2 text-xl font-bold text-[var(--pomi-success-text)] tabular-nums">
                {yearlyReport ? `${toPersianDigits(yearlyReport.activeDaysCount)} روز` : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--pomi-text-muted)]">در ۱۲ ماه شمسی</div>
            </div>

            <div className="pomi-card p-4 sm:p-5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">پربارترین ماه سال</div>
              <div className="mt-2 text-xl font-bold text-[var(--pomi-text)]">
                {topYearMonth ? topYearMonth.monthName : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--pomi-text-muted)] tabular-nums">
                {topYearMonth ? formatMinutesFa(topYearMonth.focusMinutes) : ''}
              </div>
            </div>
          </section>

          <section className="pomi-card p-5">
            <div className="flex items-center justify-between pb-4 border-b border-[var(--pomi-border)]">
              <div>
                <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                  مقایسه ۱۲ ماه سال {toPersianDigits(selectedYear)}
                </h3>
                <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5">
                  برای مشاهده جزئیات هر ماه روی نامش کلیک کن
                </p>
              </div>
              <BarChart3 className="w-4 h-4 text-[var(--pomi-primary)]" />
            </div>

            <div className="pt-5 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3.5">
              {(yearlyReport?.months ?? []).map((m) => {
                const widthPct = Math.round((m.focusMinutes / maxYearMonthMinutes) * 100);
                return (
                  <div key={m.jm} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMonth(m.jm);
                          setReportMode('monthly');
                        }}
                        className="font-semibold text-[var(--pomi-text)] hover:text-[var(--pomi-primary)] transition-colors"
                      >
                        {m.monthName}
                      </button>
                      <span className="text-[var(--pomi-text-secondary)] tabular-nums inline-flex items-center gap-1.5">
                        {m.focusMinutes > 0 ? (
                          <>
                            <span>{toPersianDigits(m.activeDaysCount)} روز</span>
                            <span aria-hidden="true">|</span>
                            <span>{toPersianDigits(m.completedBlocks)} بلوک</span>
                            <span aria-hidden="true">|</span>
                            <span>{formatMinutesFa(m.focusMinutes)}</span>
                          </>
                        ) : (
                          '—'
                        )}
                      </span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-[var(--pomi-surface-muted)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--pomi-primary)] transition-all"
                        style={{ width: `${m.focusMinutes > 0 ? Math.max(4, widthPct) : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {yearlyReport && yearlyReport.groupTotals.length > 0 && (
            <section className="pomi-card overflow-hidden">
              <div className="p-5 border-b border-[var(--pomi-border)]">
                <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                  جمع سالانه به تفکیک دسته‌بندی کلی
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[var(--pomi-border)]">
                {yearlyReport.groupTotals.map((grp) => (
                  <div key={grp.groupName} className="p-4">
                    <div className="text-sm font-semibold text-[var(--pomi-text)]">
                      {grp.groupName}
                      {grp.archived && (
                        <span className="mr-1.5 text-[11px] font-normal text-[var(--pomi-text-muted)]">
                          (غیرفعال)
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 text-lg font-bold text-[var(--pomi-primary)] tabular-nums">
                      {formatMinutesFa(grp.focusMinutes)}
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--pomi-text-secondary)] tabular-nums">
                      {toPersianDigits(grp.completedBlocks)} بلوک تکمیل‌شده
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="pomi-card overflow-hidden">
            <div className="p-5 border-b border-[var(--pomi-border)]">
              <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                جزئیات فعالیت‌ها در سال {toPersianDigits(selectedYear)}
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="border-b border-[var(--pomi-border)] bg-[var(--pomi-bg)]/60 text-xs font-semibold text-[var(--pomi-text-secondary)]">
                    <th className="py-3 px-4">دسته‌بندی کلی</th>
                    <th className="py-3 px-4">آیتم</th>
                    <th className="py-3 px-4">روزهای فعال</th>
                    <th className="py-3 px-4">بلوک تکمیل‌شده</th>
                    <th className="py-3 px-4">مجموع زمان</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pomi-border)] text-sm">
                  {!yearlyReport || yearlyReport.categoryTotals.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-10 text-center text-xs text-[var(--pomi-text-secondary)]"
                      >
                        داده‌ای برای این سال ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    yearlyReport.categoryTotals.map((c) => (
                      <tr key={`${c.groupName}::${c.categoryName}`}>
                        <td className="py-3 px-4 text-xs text-[var(--pomi-text-secondary)]">
                          {c.groupName}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[var(--pomi-text)]">
                          {c.categoryName}
                          {c.archived && (
                            <span className="mr-1.5 text-[11px] font-normal text-[var(--pomi-text-muted)]">
                              (غیرفعال)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-[var(--pomi-text-secondary)] tabular-nums">
                          {toPersianDigits(c.daysActive)} روز
                        </td>
                        <td className="py-3 px-4 text-xs font-bold text-[var(--pomi-text)] tabular-nums">
                          {toPersianDigits(c.completedBlocks)} بلوک
                        </td>
                        <td className="py-3 px-4 text-xs font-bold text-[var(--pomi-primary)] tabular-nums">
                          {formatMinutesFa(c.focusMinutes)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* ALL-TIME MODE */}
      {reportMode === 'alltime' && (
        <>
          <section className="grid grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="pomi-card p-4 sm:p-5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">مجموع کل زمان ثبت‌شده</div>
              <div className="mt-2 text-xl font-bold text-[var(--pomi-primary)] tabular-nums">
                {totals ? formatMinutesFa(totals.totalFocusMinutes) : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--pomi-text-muted)] tabular-nums">
                {totals ? `${toPersianDigits(totals.totalFocusMinutes)} دقیقه` : ''}
              </div>
            </div>

            <div className="pomi-card p-4 sm:p-5">
              <div className="text-xs text-[var(--pomi-text-secondary)]">کل بلوک‌های تکمیل‌شده</div>
              <div className="mt-2 text-xl font-bold text-[var(--pomi-text)] tabular-nums">
                {totals ? `${toPersianDigits(totals.totalCompletedBlocks)} بلوک` : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--pomi-text-muted)]">از ابتدا تا امروز</div>
            </div>

            <div className="pomi-card p-4 sm:p-5 col-span-2 lg:col-span-1">
              <div className="text-xs text-[var(--pomi-text-secondary)]">فایل‌های روزانه</div>
              <div className="mt-2 text-xl font-bold text-[var(--pomi-success-text)] tabular-nums">
                {totals ? `${toPersianDigits(totals.totalSavedDays)} فایل` : '—'}
              </div>
              <div className="mt-1 text-xs text-[var(--pomi-text-muted)]">شامل موارد فعال و غیرفعال</div>
            </div>
          </section>

          {totals && totals.groups.length > 0 && (
            <section className="pomi-card overflow-hidden">
              <div className="p-5 border-b border-[var(--pomi-border)]">
                <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                  مجموع کل به تفکیک دسته‌بندی کلی
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[var(--pomi-border)]">
                {totals.groups.map((grp) => (
                  <div key={grp.groupName} className="p-4">
                    <div className="text-sm font-semibold text-[var(--pomi-text)]">
                      {grp.groupName}
                      {grp.archived && (
                        <span className="mr-1.5 text-[11px] font-normal text-[var(--pomi-text-muted)]">
                          (غیرفعال)
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 text-lg font-bold text-[var(--pomi-primary)] tabular-nums">
                      {formatMinutesFa(grp.totalFocusMinutes)}
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--pomi-text-secondary)] tabular-nums">
                      {toPersianDigits(grp.totalCompletedBlocks)} بلوک تکمیل‌شده
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="pomi-card overflow-hidden">
            <div className="p-5 border-b border-[var(--pomi-border)] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[var(--pomi-text)]">
                  مجموع کل بر اساس فعالیت‌ها
                </h3>
                <p className="text-xs text-[var(--pomi-text-secondary)] mt-0.5">
                  جمع کل ساعت‌ها و بلوک‌های ۲۵ دقیقه‌ای هر آیتم در تمام روزهای ثبت‌شده
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1 p-1 rounded-[14px] bg-[var(--pomi-surface-muted)] border border-[var(--pomi-border)]">
                {availableGroupFilters.map((gName) => (
                  <button
                    key={gName}
                    type="button"
                    onClick={() => setGroupFilter(gName)}
                    className={`px-3 py-1 text-xs font-semibold rounded-[10px] transition-colors whitespace-nowrap ${
                      groupFilter === gName
                        ? 'bg-[var(--pomi-surface)] text-[var(--pomi-text)] shadow-[var(--pomi-shadow-sm)]'
                        : 'text-[var(--pomi-text-secondary)] hover:text-[var(--pomi-text)]'
                    }`}
                  >
                    {gName}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="border-b border-[var(--pomi-border)] bg-[var(--pomi-bg)]/60 text-xs font-semibold text-[var(--pomi-text-secondary)]">
                    <th className="py-3 px-4">دسته‌بندی کلی</th>
                    <th className="py-3 px-4">آیتم</th>
                    <th className="py-3 px-4">روزهای فعال</th>
                    <th className="py-3 px-4">بلوک تکمیل‌شده</th>
                    <th className="py-3 px-4">مجموع (دقیقه)</th>
                    <th className="py-3 px-4">ساعت و دقیقه</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pomi-border)] text-sm">
                  {filteredAllTimeCategories.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-10 text-center text-xs text-[var(--pomi-text-secondary)]"
                      >
                        هنوز رکورد ذخیره‌شده‌ای در این دسته‌بندی وجود ندارد.
                      </td>
                    </tr>
                  ) : (
                    filteredAllTimeCategories.map((c) => (
                      <tr
                        key={`${c.groupName}::${c.categoryName}`}
                        className="hover:bg-[var(--pomi-bg)]/50 transition-colors"
                      >
                        <td className="py-3 px-4 text-xs text-[var(--pomi-text-secondary)]">
                          {c.groupName}
                        </td>
                        <td className="py-3 px-4 font-semibold text-[var(--pomi-text)]">
                          {c.categoryName}
                          {c.archived && (
                            <span className="mr-1.5 text-[11px] font-normal text-[var(--pomi-text-muted)]">
                              (غیرفعال)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-[var(--pomi-text-secondary)] tabular-nums">
                          {toPersianDigits(c.daysActive)} روز
                        </td>
                        <td className="py-3 px-4 text-xs font-bold text-[var(--pomi-text)] tabular-nums">
                          {toPersianDigits(c.totalCompletedBlocks)} بلوک
                        </td>
                        <td className="py-3 px-4 text-xs text-[var(--pomi-text-secondary)] tabular-nums">
                          {toPersianDigits(c.totalFocusMinutes)} دقیقه
                        </td>
                        <td className="py-3 px-4 text-xs font-bold text-[var(--pomi-primary)] tabular-nums">
                          {formatMinutesFa(c.totalFocusMinutes)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
