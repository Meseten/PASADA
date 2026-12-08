import { describe, expect, it } from "vitest";
import {
  BACKUP_SNOOZE_DAYS,
  BACKUP_SNOOZE_MS,
  backupSucceeded,
  createBackupDismissal,
  isBackupReminderDismissed,
  parseBackupDismissal,
} from "./backup-reminder";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;

describe("backup reminder dismissal", () => {
  it("snoozes the no-backup warning for a limited period", () => {
    const raw = createBackupDismissal("none", NOW);

    expect(isBackupReminderDismissed(raw, "none", NOW)).toBe(true);
    expect(isBackupReminderDismissed(raw, "none", NOW + 6 * DAY)).toBe(true);
    expect(isBackupReminderDismissed(raw, "none", NOW + BACKUP_SNOOZE_MS)).toBe(false);
    expect(isBackupReminderDismissed(raw, "none", NOW + 30 * DAY)).toBe(false);
  });

  it("keeps a dismissed backup file hidden until the newest file changes", () => {
    const raw = createBackupDismissal("pasada_backup_2026-12-07.zip", NOW);

    expect(isBackupReminderDismissed(raw, "pasada_backup_2026-12-07.zip", NOW + 90 * DAY)).toBe(true);
    expect(isBackupReminderDismissed(raw, "pasada_backup_2026-12-08.zip", NOW + DAY)).toBe(false);
  });

  it("does not treat a malformed or missing value as dismissed", () => {
    expect(isBackupReminderDismissed("", "none", NOW)).toBe(false);
    expect(isBackupReminderDismissed("none", "none", NOW)).toBe(false);
    expect(isBackupReminderDismissed("{not json", "none", NOW)).toBe(false);
    expect(parseBackupDismissal("{}")).toBeNull();
  });

  it(`documents the ${BACKUP_SNOOZE_DAYS}-day snooze`, () => {
    expect(BACKUP_SNOOZE_MS).toBe(BACKUP_SNOOZE_DAYS * DAY);
  });
});

describe("a successful backup clears the dismissal", () => {
  it("recognises a fresh backup with a file", () => {
    expect(backupSucceeded("pasada_backup_2026-12-07.zip", false)).toBe(true);
  });

  it("does not clear on a stale backup or when there is no file", () => {
    expect(backupSucceeded("pasada_backup_2026-12-01.zip", true)).toBe(false);
    expect(backupSucceeded(null, true)).toBe(false);
    expect(backupSucceeded(null, false)).toBe(false);
  });
});
