import type { NotificationSeverity, NotificationSoundTone } from '../types/trade';

export interface NotificationSoundOptions {
  tone?: NotificationSoundTone;
  volume?: number; // 0..100
}

interface ToneSpec {
  freqs: number[];
  waveform: OscillatorType;
  stepSec: number;
  noteSec: number;
  gainScale: number;
}

function resolveToneSpec(
  severity: NotificationSeverity,
  tone?: NotificationSoundTone
): ToneSpec {
  switch (tone) {
    case 'soft':
      return {
        freqs: [523.25, 659.25],
        waveform: 'sine',
        stepSec: 0.11,
        noteSec: 0.24,
        gainScale: 0.75,
      };
    case 'pulse':
      return {
        freqs: [440, 554.37, 659.25],
        waveform: 'triangle',
        stepSec: 0.065,
        noteSec: 0.14,
        gainScale: 0.9,
      };
    case 'radar':
      return {
        freqs: [659.25, 880, 1046.5],
        waveform: 'sine',
        stepSec: 0.075,
        noteSec: 0.16,
        gainScale: 0.95,
      };
    case 'urgent':
      return {
        freqs: [783.99, 587.33, 783.99],
        waveform: 'triangle',
        stepSec: 0.07,
        noteSec: 0.14,
        gainScale: 1.1,
      };
    case 'chime':
    default:
      return {
        freqs:
          severity === 'critical'
            ? [523.25, 392.0]
            : severity === 'warning'
              ? [587.33, 493.88]
              : severity === 'success'
                ? [523.25, 659.25, 783.99]
                : [587.33, 783.99],
        waveform: severity === 'critical' ? 'triangle' : 'sine',
        stepSec: 0.085,
        noteSec: 0.2,
        gainScale: 1.0,
      };
  }
}

/**
 * Plays a crisp, customizable synthesized alert tone via Web Audio API.
 * Safe no-op in SSR/test environments, at 0% volume, or when AudioContext is unavailable.
 */
export function playNotificationChime(
  severity: NotificationSeverity = 'info',
  options?: NotificationSoundOptions
): void {
  if (typeof window === 'undefined') return;
  const volPct =
    typeof options?.volume === 'number' && Number.isFinite(options.volume)
      ? Math.max(0, Math.min(100, options.volume))
      : 60;
  if (volPct <= 0) return;

  const AudioCtx =
    (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
      .AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (typeof AudioCtx !== 'function') return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const spec = resolveToneSpec(severity, options?.tone);
    const peakGain = Math.max(0.001, 0.09 * (volPct / 100) * spec.gainScale);

    spec.freqs.forEach((freq, idx) => {
      const startAt = now + idx * spec.stepSec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = spec.waveform;
      osc.frequency.setValueAtTime(freq, startAt);

      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(peakGain, startAt + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + spec.noteSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + spec.noteSec + 0.02);
    });

    const closeDelayMs = Math.max(450, Math.round((spec.freqs.length * spec.stepSec + spec.noteSec) * 1000) + 150);
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, closeDelayMs);
  } catch {
    // Ignore audio context autoplay or hardware restrictions
  }
}
