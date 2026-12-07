import { resolveAutoChangeMotorDate } from "@/lib/api";

// The two record-save preferences are written by Settings and read by every
// page that saves a record. Keeping the keys and the no-value defaults in one
// place is what makes Settings, a TODA line and Global Search agree: change a
// default here and all three follow, instead of each page re-reading a raw
// localStorage string and deciding for itself what a missing value means.
// The defaults are deliberately different: a fresh install shows the save
// preview, and does NOT move the motor date by itself.
export const SAVE_PREVIEW_KEY = "pasada_show_save_preview";
export const AUTO_MOTOR_DATE_KEY = "pasada_auto_change_motor_date";

/** Show the saved record's preview right after a successful save (default: on). */
export function readSavePreview(): boolean {
  return localStorage.getItem(SAVE_PREVIEW_KEY) !== "false";
}

export function writeSavePreview(enabled: boolean): void {
  localStorage.setItem(SAVE_PREVIEW_KEY, String(enabled));
}

/** Let the backend move the motor date on a Change Motor edit (default: on). */
export function readAutoChangeMotorDate(): boolean {
  return resolveAutoChangeMotorDate(localStorage.getItem(AUTO_MOTOR_DATE_KEY));
}

export function writeAutoChangeMotorDate(enabled: boolean): void {
  localStorage.setItem(AUTO_MOTOR_DATE_KEY, String(enabled));
}
