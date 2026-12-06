import React, { useState } from 'react';
import { Download, Loader2, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [installing, setInstalling] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        disabled={installing}
        onClick={async () => {
          setInstalling(true);
          try {
            await install();
          } finally {
            setInstalling(false);
          }
        }}
        className="pomi-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold disabled:opacity-60 whitespace-nowrap"
      >
        {installing ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Download className="w-3.5 h-3.5" />
        )}
        <span>{installing ? 'در حال نصب...' : 'نصب اپلیکیشن'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="pomi-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium whitespace-nowrap"
        >
          <Smartphone className="w-3.5 h-3.5 text-[var(--pomi-primary)]" />
          <span>نصب روی آیفون</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-[20px] border border-[var(--pomi-border)] bg-[var(--pomi-surface)] p-5 shadow-[var(--pomi-shadow-card)] space-y-4 pomi-enter">
              <div className="flex items-center justify-between gap-2">
                <h3 id="ios-install-title" className="text-sm font-bold text-[var(--pomi-text)]">
                  نصب Pomi روی آیفون و آیپد
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="بستن راهنما"
                  className="p-1.5 rounded-lg text-[var(--pomi-text-muted)] hover:text-[var(--pomi-text)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <ol className="space-y-2.5 text-xs text-[var(--pomi-text-secondary)] leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-bold text-[var(--pomi-primary)]">۱.</span>
                  <span>
                    در پایین مرورگر Safari دکمه{' '}
                    <strong className="inline-flex items-center gap-1 text-[var(--pomi-text)]">
                      اشتراک‌گذاری <Share className="w-3 h-3" />
                    </strong>{' '}
                    رو لمس کن.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-[var(--pomi-primary)]">۲.</span>
                  <span>
                    صفحه رو به پایین بکش و گزینه{' '}
                    <strong className="text-[var(--pomi-text)]">Add to Home Screen</strong> رو انتخاب کن.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-bold text-[var(--pomi-primary)]">۳.</span>
                  <span>
                    روی <strong className="text-[var(--pomi-text)]">Add</strong> بزن تا آیکون Pomi مثل اپلیکیشن مستقل اضافه بشه.
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="pomi-btn-primary w-full py-2 text-xs font-semibold"
              >
                متوجه شدم
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
