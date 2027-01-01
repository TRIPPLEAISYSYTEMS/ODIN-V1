export interface UpdateNoteEntry {
  id: string;
  version: string;
  date: string;
  title: string;
  summary: string;
  changes: string[];
}

export const LAST_SEEN_UPDATE_NOTE_KEY = 'odin_last_seen_update_note_id';

/**
 * User-facing release and update notes (newest first).
 * Append a new entry at the top whenever delivering user-visible updates.
 */
export const UPDATE_NOTES: UpdateNoteEntry[] = [
  {
    id: '2026-12-31-strategy-editor-and-themes',
    version: '1.0.1',
    date: '2026-12-31',
    title: 'Per-Strategy Settings Editor & God Mode / Light / Dark Glass Themes',
    summary:
      'Every strategy card in Settings → Strategies is now directly editable, and Settings → Themes now features God Mode, Light Mode, and Dark Mode with crisp frosted glass tiles and buttons.',
    changes: [
      'Added an inline Edit panel on every strategy card in Settings → Strategies so you can change its name, category, description, minimum R:R, preferred timeframes, checklist rules, and assigned indicators right in place.',
      'Added a Builder button on each strategy card to jump straight into editing that exact playbook (PDFs, diagrams, and AI rule extraction).',
      'Renamed the signature golden cosmic theme to God Mode (preserving all saved settings) and added unique Light Mode and Dark Mode frosted glass themes inspired by iOS 18.',
      'Kept Obsidian Ember, Cyber Cyan & Norse, Titanium Slate, Layout Density, and Accent Edge Glow controls untouched.',
    ],
  },
  {
    id: '2026-12-31-account-modal-broker-mt5-and-notes',
    version: '1.0.1',
    date: '2026-12-31',
    title: 'Connect Brokers & MT4/MT5 Inside Account Details + Update Notes',
    summary:
      'You can now connect your broker or MetaTrader 4/5 terminal directly inside the Account Details & Parameters modal, and review every app update from the new Update Notes viewer.',
    changes: [
      'Added Broker & MetaTrader (MT4/MT5) connection controls directly inside Account Details & Parameters, scoped to the selected Live, Prop Firm, or Demo account.',
      'Supports MT5/MT4 EA Bridge (one-time token + downloadable EA), MetaApi Cloud, OANDA v20, and Custom REST — with Test, Sync, Exec ON/OFF, Trade ticket, Rotate Token, and Disconnect right from the account modal.',
      'Added this in-app Update Notes window accessible from the footer version badge and Settings header so you always see what changed after each update.',
      'Kept Scout Lab demo accounts isolated inside Scout → Scout Lab and kept broker credentials stored securely via the server bridge rather than browser account settings.',
    ],
  },
  {
    id: '2026-12-31-security-audit-fix',
    version: '1.0.1',
    date: '2026-12-31',
    title: 'Dependency Security Update',
    summary:
      'Patched high-severity WebSocket and transitive matching advisories reported by automated security checks without breaking existing features.',
    changes: [
      'Updated ws to 8.23.4 to resolve high-severity DoS vulnerabilities.',
      'Kept package-lock.json synced so automated builds and installs pass cleanly.',
    ],
  },
  {
    id: '2026-12-31-broker-mt-and-honest-journal',
    version: '1.0.1',
    date: '2026-12-31',
    title: 'Native Broker/MT4/MT5 Bridge & Honest Execution Journal',
    summary:
      'Connected live and prop firm broker execution with transparent fill, timestamp, and cost tracking in your trading journal.',
    changes: [
      'Separated signal timestamps from order submission, entry fill, exit fill, and record update timestamps.',
      'Recorded explicit broker fills and fees, labeling missing charges as UNKNOWN rather than inventing zero costs.',
      'Added the native Broker Order Ticket with required manual confirmation before submitting orders.',
      'Preserved Scout MT5 standalone bot export, custom notification controls, and microsecond UTC CSV timestamps after pulling the latest repository changes.',
    ],
  },
  {
    id: '2026-12-30-notifications-microseconds-sandbox',
    version: '1.0.0',
    date: '2026-12-30',
    title: '3s Notifications, Microsecond Timestamps & Scout Lab Sandbox',
    summary:
      'Streamlined alerts, upgraded UTC timestamp precision in exports, and isolated Scout Lab trades away from your main trading dashboard.',
    changes: [
      'Changed default notification toast duration to 3 seconds with customizable duration, volume, and sound tones.',
      'Added customizable Scout notification preferences in Settings → Notifications.',
      'Upgraded journal and backtest CSV exports to microsecond UTC timestamps.',
      'Moved Scout Research Lab analytics and trades into Scout → Scout Lab so your Live, Prop Firm, and Demo dashboards stay clean.',
    ],
  },
];

export function getLatestUpdateNote(): UpdateNoteEntry {
  return UPDATE_NOTES[0];
}

export function readLastSeenUpdateNoteId(): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(LAST_SEEN_UPDATE_NOTE_KEY) : null;
  } catch {
    return null;
  }
}

export function markUpdateNoteSeen(noteId: string = UPDATE_NOTES[0]?.id || ''): void {
  if (!noteId) return;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LAST_SEEN_UPDATE_NOTE_KEY, noteId);
    }
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function hasUnreadUpdateNote(): boolean {
  const latest = UPDATE_NOTES[0];
  if (!latest) return false;
  return readLastSeenUpdateNoteId() !== latest.id;
}
