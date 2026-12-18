export const TUTORIAL_VERSION = 1;

export interface TutorialCompletionRecord {
  version: number;
  completedAt: number;
  skipped?: boolean;
}

export function getTutorialStorageKey(userId?: string | null): string {
  const scope = userId && String(userId).trim() ? String(userId).trim() : 'anonymous';
  return `odin_onboarding_tour_v1:${scope}`;
}

export function readTutorialCompletion(userId?: string | null): TutorialCompletionRecord | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(getTutorialStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && typeof parsed.completedAt === 'number') {
      return {
        version: Number(parsed.version || TUTORIAL_VERSION),
        completedAt: parsed.completedAt,
        skipped: Boolean(parsed.skipped),
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function writeTutorialCompletion(
  userId?: string | null,
  options?: { skipped?: boolean; now?: number }
): TutorialCompletionRecord {
  const record: TutorialCompletionRecord = {
    version: TUTORIAL_VERSION,
    completedAt: options?.now ?? Date.now(),
    skipped: Boolean(options?.skipped),
  };
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(getTutorialStorageKey(userId), JSON.stringify(record));
    } catch {
      // Ignore storage quota errors
    }
  }
  return record;
}

export function shouldAutoShowTutorial(
  record: TutorialCompletionRecord | null | undefined,
  currentVersion: number = TUTORIAL_VERSION
): boolean {
  if (!record || typeof record.completedAt !== 'number') return true;
  return Number(record.version || 0) < currentVersion;
}
