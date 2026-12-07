import { API_URL, fetchWithAuth } from "@/lib/api";

export interface HistoryEntry {
  id: string;
  before_values?: string | null;
}

export interface RecordRestoreStatus {
  is_deleted: boolean;
  restore_requested: boolean;
  current_role: string;
}

export interface RecordActionResult {
  ok: boolean;
  message: string;
  status?: string;
}

// null means the record has no history to show (or the answer was a refusal);
// only a request that could not be sent at all throws.
export async function fetchRecordHistory<T extends HistoryEntry>(recordId: string): Promise<T[] | null> {
  const res = await fetchWithAuth(`${API_URL}/logs/record/${encodeURIComponent(recordId)}`);
  return res.ok ? (await res.json() as T[]) : null;
}

export async function fetchRecordRestoreStatus(recordId: string): Promise<RecordRestoreStatus | null> {
  const res = await fetchWithAuth(`${API_URL}/tickets/for-record/${encodeURIComponent(recordId)}`);
  return res.ok ? (await res.json() as RecordRestoreStatus) : null;
}

// The newest History entry whose change saved its "before" values, so that entry
// can be undone. Best-effort: a failed lookup just means no Undo button.
export async function newestUndoableLogId(recordId: string): Promise<string | null> {
  try {
    const logs = await fetchRecordHistory(recordId);
    return logs?.find(l => l.before_values)?.id ?? null;
  } catch {
    return null;
  }
}

export async function revertRecordEdit(recordId: string, logId: string): Promise<RecordActionResult> {
  try {
    const res = await fetchWithAuth(`${API_URL}/api/operators/${encodeURIComponent(recordId)}/revert/${encodeURIComponent(logId)}`, { method: "PUT" });
    // Read the body whatever the answer: refusals carry the plain-words
    // reason (e.g. "this SBN is now used by another record").
    let data: { message?: string; detail?: string } | null = null;
    try { data = await res.json(); } catch { /* empty body is fine */ }
    return res.ok
      ? { ok: true, message: data?.message || "Edit undone. The record is back to its values before that change." }
      : { ok: false, message: data?.detail || "Could not undo that edit." };
  } catch {
    return { ok: false, message: "Network error while trying to undo the edit." };
  }
}

export async function fileRecordRestore(recordId: string, reason: string): Promise<RecordActionResult> {
  try {
    const res = await fetchWithAuth(`${API_URL}/api/restore-records/ticket`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ record_ids: [recordId], override_reason: reason || undefined, reason: reason || undefined }),
    });
    const data = await res.json().catch(() => ({})) as { status?: string; message?: string; detail?: string };
    if (!res.ok) return { ok: false, message: data.detail || "Could not file the restore request." };
    return data.status === "success"
      ? { ok: true, status: "success", message: data.message || "Record restored." }
      : { ok: true, status: "ticket_filed", message: data.message || "Restore request sent for approval." };
  } catch {
    return { ok: false, message: "Network error while trying to file the restore request." };
  }
}
