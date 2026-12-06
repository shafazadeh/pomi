import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-[14px] border border-[var(--pomi-warning)]/40 bg-[var(--pomi-warning-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--pomi-warning-text)] shadow-[var(--pomi-shadow-card)] pomi-enter"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>حالت آفلاین — از داده‌های ذخیره‌شده استفاده می‌شود</span>
    </div>
  );
};
