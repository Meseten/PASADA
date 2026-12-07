import { API_URL, fetchWithAuth } from "@/lib/api";
import { readAutoChangeMotorDate } from "@/lib/record-prefs";

// ONE definition of what "saving a record" means. A TODA line and Global
// Search edit the same kind of record, so they build the same payload (same
// uppercase rules, same address suffix, same route fallback), send the same
// request, and read the same Settings preference. Keeping that here is what
// stops the two pages drifting apart again.

/** The barangay line is stored with the municipality appended. */
const LOCAL_ADDRESS_SUFFIX = "NAIC, CAVITE";

export interface RecordForm {
  id?: string;
  sbn_no: string;
  original_sbn_no?: string;
  operator_name: string;
  address: string;
  motor_no: string;
  chassis_no: string;
  make: string;
  plate_no: string;
  route: string;
  driving_route: string;
  issue_date: string;
  valid_until: string;
}

interface SavedRecord {
  sbn_no?: string;
  issue_date?: string | null;
  valid_until?: string | null;
}

export type SaveResult =
  | { kind: "saved"; data: SavedRecord }
  | { kind: "refused"; detail: string }
  | { kind: "unreachable" };

/**
 * The barangay as the clerk typed it: the stored value with the municipality
 * suffix taken back off, so editing "BANCAAN, NAIC, CAVITE" shows "BANCAAN".
 */
export function stripLocalAddress(address: string | null | undefined): string {
  return (address || "")
    .replace(new RegExp(`[,\\s]*${LOCAL_ADDRESS_SUFFIX}\\s*$`, "i"), "")
    .replace(/,\s*$/, "")
    .trim();
}

/** The address exactly as it is stored: municipality appended once. */
function completeAddress(address: string): string {
  const value = address.trim().toUpperCase();
  if (!value) return "";
  if (value.endsWith(LOCAL_ADDRESS_SUFFIX)) return value;
  return value.endsWith(",") ? `${value} ${LOCAL_ADDRESS_SUFFIX}` : `${value}, ${LOCAL_ADDRESS_SUFFIX}`;
}

// Uppercase happens at save time, never while typing: uppercasing onChange
// moves the caret to the end of the field mid-word.
function buildPayload(form: RecordForm, route: string): Record<string, string> {
  const upperTrim = (value: string) => value.trim().toUpperCase();
  const finalDrivingRoute = form.driving_route.trim() !== "" ? form.driving_route : form.route;

  return {
    ...form,
    address: completeAddress(form.address),
    sbn_no: upperTrim(form.sbn_no),
    original_sbn_no: upperTrim(form.original_sbn_no || ""),
    operator_name: upperTrim(form.operator_name),
    motor_no: upperTrim(form.motor_no),
    chassis_no: upperTrim(form.chassis_no),
    make: upperTrim(form.make),
    plate_no: upperTrim(form.plate_no),
    driving_route: upperTrim(finalDrivingRoute),
    issue_date: form.issue_date,
    valid_until: form.valid_until,
    route,
  };
}

/**
 * Sends the save. Never throws, so a caller branches on the result instead of
 * wrapping the whole flow in a try/catch.
 */
export async function saveRecord(
  form: RecordForm,
  route: string,
  isAdd = false,
): Promise<SaveResult> {
  const payload = buildPayload(form, route);
  const autoMotorDateEnabled = readAutoChangeMotorDate();
  const url = isAdd
    ? `${API_URL}/api/operators`
    : `${API_URL}/franchise/${form.id}?auto_change_motor_date=${autoMotorDateEnabled}`;

  try {
    const response = await fetchWithAuth(url, {
      method: isAdd ? "POST" : "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (response.ok) {
      return { kind: "saved", data: (await response.json()) as SavedRecord };
    }
    const err = (await response.json().catch(() => ({}))) as { detail?: string };
    return { kind: "refused", detail: err.detail || "Failed to save record." };
  } catch {
    return { kind: "unreachable" };
  }
}

/** The three values every save toast quotes, with the same fallbacks. */
export function savedSummary(data: SavedRecord, fallbackSbn: string) {
  return {
    issue: data.issue_date ? data.issue_date.split("T")[0] : "None",
    valid: data.valid_until ? data.valid_until.split("T")[0] : "None",
    sbn: data.sbn_no || fallbackSbn,
  };
}
