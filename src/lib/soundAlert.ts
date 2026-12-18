import type { NotificationSeverity } from '../types/trade';

/**
 * Plays a crisp, unobtrusive synthesized alert tone via Web Audio API.
 * Safe no-op in SSR/test environments or when AudioContext is unavailable.
 */
export function playNotificationChime(severity: NotificationSeverity = 'info'): void {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
      .AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (typeof AudioCtx !== 'function') return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const freqs =
      severity === 'critical'
        ? [523.25, 392.0]
        : severity === 'warning'
        ? [587.33, 493.88]
        : severity === 'success'
        ? [523.25, 659.25, 783.99]
        : [587.33, 783.99];

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = severity === 'critical' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.085);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.085);
      gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.085 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.085 + 0.18);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.085);
      osc.stop(now + idx * 0.085 + 0.2);
    });

    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 650);
  } catch {
    // Ignore audio context autoplay or hardware restrictions
  }
}
