import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Moon, Save, Sun, X } from 'lucide-react';
import { FilesAndNotionView } from './components/FilesAndNotionView.tsx';
import { PomiBrandIcon } from './components/PomiMascot.tsx';
import { TodayFocusView, type TimerMode } from './components/TodayFocusView.tsx';
import { WeeklyBudgetView } from './components/WeeklyBudgetView.tsx';
import { WeeklyReportView } from './components/WeeklyReportView.tsx';
import type {
  Category,
  CategoryGroup,
  DailyBlock,
  DailyRecord,
  NotionRestorablePage,
  NotionStatus,
  NotionTarget,
  ParsedMarkdownDay,
  WeeklyBudget,
} from './types/pomodoro.ts';
import { getJalaliInfoFromIso, getTodayJalaliInfo } from './utils/jalali.ts';
import {
  type BrowserNotificationPermission,
  getNotificationPermission,
  playCompletionChime,
  requestBrowserNotificationPermission,
  sendBrowserNotification,
  unlockAudioContext,
} from './utils/sound.ts';

type NavTab = 'today' | 'budget' | 'report' | 'files';

const TIMER_DURATIONS: Record<TimerMode, number> = {
  focus: 25 * 60,
  shortBreak: 5 * 60,
  longBreak: 15 * 60,
};

