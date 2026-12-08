// Backup reminder dismissal rules, kept pure so the snooze can be tested
// without rendering the dashboard.
//
// A dismissed reminder is stored against the backup "episode": the newest
// backup file name, or "none" when this computer has never made one.
//
// - A file episode stays dismissed while that same file is the newest one.
//   The next nightly backup produces a new file, which starts a new episode.
// - "none" is a nagging safety warning, so dismissing it only snoozes it for
//   a bounded period. It must not hide forever just because the office never
//   configured a backup.
// - A fresh (non-stale) backup clears the dismissal, so the next time the
//   office falls behind again the reminder comes back immediately.

export const BACKUP_SNOOZE_DAYS = 7;
export const BACKUP_SNOOZE_MS = BACKUP_SNOOZE_DAYS * 24 * 60 * 60 * 1000;

export type BackupDismissal = { episode: string; at: number };

export function createBackupDismissal(
  episode: string,
  now: number = Date.now(),
): string {
  return JSON.stringify({ episode, at: now } satisfies BackupDismissal);
}

export function parseBackupDismissal(raw: string): BackupDismissal | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<BackupDismissal>;
    if (typeof value.episode !== "string" || typeof value.at !== "number") {
      return null;
    }
    return { episode: value.episode, at: value.at };
  } catch {
    return null;
  }
}

export function isBackupReminderDismissed(
  raw: string,
  episode: string,
  now: number = Date.now(),
): boolean {
  const dismissal = parseBackupDismissal(raw);
  if (!dismissal || dismissal.episode !== episode) return false;
  if (episode !== "none") return true;
  return now - dismissal.at < BACKUP_SNOOZE_MS;
}

/** A real backup exists and is not stale, so an old dismissal no longer applies. */
export function backupSucceeded(
  latestFile: string | null | undefined,
  stale: boolean,
): boolean {
  return Boolean(latestFile) && !stale;
}
