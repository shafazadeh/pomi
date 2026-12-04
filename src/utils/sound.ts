let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function unlockAudioContext(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // Ignore audio context restrictions
  }
}

export function playCompletionChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    // Two clear desk-bell chime phrases (C5 -> E5 -> G5 -> C6)
    const notes = [523.25, 659.25, 783.99, 1046.5, 659.25, 783.99, 1046.5];
    const startAt = ctx.currentTime + 0.02;

    notes.forEach((freq, idx) => {
      const offset = idx < 4 ? idx * 0.14 : 0.72 + (idx - 4) * 0.16;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, startAt + offset);

      gain.gain.setValueAtTime(0.001, startAt + offset);
      gain.gain.exponentialRampToValueAtTime(0.22, startAt + offset + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + offset + 0.65);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt + offset);
      osc.stop(startAt + offset + 0.7);
    });
  } catch {
    // Ignore audio context restrictions
  }
}

export type BrowserNotificationPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export function getNotificationPermission(): BrowserNotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission;
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function sendBrowserNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return;
  }
  if (Notification.permission !== 'granted') {
    return;
  }
  try {
    const notif = new Notification(title, {
      body,
      icon: '/assets/aistudio/image_4c2ce331.png',
      tag: 'pomi-pomodoro-timer',
      requireInteraction: true,
    });
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
  } catch {
    // Fallback without requireInteraction if a mobile browser rejects it
    try {
      new Notification(title, {
        body,
        icon: '/assets/aistudio/image_4c2ce331.png',
      });
    } catch {
      // Ignore notification failure
    }
  }
}
