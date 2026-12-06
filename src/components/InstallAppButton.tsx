import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';

interface InstallPromptEvent extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function InstallAppButton() {
  const [installed, setInstalled] = useState(
    () => window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
  const [prompt, setPrompt] = useState<InstallPromptEvent>();
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    if (!import.meta.env.PROD || !window.isSecureContext) return;

    const handlePrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPromptEvent);
    };
    const handleInstalled = () => {
      setInstalled(true);
      setPrompt(undefined);
    };
    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  if (installed) return null;

  const isAppleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  let help = 'در مرورگر، منو را باز کنید و گزینهٔ «نصب برنامه» یا «افزودن به صفحهٔ اصلی» را بزنید.';
  if (isAppleMobile) {
    help = 'در Safari، گزینهٔ اشتراک‌گذاری و سپس Add to Home Screen را بزنید. اگر Open as Web App نمایش داده شد، آن را روشن کنید.';
  }
  if (!window.isSecureContext) {
    help = 'برای نصب روی گوشی، پومی را از آدرس HTTPS باز کنید. آدرس HTTP شبکهٔ محلی برای نصب کامل کافی نیست.';
  } else if (import.meta.env.DEV) {
    help = 'برای نصب، نسخهٔ تولید پومی را باز کنید.';
  }

  const handleClick = async () => {
    if (!prompt) {
      setShowHelp((visible) => !visible);
      return;
    }
    const installPrompt = prompt;
    setPrompt(undefined);
    setShowHelp(false);
    try {
      const result = await installPrompt.prompt();
      if (result.outcome === 'accepted') setInstalled(true);
    } catch {
      setShowHelp(true);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        className="pomi-btn-secondary inline-flex min-h-11 items-center gap-1.5 px-2.5 text-xs font-medium whitespace-nowrap sm:min-h-9 sm:px-3"
        aria-expanded={prompt ? undefined : showHelp}
        aria-controls={showHelp ? 'pomi-install-help' : undefined}
        onClick={() => void handleClick()}
      >
        <Download className="size-3.5" aria-hidden="true" />
        نصب پومی
      </button>
      {showHelp && (
        <p
          id="pomi-install-help"
          role="status"
          className="pomi-card absolute start-0 z-20 mt-2 w-52 p-3 text-xs leading-relaxed text-[var(--pomi-text)] md:start-auto md:end-0"
        >
          {help}
        </p>
      )}
    </div>
  );
}
