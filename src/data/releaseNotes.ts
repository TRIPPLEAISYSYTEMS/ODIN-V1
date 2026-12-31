import { APP_VERSION } from '../lib/version';

export type ReleaseNoteCategory = 'Feature' | 'Visual' | 'Fix' | 'Safety';

export interface ReleaseNoteItem {
  category: ReleaseNoteCategory;
  text: string;
}

export interface ReleaseNoteEntry {
  version: string;
  date: string;
  title: string;
  summary: string;
  items: ReleaseNoteItem[];
}

export const LAST_SEEN_UPDATE_VERSION_KEY = 'odin_last_seen_update_version_v1';

/**
 * Chronological user-facing update notes (newest first).
 * Standing rule: add a new entry whenever updates ship to ODIN.
 */
export const RELEASE_NOTES: ReleaseNoteEntry[] = [
  {
    version: '1.3.2',
    date: '2026-12-31',
    title: 'Dedicated Dual-Key TwelveData Routing (1m Parallel Scan & Lab)',
    summary:
      'Your two TwelveData API keys now work in dedicated parallel lanes: Key 1 scans for new Scout setups every minute while Key 2 tracks live Scout Lab trade performance every minute at the exact same time—without eating into each other\'s quota.',
    items: [
      {
        category: 'Feature',
        text: 'Dedicated Split Mode (on by default): Key 1 is pinned strictly to Scout Setup Scanning (every 1m) and Key 2 is pinned strictly to Scout Lab Performance quote tracking (every 1m) with zero cross-key spillover when both keys are configured.',
      },
      {
        category: 'Feature',
        text: 'Added a Swap Key Roles button and a Dual-Key Routing Mode toggle (Dedicated Split vs. Auto-Failover Backup) inside Settings → Integrations for TwelveData.',
      },
      {
        category: 'Visual',
        text: 'Added live key-slot badges and timestamps across Scout Radar (Scan & Lab Perf status chip + Start 1m Parallel shortcut), Scout Lab header (with manual Sync Lab Perf button), and the active Scout Lab trades tracker.',
      },
    ],
  },
  {
    version: '1.3.1',
    date: '2026-12-31',
    title: 'Interactive Glass Themes, Update Notes & Inline Strategy Editor',
    summary:
      'God Mode stays your default cosmic gold look, joined by brand-new Light Mode and Dark Mode iOS 18 glassmorphism themes powered by interactive Three.js soft-glow particles, recurring What\'s New update notes, and full inline editing for every strategy.',
    items: [
      {
        category: 'Visual',
        text: 'Renamed the current default theme to God Mode (kept completely intact) and added Light Mode (golden, blue & rainbow glow) and Dark Mode (cold glacial dark palette) with iOS 18-style frosted glass panels, buttons, and headers.',
      },
      {
        category: 'Visual',
        text: 'Added interactive Three.js 3D soft-glow particle backgrounds for Light Mode and Dark Mode that react smoothly to both cursor movement and touch drags.',
      },
      {
        category: 'Feature',
        text: 'Added fine-detail theme sliders under Settings → Theme & Glow to customize glass blur depth, surface opacity, particle density, glow softness, cursor/touch reactivity, and motion speed.',
      },
      {
        category: 'Feature',
        text: 'Upgraded Settings → Strategies so every strategy card expands inline to edit identity, risk %, min R:R, max daily trades, timeframes, sessions, pairs, checklist rules, Scout chart indicators, attachments, and AI rule extraction right in place.',
      },
      {
        category: 'Feature',
        text: 'Added What\'s New update notes: a dismissible popup shown once per new version plus a full Updates history tab inside Settings (also linked from the footer version number).',
      },
    ],
  },
  {
    version: '1.3.0',
    date: '2026-12-30',
    title: '3s Notifications, Customizable Scout Alerts & Microsecond Records',
    summary:
      'Popups now clear after 3 seconds by default, Scout alerts are fully customizable in Settings, and all records and CSV exports capture UTC timestamps down to microseconds.',
    items: [
      {
        category: 'Feature',
        text: 'Added 5 synthesized alert sound tones, volume controls, duration presets, and dedicated Scout notification filters (minimum grade, new setups, batch logs, and trade outcomes).',
      },
      {
        category: 'Feature',
        text: 'Upgraded Scout Lab, Regular Journal, Backtest, Chart Data, and MT5 bot CSV exports to record UTC microsecond precision timestamps.',
      },
      {
        category: 'Safety',
        text: 'Added the downloadable standalone ODIN_Scout_Bot.mq5 Expert Advisor with Demo-Only account lock alongside the MT5 EA Bridge and MetaApi Cloud connectors.',
      },
    ],
  },
  {
    version: '1.2.0',
    date: '2026-12-29',
    title: 'Scout Research Lab & Expectancy Analytics',
    summary:
      'Separated Scout automated paper-testing cleanly away from your live dashboard and trade journal, with an interactive Win/Loss Expectancy chart.',
    items: [
      {
        category: 'Feature',
        text: 'Added a dedicated Scout Lab wing with automated setup logging, pair/strategy/session effectiveness breakdowns, and an interactive Expectancy & Cumulative R chart.',
      },
      {
        category: 'Safety',
        text: 'Enforced strict sandboxing so Scout Research Lab demo trades never pollute Live, Prop Firm, or regular Demo account metrics.',
      },
    ],
  },
];

export function getLatestReleaseNote(currentVersion: string = APP_VERSION): ReleaseNoteEntry {
  const exact = RELEASE_NOTES.find((entry) => entry.version === currentVersion);
  return exact || RELEASE_NOTES[0];
}

export function readLastSeenUpdateVersion(): string | null {
  try {
    return typeof window !== 'undefined'
      ? window.localStorage.getItem(LAST_SEEN_UPDATE_VERSION_KEY)
      : null;
  } catch {
    return null;
  }
}

export function writeLastSeenUpdateVersion(version: string): void {
  try {
    if (typeof window !== 'undefined' && version.trim()) {
      window.localStorage.setItem(LAST_SEEN_UPDATE_VERSION_KEY, version.trim());
    }
  } catch {
    // Ignore storage access errors
  }
}

export function hasUnseenReleaseNote(
  settingsLastSeen?: string | null,
  currentVersion: string = APP_VERSION
): boolean {
  const latest = getLatestReleaseNote(currentVersion);
  const localSeen = readLastSeenUpdateVersion();
  const seenVersion = settingsLastSeen || localSeen || '';
  return seenVersion !== latest.version;
}