export default function App() {
  const todayInfo = useMemo(() => getTodayJalaliInfo(), []);
  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [selectedDate, setSelectedDate] = useState<string>(todayInfo.isoJalali);
  const [selectedWeekId, setSelectedWeekId] = useState<string>(todayInfo.weekId);
  const [isDark, setIsDark] = useState<boolean>(false);

  // Persisted app data
  const [groups, setGroups] = useState<CategoryGroup[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [weeklyBudgets, setWeeklyBudgets] = useState<Record<string, WeeklyBudget>>({});
  const [dailyRecords, setDailyRecords] = useState<Record<string, DailyRecord>>({});
  const [savedFiles, setSavedFiles] = useState<ParsedMarkdownDay[]>([]);
  const [loadingState, setLoadingState] = useState(true);

  // UI feedback
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [savingMarkdown, setSavingMarkdown] = useState(false);
  const [reportRefreshTrigger, setReportRefreshTrigger] = useState(0);

  // Pomodoro timer state (persists across tab switches)
  const [timerMode, setTimerMode] = useState<TimerMode>('focus');
  const [secondsLeft, setSecondsLeft] = useState<number>(TIMER_DURATIONS.focus);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [activeBlockId, setActiveBlockId] = useState<string | null>(null);
  const [justCompletedSession, setJustCompletedSession] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [notificationPermission, setNotificationPermission] =
    useState<BrowserNotificationPermission>(() => getNotificationPermission());

  // Notion state
  const [notionStatus, setNotionStatus] = useState<NotionStatus>({
    connected: false,
    oauthConfigured: false,
  });
  const [notionTargets, setNotionTargets] = useState<NotionTarget[]>([]);
  const [loadingTargets, setLoadingTargets] = useState(false);
  const [syncingNotion, setSyncingNotion] = useState(false);
  const [notionPages, setNotionPages] = useState<NotionRestorablePage[]>([]);
  const [loadingNotionPages, setLoadingNotionPages] = useState(false);
  const [restoringNotion, setRestoringNotion] = useState(false);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  // Apply Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  // Initial load from backend
  const loadAppState = useCallback(async () => {
    setLoadingState(true);
    try {
      const [stateRes, notionRes] = await Promise.all([
        fetch('/api/state'),
        fetch('/api/notion/status'),
      ]);
      if (stateRes.ok) {
        const data = (await stateRes.json()) as {
          groups: CategoryGroup[];
          categories: Category[];
          weeklyBudgets: Record<string, WeeklyBudget>;
          dailyRecords: Record<string, DailyRecord>;
          savedFiles: ParsedMarkdownDay[];
        };
        setGroups(data.groups ?? []);
        setCategories(data.categories ?? []);
        setWeeklyBudgets(data.weeklyBudgets ?? {});
        setDailyRecords(data.dailyRecords ?? {});
        setSavedFiles(data.savedFiles ?? []);
      }
      if (notionRes.ok) {
        const nData = (await notionRes.json()) as NotionStatus;
        setNotionStatus(nData);
      }
    } catch {
      showToast('error', 'خطا در دریافت اطلاعات از سرور.');
    } finally {
      setLoadingState(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadAppState();
  }, [loadAppState]);

  const refreshNotionStatusAndTargets = useCallback(async () => {
    const res = await fetch('/api/notion/status');
    if (res.ok) {
      const st = (await res.json()) as NotionStatus;
      setNotionStatus(st);
      if (st.connected) {
        setLoadingTargets(true);
        try {
          const tRes = await fetch('/api/notion/targets');
          if (tRes.ok) {
            const tJson = (await tRes.json()) as { targets: NotionTarget[] };
            setNotionTargets(tJson.targets);
          }
        } finally {
          setLoadingTargets(false);
        }
      } else {
        setNotionTargets([]);
      }
    }
  }, []);

  // Listen for Notion OAuth popup completion
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const origin = event.origin;
      if (!origin.endsWith('.run.app') && !origin.includes('localhost')) {
        return;
      }
      if (event.data?.type === 'NOTION_OAUTH_SUCCESS') {
        showToast('success', 'حساب Notion با موفقیت متصل شد.');
        void refreshNotionStatusAndTargets();
      } else if (event.data?.type === 'NOTION_OAUTH_ERROR') {
        showToast('error', 'اتصال به Notion انجام نشد.');
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [refreshNotionStatusAndTargets, showToast]);

  useEffect(() => {
    if (notionStatus.connected && notionTargets.length === 0) {
      void refreshNotionStatusAndTargets();
    }
  }, [notionStatus.connected, notionTargets.length, refreshNotionStatusAndTargets]);

  const currentRecord: DailyRecord = useMemo(() => {
    const existing = dailyRecords[selectedDate];
    if (existing) return existing;
    const info = getJalaliInfoFromIso(selectedDate);
    return {
      date: selectedDate,
      weekId: info.weekId,
      gDate: info.gDate,
      weekdayName: info.weekdayName,
      blocks: [],
      dailyNote: '',
    };
  }, [dailyRecords, selectedDate]);

  // Persist daily draft edits per date with lightweight debounce
  const draftSaveTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const handleUpdateDailyRecord = useCallback((updated: DailyRecord) => {
    setDailyRecords((prev) => ({ ...prev, [updated.date]: updated }));
    const prevTimer = draftSaveTimersRef.current[updated.date];
    if (prevTimer) clearTimeout(prevTimer);
    draftSaveTimersRef.current[updated.date] = setTimeout(() => {
      void fetch(`/api/days/${encodeURIComponent(updated.date)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
    }, 350);
  }, []);

  // Keep activeBlockId bound to a valid pending block for the selected day
  const pendingBlocks = useMemo(
    () => currentRecord.blocks.filter((b) => b.status === 'pending'),
    [currentRecord.blocks]
  );

  useEffect(() => {
    const isValidPending = activeBlockId
      ? pendingBlocks.some((b) => b.id === activeBlockId)
      : false;
    if (!isValidPending) {
      const nextId = pendingBlocks[0]?.id ?? null;
      if (activeBlockId !== nextId) {
        setActiveBlockId(nextId);
      }
      if (!nextId && isRunning && timerMode === 'focus') {
        setIsRunning(false);
        setSecondsLeft(TIMER_DURATIONS.focus);
      }
    }
  }, [activeBlockId, pendingBlocks, isRunning, timerMode]);

  const activeBlockLabel = useMemo(() => {
    const blk = currentRecord.blocks.find((b) => b.id === activeBlockId);
    if (!blk) return 'بلوک تمرکز ۲۵ دقیقه‌ای';
    const cat = categories.find((c) => c.id === blk.categoryId);
    const grp = cat ? groups.find((g) => g.id === cat.groupId) : undefined;
    const base = grp && cat ? `${grp.name} / ${cat.name}` : cat?.name ?? 'بلوک تمرکز';
    return blk.title ? `${base} — ${blk.title}` : base;
  }, [currentRecord.blocks, activeBlockId, categories, groups]);

  const markActiveBlockCompleted = useCallback(() => {
    if (!activeBlockId) return;
    const nowTime = new Date().toLocaleTimeString('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const rec = dailyRecords[selectedDate];
    if (!rec) return;
    const nextBlocks = rec.blocks.map((b) =>
      b.id === activeBlockId ? { ...b, status: 'completed' as const, completedAt: nowTime } : b
    );
    const updated: DailyRecord = { ...rec, blocks: nextBlocks };
    handleUpdateDailyRecord(updated);
    const nextPending = nextBlocks.find((b) => b.status === 'pending');
    setActiveBlockId(nextPending ? nextPending.id : null);
  }, [activeBlockId, dailyRecords, selectedDate, handleUpdateDailyRecord]);

  // Timer tick interval
  useEffect(() => {
    if (!isRunning) return;
    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setIsRunning(false);
          if (soundEnabled) {
            playCompletionChime();
          }
          if (timerMode === 'focus') {
            markActiveBlockCompleted();
            setJustCompletedSession(true);
            showToast('success', `آفرین! یک جلسه تمرکز دیگر کامل شد (${activeBlockLabel}).`);
            sendBrowserNotification(
              'Pomi — جلسه تکمیل شد!',
              `آفرین! «${activeBlockLabel}» با موفقیت تمام شد. وقت یه استراحت کوتاهه.`
            );
          } else {
            showToast('success', 'استراحت تمام شد. هر وقت آماده‌ای ادامه بده!');
            sendBrowserNotification(
              'Pomi — پایان زمان استراحت',
              'استراحت تموم شد؛ با آرامش برگرد سراغ جلسه بعدی.'
            );
          }
          return TIMER_DURATIONS[timerMode];
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [isRunning, timerMode, soundEnabled, activeBlockLabel, markActiveBlockCompleted, showToast]);

  // Keep document title updated when timer runs
  useEffect(() => {
    if (isRunning) {
      const m = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
      const s = String(secondsLeft % 60).padStart(2, '0');
      document.title = `${m}:${s} — Pomi`;
    } else {
      document.title = 'Pomi — همراه آرامش و تمرکز روزانه';
    }
  }, [isRunning, secondsLeft]);

  const handleSelectTimerMode = (mode: TimerMode) => {
    setIsRunning(false);
    setJustCompletedSession(false);
    setTimerMode(mode);
    setSecondsLeft(TIMER_DURATIONS[mode]);
  };

  const handleRequestNotifications = async () => {
    const perm = await requestBrowserNotificationPermission();
    setNotificationPermission(perm);
    if (perm === 'granted') {
      showToast('success', 'اعلان مرورگر برای پایان تایمر فعال شد.');
    } else if (perm === 'denied') {
      showToast('error', 'دسترسی اعلان مرورگر مسدود است؛ می‌توانید از تنظیمات مرورگر آزادش کنید.');
    }
  };

  const prepareAudioAndNotifications = () => {
    if (soundEnabled) {
      unlockAudioContext();
    }
    if (notificationPermission === 'default') {
      void requestBrowserNotificationPermission().then(setNotificationPermission);
    }
  };

  const handleToggleTimer = () => {
    if (!isRunning) {
      if (timerMode === 'focus') {
        const target = pendingBlocks.find((b) => b.id === activeBlockId) ?? pendingBlocks[0];
        if (!target) {
          showToast(
            'error',
            'برای شروع تایمر، یک فعالیت اضافه کن یا از «تمرکز سریع» استفاده کن.'
          );
          return;
        }
        if (target.id !== activeBlockId) {
          setActiveBlockId(target.id);
        }
      }
      setJustCompletedSession(false);
      prepareAudioAndNotifications();
    }
    setIsRunning((r) => !r);
  };

  const handleStartBlockNow = (blockId: string) => {
    setActiveBlockId(blockId);
    setTimerMode('focus');
    setSecondsLeft(TIMER_DURATIONS.focus);
    setJustCompletedSession(false);
    prepareAudioAndNotifications();
    setIsRunning(true);
  };

  const handleQuickFocus = async (customTitle?: string) => {
    let nextGroups = groups;
    let nextCategories = categories;
    let taxonomyChanged = false;

    // Locate or create an active 'عمومی' group and 'تمرکز سریع' item so all .md & reports work seamlessly
    let quickItem = nextCategories.find(
      (c) => !c.archived && c.name.trim() === 'تمرکز سریع'
    );

    if (!quickItem) {
      let generalGroup = nextGroups.find(
        (g) => !g.archived && (g.name.trim() === 'عمومی' || g.name.trim() === 'تمرکز آزاد')
      );
      if (!generalGroup) {
        generalGroup = {
          id: `grp-${crypto.randomUUID().slice(0, 8)}`,
          name: 'عمومی',
          color: '#FF6347',
        };
        nextGroups = [...nextGroups, generalGroup];
        taxonomyChanged = true;
      }
      quickItem = {
        id: `cat-${crypto.randomUUID().slice(0, 8)}`,
        groupId: generalGroup.id,
        name: 'تمرکز سریع',
      };
      nextCategories = [...nextCategories, quickItem];
      taxonomyChanged = true;
    }

    if (taxonomyChanged) {
      const res = await fetch('/api/taxonomy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groups: nextGroups, categories: nextCategories }),
      });
      if (res.ok) {
        const saved = (await res.json()) as {
          groups: CategoryGroup[];
          categories: Category[];
        };
        setGroups(saved.groups);
        setCategories(saved.categories);
      } else {
        setGroups(nextGroups);
        setCategories(nextCategories);
      }
    }

    const newBlock: DailyBlock = {
      id: `blk-${crypto.randomUUID().slice(0, 8)}`,
      categoryId: quickItem.id,
      title: customTitle?.trim() || undefined,
      durationMinutes: 25,
      status: 'pending',
    };

    const updatedRecord: DailyRecord = {
      ...currentRecord,
      blocks: [...currentRecord.blocks, newBlock],
    };

    handleUpdateDailyRecord(updatedRecord);
    setActiveBlockId(newBlock.id);
    setTimerMode('focus');
    setSecondsLeft(TIMER_DURATIONS.focus);
    setJustCompletedSession(false);
    prepareAudioAndNotifications();
    setIsRunning(true);
  };

  const handleSaveMarkdown = async (record: DailyRecord) => {
    setSavingMarkdown(true);
    try {
      const res = await fetch(`/api/days/${encodeURIComponent(record.date)}/save-markdown`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(record),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        showToast('error', err.error || 'خطا در ذخیره فایل Markdown.');
        return;
      }
      const data = (await res.json()) as {
        record: DailyRecord;
        filename: string;
        savedFiles: ParsedMarkdownDay[];
      };
      setDailyRecords((prev) => ({ ...prev, [data.record.date]: data.record }));
      setSavedFiles(data.savedFiles);
      setReportRefreshTrigger((v) => v + 1);
      showToast('success', `گزارش روز با نام ${data.filename} ذخیره شد.`);
    } catch {
      showToast('error', 'خطا در ارتباط با سرور برای ذخیره فایل.');
    } finally {
      setSavingMarkdown(false);
    }
  };

  const handleSaveTaxonomy = async (
    nextGroups: CategoryGroup[],
    nextCategories: Category[]
  ) => {
    const res = await fetch('/api/taxonomy', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groups: nextGroups, categories: nextCategories }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        groups: CategoryGroup[];
        categories: Category[];
      };
      setGroups(data.groups);
      setCategories(data.categories);
      showToast('success', 'دسته‌بندی‌ها به‌روزرسانی شدند.');
    } else {
      showToast('error', 'خطا در ذخیره دسته‌بندی‌ها.');
    }
  };

  const handleSaveWeeklyBudget = async (
    weekId: string,
    allocations: Record<string, number>,
    note: string
  ) => {
    const res = await fetch(`/api/budgets/${encodeURIComponent(weekId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ allocations, note }),
    });
    if (res.ok) {
      const data = (await res.json()) as { budget: WeeklyBudget };
      setWeeklyBudgets((prev) => ({ ...prev, [weekId]: data.budget }));
      setReportRefreshTrigger((v) => v + 1);
      showToast('success', 'بودجه هفتگی ذخیره شد.');
    } else {
      showToast('error', 'خطا در ذخیره بودجه هفتگی.');
    }
  };

  const handleDeleteSavedFile = async (date: string) => {
    const res = await fetch(`/api/files/markdown/${encodeURIComponent(date)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const data = (await res.json()) as { savedFiles: ParsedMarkdownDay[] };
      setSavedFiles(data.savedFiles);
      setDailyRecords((prev) => {
        const rec = prev[date];
        if (!rec) return prev;
        return {
          ...prev,
          [date]: { ...rec, savedAt: undefined, markdownFilename: undefined },
        };
      });
      setReportRefreshTrigger((v) => v + 1);
      showToast('success', `فایل ${date}.md حذف شد.`);
    }
  };

  const handleImportExcel = async (file: File) => {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64 = btoa(binary);

    const res = await fetch('/api/import/excel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64 }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        importedDays: number;
        importedBudgets?: number;
        groups: CategoryGroup[];
        categories: Category[];
        weeklyBudgets?: Record<string, WeeklyBudget>;
        dailyRecords: Record<string, DailyRecord>;
        savedFiles: ParsedMarkdownDay[];
      };
      const nextBudgets = data.weeklyBudgets ?? {};
      setGroups(data.groups ?? []);
      setCategories(data.categories ?? []);
      setWeeklyBudgets(nextBudgets);
      setDailyRecords(data.dailyRecords ?? {});
      setSavedFiles(data.savedFiles ?? []);
      setReportRefreshTrigger((v) => v + 1);

      const importedWeekIds = Object.keys(nextBudgets).sort();
      if (!nextBudgets[selectedWeekId] && importedWeekIds.length > 0) {
        setSelectedWeekId(importedWeekIds[importedWeekIds.length - 1]);
      }

      const budgetsCount = data.importedBudgets ?? 0;
      const summaryParts: string[] = [];
      if ((data.importedDays ?? 0) > 0) {
        summaryParts.push(`${data.importedDays} روز`);
      }
      if (budgetsCount > 0) {
        summaryParts.push(`بودجه ${budgetsCount} هفته`);
      }
      showToast(
        'success',
        `${summaryParts.join(' و ') || 'اطلاعات'} از فایل اکسل با موفقیت همگام‌سازی و ذخیره شد.`
      );
    } else {
      const err = (await res.json()) as { error?: string };
      showToast('error', err.error || 'خطا در ورود فایل اکسل.');
    }
  };

  const handleConnectNotionOAuth = async () => {
    const res = await fetch('/api/notion/auth/url');
    if (!res.ok) {
      const err = (await res.json()) as { error?: string };
      showToast('error', err.error || 'تنظیمات Notion OAuth آماده نیست.');
      return;
    }
    const { url } = (await res.json()) as { url: string };
    const popup = window.open(url, 'notion_oauth_popup', 'width=640,height=720');
    if (!popup) {
      showToast('error', 'پنجره بازشو توسط مرورگر مسدود شد. لطفاً اجازه باز شدن پنجره را بدهید.');
    }
  };

  const handleConnectNotionToken = async (token: string, useEnvToken = false) => {
    const res = await fetch('/api/notion/connect-token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify(useEnvToken ? { useEnvToken: true } : { token }),
    });
    if (!res.ok) {
      const err = (await res.json()) as { error?: string };
      showToast('error', err.error || 'توکن Notion تایید نشد.');
      return;
    }
    showToast('success', 'اتصال به Notion برقرار شد.');
    await refreshNotionStatusAndTargets();
  };

  const handleDisconnectNotion = async () => {
    await fetch('/api/notion/disconnect', {
      method: 'POST',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    });
    setNotionStatus((prev) => ({
      connected: false,
      oauthConfigured: prev.oauthConfigured,
    }));
    setNotionTargets([]);
    setNotionPages([]);
    showToast('success', 'اتصال Notion قطع شد.');
  };

  const handleSelectNotionTarget = async (target: NotionTarget) => {
    const res = await fetch('/api/notion/target', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify(target),
    });
    if (res.ok) {
      setNotionStatus((prev) => ({
        ...prev,
        selectedTargetId: target.id,
        selectedTargetTitle: target.title,
        selectedTargetType: target.type,
      }));
      setNotionPages([]);
      showToast('success', `مقصد «${target.title}» انتخاب شد.`);
    }
  };

  const handleFetchNotionPages = async () => {
    setLoadingNotionPages(true);
    try {
      const res = await fetch('/api/notion/pages');
      const data = (await res.json()) as {
        pages?: NotionRestorablePage[];
        error?: string;
      };
      if (!res.ok) {
        showToast('error', data.error || 'خطا در خواندن صفحات Notion.');
        return;
      }
      setNotionPages(data.pages ?? []);
      if ((data.pages ?? []).length === 0) {
        showToast('error', 'صفحه‌ای در این مقصد Notion پیدا نشد.');
      }
    } catch {
      showToast('error', 'خطا در ارتباط با Notion.');
    } finally {
      setLoadingNotionPages(false);
    }
  };

  const handleRestoreFromNotion = async (pageIds: string[]) => {
    if (pageIds.length === 0) return;
    setRestoringNotion(true);
    try {
      const res = await fetch('/api/notion/restore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ pageIds }),
      });
      const data = (await res.json()) as {
        restoredCount?: number;
        restoredDates?: string[];
        groups?: CategoryGroup[];
        categories?: Category[];
        dailyRecords?: Record<string, DailyRecord>;
        savedFiles?: ParsedMarkdownDay[];
        error?: string;
      };
      if (!res.ok) {
        showToast('error', data.error || 'خطا در بازیابی اطلاعات از Notion.');
        return;
      }
      if (data.groups) setGroups(data.groups);
      if (data.categories) setCategories(data.categories);
      if (data.dailyRecords) setDailyRecords(data.dailyRecords);
      if (data.savedFiles) setSavedFiles(data.savedFiles);
      setReportRefreshTrigger((v) => v + 1);
      if (data.restoredDates && data.restoredDates.length > 0) {
        const restoredSet = new Set(data.restoredDates);
        setNotionPages((prev) =>
          prev.map((p) =>
            p.detectedDate && restoredSet.has(p.detectedDate)
              ? { ...p, alreadySavedLocally: true }
              : p
          )
        );
      }
      showToast(
        'success',
        `${data.restoredCount ?? 0} روز با موفقیت از Notion بازیابی و ذخیره شد.`
      );
    } catch {
      showToast('error', 'خطا در ارتباط با سرور برای بازیابی از Notion.');
    } finally {
      setRestoringNotion(false);
    }
  };

  const handleSyncDayToNotion = async (date: string) => {
    setSyncingNotion(true);
    try {
      const rec = dailyRecords[date];
      if (rec && !rec.savedAt) {
        await handleSaveMarkdown(rec);
      }
      const res = await fetch('/api/notion/sync-day', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ date }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        record?: DailyRecord;
        savedFiles?: ParsedMarkdownDay[];
      };
      if (!res.ok) {
        showToast('error', data.error || 'خطا در همگام‌سازی با Notion.');
        return;
      }
      if (data.record) {
        setDailyRecords((prev) => ({ ...prev, [date]: data.record! }));
      }
      if (data.savedFiles) {
        setSavedFiles(data.savedFiles);
      }
      setReportRefreshTrigger((v) => v + 1);
      showToast('success', `گزارش روز ${date} در Notion ثبت شد.`);
    } finally {
      setSyncingNotion(false);
    }
  };

  const handleSyncWeekToNotion = async (weekId: string) => {
    setSyncingNotion(true);
    try {
      const res = await fetch('/api/notion/sync-week', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ weekId }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        showToast('error', data.error || 'خطا در ارسال گزارش هفتگی به Notion.');
        return;
      }
      showToast('success', 'گزارش هفتگی با موفقیت در Notion ثبت شد.');
    } finally {
      setSyncingNotion(false);
    }
  };

  const handleSelectDate = (date: string) => {
    setSelectedDate(date);
    setSelectedWeekId(getJalaliInfoFromIso(date).weekId);
    setActiveBlockId(null);
    setJustCompletedSession(false);
  };

  return (
    <div className="min-h-screen bg-[var(--pomi-bg)] text-[var(--pomi-text)]">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="border-b border-[var(--pomi-border)] bg-[var(--pomi-surface)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6 sm:gap-8">
          {/* Zone 1: Brand Title + Pomi Tomato Icon */}
          <button
            type="button"
            onClick={() => setActiveTab('today')}
            className="inline-flex items-center gap-2.5 text-xl font-extrabold tracking-tight text-[var(--pomi-text)] whitespace-nowrap shrink-0 rounded-[12px] py-1"
          >
            <PomiBrandIcon className="w-9 h-9" />
            <span dir="ltr">Pomi</span>
          </button>

          {/* Zone 2: 4 Clean Single-Line Nav Links */}
          <nav className="flex items-center gap-5 sm:gap-7 overflow-x-auto" aria-label="ناوبری اصلی">
            {(
              [
                { id: 'today', label: 'تمرکز امروز' },
                { id: 'budget', label: 'بودجه هفتگی' },
                { id: 'report', label: 'گزارش‌ها' },
                { id: 'files', label: 'فایل‌ها و نوشن' },
              ] as const
            ).map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-[var(--pomi-primary)] text-[var(--pomi-primary)] font-semibold'
                      : 'border-transparent text-[var(--pomi-text-secondary)] hover:text-[var(--pomi-text)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Subtle Save Action (so Hero Timer CTA keeps visual dominance) */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => void handleSaveMarkdown(currentRecord)}
              disabled={savingMarkdown}
              className="pomi-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:opacity-60 whitespace-nowrap shrink-0"
              title={`ذخیره در فایل ${selectedDate}.md`}
            >
              {savingMarkdown ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--pomi-primary)]" />
              ) : currentRecord.savedAt ? (
                <Check className="w-3.5 h-3.5 text-[var(--pomi-success-text)]" />
              ) : (
                <Save className="w-3.5 h-3.5 text-[var(--pomi-primary)]" />
              )}
              <span>{savingMarkdown ? 'در حال ذخیره...' : 'ذخیره امروز'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Utility Strip */}
      <div className="border-b border-[var(--pomi-border)] bg-[var(--pomi-bg)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--pomi-text-secondary)]">
          <div className="flex flex-wrap items-center gap-2">
            <span>تقویم شمسی</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-[var(--pomi-text)]">
              امروز: {todayInfo.formattedFa}
            </span>
            <span aria-hidden="true">·</span>
            <span dir="ltr" className="font-mono">
              {selectedDate}.md
            </span>
          </div>

          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            className="pomi-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium whitespace-nowrap"
          >
            {isDark ? (
              <Sun className="w-3.5 h-3.5 text-[var(--pomi-warning)]" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-[var(--pomi-text-secondary)]" />
            )}
            <span>{isDark ? 'حالت روشن' : 'حالت تاریک'}</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {toast && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
          <div
            role="status"
            aria-live="polite"
            className={`rounded-[16px] border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 pomi-enter ${
              toast.type === 'success'
                ? 'border-[var(--pomi-success)]/35 bg-[var(--pomi-success-soft)] text-[var(--pomi-success-text)]'
                : 'border-[var(--pomi-error)]/35 bg-[var(--pomi-error-soft)] text-[var(--pomi-error-text)]'
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="بستن پیام"
              className="p-1 rounded-lg opacity-75 hover:opacity-100 transition-opacity"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-7">
        {loadingState ? (
          <div className="pomi-card p-12 text-center text-sm text-[var(--pomi-text-secondary)]">
            در حال آماده‌سازی فضای تمرکز شما...
          </div>
        ) : (
          <>
            {activeTab === 'today' && (
              <TodayFocusView
                selectedDate={selectedDate}
                todayDate={todayInfo.isoJalali}
                onSelectDate={handleSelectDate}
                groups={groups}
                categories={categories}
                onSaveTaxonomy={handleSaveTaxonomy}
                onOpenBudgetTab={() => setActiveTab('budget')}
                weeklyBudgets={weeklyBudgets}
                dailyRecords={dailyRecords}
                currentRecord={currentRecord}
                onUpdateRecord={handleUpdateDailyRecord}
                onSaveMarkdown={handleSaveMarkdown}
                savingMarkdown={savingMarkdown}
                notionStatus={notionStatus}
                onSyncDayToNotion={handleSyncDayToNotion}
                syncingNotion={syncingNotion}
                timerMode={timerMode}
                secondsLeft={secondsLeft}
                totalSeconds={TIMER_DURATIONS[timerMode]}
                isRunning={isRunning}
                justCompletedSession={justCompletedSession}
                activeBlockId={activeBlockId}
                onSelectTimerMode={handleSelectTimerMode}
                onToggleTimer={handleToggleTimer}
                onStartBlock={handleStartBlockNow}
                onQuickFocus={handleQuickFocus}
                onResetTimer={() => {
                  setIsRunning(false);
                  setJustCompletedSession(false);
                  setSecondsLeft(TIMER_DURATIONS[timerMode]);
                }}
                onSelectActiveBlock={(id) => {
                  setActiveBlockId(id);
                  setJustCompletedSession(false);
                  if (timerMode !== 'focus') {
                    setTimerMode('focus');
                    setSecondsLeft(TIMER_DURATIONS.focus);
                  }
                }}
                onCompleteActiveBlockNow={() => {
                  setIsRunning(false);
                  setSecondsLeft(TIMER_DURATIONS.focus);
                  markActiveBlockCompleted();
                  setJustCompletedSession(true);
                  if (soundEnabled) {
                    playCompletionChime();
                  }
                  showToast('success', 'آفرین! یک جلسه تمرکز دیگر کامل شد.');
                  sendBrowserNotification(
                    'Pomi — جلسه تکمیل شد!',
                    `«${activeBlockLabel}» تکمیل و ثبت شد.`
                  );
                }}
                soundEnabled={soundEnabled}
                onToggleSound={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  if (next) unlockAudioContext();
                }}
                onTestSound={() => {
                  unlockAudioContext();
                  playCompletionChime();
                }}
                notificationPermission={notificationPermission}
                onRequestNotificationPermission={handleRequestNotifications}
              />
            )}

            {activeTab === 'budget' && (
              <WeeklyBudgetView
                selectedWeekId={selectedWeekId}
                currentWeekId={todayInfo.weekId}
                todayDate={todayInfo.isoJalali}
                onSelectWeekId={setSelectedWeekId}
                groups={groups}
                categories={categories}
                onSaveTaxonomy={handleSaveTaxonomy}
                weeklyBudgets={weeklyBudgets}
                dailyRecords={dailyRecords}
                onUpdateDailyRecord={handleUpdateDailyRecord}
                onSaveWeeklyBudget={handleSaveWeeklyBudget}
              />
            )}

            {activeTab === 'report' && (
              <WeeklyReportView
                selectedWeekId={selectedWeekId}
                currentWeekId={todayInfo.weekId}
                onSelectWeekId={setSelectedWeekId}
                refreshTrigger={reportRefreshTrigger}
                onOpenDay={(date) => {
                  handleSelectDate(date);
                  setActiveTab('today');
                }}
                notionStatus={notionStatus}
                onSyncWeekToNotion={handleSyncWeekToNotion}
                syncingNotion={syncingNotion}
              />
            )}

            {activeTab === 'files' && (
              <FilesAndNotionView
                savedFiles={savedFiles}
                selectedDate={selectedDate}
                todayDate={todayInfo.isoJalali}
                selectedWeekId={selectedWeekId}
                onOpenDay={(date) => {
                  handleSelectDate(date);
                  setActiveTab('today');
                }}
                onDeleteFile={handleDeleteSavedFile}
                onImportExcel={handleImportExcel}
                notionStatus={notionStatus}
                notionTargets={notionTargets}
                loadingTargets={loadingTargets}
                onRefreshNotionTargets={refreshNotionStatusAndTargets}
                onConnectNotionOAuth={handleConnectNotionOAuth}
                onConnectNotionToken={handleConnectNotionToken}
                onDisconnectNotion={handleDisconnectNotion}
                onSelectNotionTarget={handleSelectNotionTarget}
                onSyncDayToNotion={handleSyncDayToNotion}
                onSyncWeekToNotion={handleSyncWeekToNotion}
                syncingNotion={syncingNotion}
                notionPages={notionPages}
                loadingNotionPages={loadingNotionPages}
                restoringNotion={restoringNotion}
                onFetchNotionPages={handleFetchNotionPages}
                onRestoreFromNotion={handleRestoreFromNotion}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
