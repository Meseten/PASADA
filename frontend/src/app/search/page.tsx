"use client"

import { useState, useEffect, useCallback, Suspense, useMemo, useRef } from "react"
import { useSearchParams } from "next/navigation"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Search, SearchX, ArchiveX, Loader2, CheckCircle, XCircle, AlertCircle, Globe, Edit, Printer, History, Eye, Trash2, Shield, FileText, CheckCircle2, X, Download, Undo2 } from "lucide-react"
import { API_URL, fetchWithAuth, getPhtToday, getPhtYear } from "@/lib/api"
import { loadJson } from "@/lib/load"
import { readSavePreview } from "@/lib/record-prefs"
import { saveRecord, savedSummary, stripLocalAddress } from "@/lib/record-transaction"
import { PageHeaderSkeleton, TableSkeleton } from "@/components/ui/page-skeleton"
import { fetchRecordHistory, fetchRecordRestoreStatus, fileRecordRestore, newestUndoableLogId, revertRecordEdit } from "@/lib/record-actions"
import { confirmDialog } from "@/components/ui/confirm-dialog"
import RecordEditDialog from "@/components/record-edit-dialog"


interface Member {
  id: string;
  sbn_no: string;
  operator_name: string;
  address: string;
  plate_no: string;
  motor_no: string;
  chassis_no: string;
  make: string;
  route: string;
  driving_route: string;
  issue_date: string;
  valid_until: string;
  is_active: boolean;
  status?: string;
}

interface LogEntry {
  id: string;
  timestamp: string;
  clerk_name: string;
  action: string;
  details: string;
  // The "before" values saved with an edit, so that entry can be undone.
  before_values?: string | null;
}

interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error';
  // UNDO AFTER DELETE: the delete toast lives ~10s instead of the usual 4,
  // with an Undo button that restores the record right away (both the Admin
  // and the Clerk may do this — the restore endpoint only refuses Viewer).
  undo?: () => void;
}

function GlobalSearchClient() {
  const searchParams = useSearchParams()
  const initialQuery = searchParams.get("q") || ""
  
  const [members, setMembers] = useState<Member[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [search, setSearch] = useState(initialQuery)
  const [deferredSearch, setDeferredSearch] = useState(initialQuery)

  // ONE SEARCH BOX: no status filter, no sort menu and no Excel export on this
  // page. Global Search answers "where is this operator" across every line;
  // the TODA page owns its own filtering for the records on one line.
  const searchInputRef = useRef<HTMLInputElement>(null)
  // Counts History openings so a slow answer for a record the clerk has already
  // navigated away from cannot replace the newer record's entries.
  const historyRequest = useRef(0)

  // VIEWER ROLE: read-only accounts see the search results but no edit/delete
  // actions. Hiding is courtesy — the API refuses records writes with 403.
  const isViewer = typeof window !== "undefined" && (localStorage.getItem("pasada_role") || "") === "Viewer"

  const [isEditOpen, setIsEditOpen] = useState(false)
  const [isViewOpen, setIsViewOpen] = useState(false)
  const [isHistoryOpen, setIsHistoryOpen] = useState(false)
  // Same as the TODA page: an edit saved from History can be undone on its
  // own, and a deleted record gets its way back from inside its own history.
  const [revertingLogId, setRevertingLogId] = useState<string | null>(null)
  const [restoreStatus, setRestoreStatus] = useState<{ is_deleted: boolean; restore_requested: boolean; current_role: string } | null>(null)
  const [restoreBusy, setRestoreBusy] = useState(false)
  const [viewMember, setViewMember] = useState<Member | null>(null)
  const [activeMember, setActiveMember] = useState<Member | null>(null)
  const [historyLogs, setHistoryLogs] = useState<LogEntry[]>([])
  
  const [isGeneratingId, setIsGeneratingId] = useState<string | null>(null)
  const [isDownloadingId, setIsDownloadingId] = useState<string | null>(null)
  const [wordSuccessId, setWordSuccessId] = useState<string | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const [toasts, setToasts] = useState<Toast[]>([])
  const [downloadedFiles, setDownloadedFiles] = useState<Set<string>>(new Set())
  const [dupModalOpen, setDupModalOpen] = useState(false)
  const [pendingDownload, setPendingDownload] = useState<{name: string, action: () => void} | null>(null)

  const [currentPage, setCurrentPage] = useState(1)
  const [rowsPerPage, setRowsPerPage] = useState(50)

  const [formData, setFormData] = useState({
    id: "",
    sbn_no: "",
    // The SBN as it was shown in the list (it can carry a renewal suffix),
    // so the backend can tell a renewal from a plain edit.
    original_sbn_no: "",
    operator_name: "",
    address: "",
    motor_no: "",
    chassis_no: "",
    make: "",
    plate_no: "",
    route: "",
    driving_route: "",
    issue_date: "",
    valid_until: ""
  })

  const currentYear = getPhtYear()
  const todayStr = getPhtToday()

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success', options?: { undo?: () => void, ttl?: number }) => {
    const id = Date.now()
    setToasts(prev => [...prev, { id, message, type, undo: options?.undo }])
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id))
    }, options?.ttl ?? 4000)
  }, [])

  const executeDownloadWithGuard = useCallback((filename: string, action: () => void) => {
    if (downloadedFiles.has(filename)) {
      setPendingDownload({ name: filename, action });
      setDupModalOpen(true);
    } else {
      action();
      setDownloadedFiles(prev => new Set(prev).add(filename));
    }
  }, [downloadedFiles]);

  // SHORTCUT: "/" focuses the search box from anywhere on this page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      if (e.key === "/" && !typing) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // A refused answer keeps the list already shown and says nothing; only an
  // unreachable server is logged, on the mount load as well as a refresh.
  const fetchGlobalMembers = useCallback(async () => {
    const result = await loadJson<Member[]>(`${API_URL}/franchise/route/ALL`);
    setIsLoading(false);
    if (result.kind === "ok") {
      setMembers(result.data);
      return result.data;
    }
    if (result.kind === "unreachable") console.error("Global fetch error", result.error);
    return [] as Member[];
  }, [])

  useEffect(() => {
    // Deferred to a task so the mount does not set state inside the effect
    // body. The same helper refreshes after every save and restore.
    const id = window.setTimeout(() => { void fetchGlobalMembers() }, 0)
    return () => window.clearTimeout(id)
  }, [fetchGlobalMembers])

  // Debounce typing to prevent screen lag
  useEffect(() => {
    const handler = setTimeout(() => {
      setDeferredSearch(search);
      setCurrentPage(1); // Reset to page 1 on new search
    }, 250);
    return () => clearTimeout(handler);
  }, [search]);

  const formatSafeDate = (dateStr: string | null | undefined) => {
    if (!dateStr) return "None";
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? "Invalid Date" : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  };

  // A plain global search: every record whose name, SBN, plate, route, motor,
  // chassis or make contains the typed term, in SBN order (the digits after
  // the last dash, so 9 comes before 10). A query is required; the
  // whole-registry listing belongs to the dashboard masterlist.
  const filteredMembers = useMemo(() => {
    const term = deferredSearch.trim().toLowerCase()
    if (!term) return []
    const sbnNumber = (sbn: string) => {
      const match = String(sbn || "").match(/-(\d+)/)
      return match ? parseInt(match[1], 10) : 999999
    }
    return members
      .filter(m => (
        String(m.operator_name || "").toLowerCase().includes(term) ||
        String(m.sbn_no || "").toLowerCase().includes(term) ||
        String(m.plate_no || "").toLowerCase().includes(term) ||
        String(m.route || "").toLowerCase().includes(term) ||
        String(m.motor_no || "").toLowerCase().includes(term) ||
        String(m.chassis_no || "").toLowerCase().includes(term) ||
        String(m.make || "").toLowerCase().includes(term)
      ))
      .sort((a, b) => sbnNumber(a.sbn_no) - sbnNumber(b.sbn_no))
  }, [members, deferredSearch])

  // Apply Pagination
  const totalPages = Math.ceil(filteredMembers.length / rowsPerPage);
  const paginatedMembers = filteredMembers.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

  // SPOTLIGHT: same as the records page. The row the office opened or just
  // edited keeps a blue ring so it is easy to find again in the results.
  const [spotlightId, setSpotlightId] = useState<string | null>(null);

  const handleOpenEdit = (member: Member) => {
    setActiveMember(member); 
    setSpotlightId(member.id);
    
    const safeAddress = stripLocalAddress(member.address);
    
    setFormData({
        ...member,
        address: safeAddress,
      original_sbn_no: member.sbn_no,
      issue_date: member.issue_date ? member.issue_date.split('T')[0] : "",
      valid_until: member.valid_until ? member.valid_until.split('T')[0] : ""
    })
    setIsEditOpen(true)
  }

  const handleOpenView = (member: Member) => {
    setViewMember(member)
    setSpotlightId(member.id)
    setIsViewOpen(true)
  }

  const handleOpenHistory = async (member: Member) => {
    const request = ++historyRequest.current
    setActiveMember(member)
    setSpotlightId(member.id)
    setRestoreStatus(null)
    try {
      const logs = await fetchRecordHistory<LogEntry>(member.id)
      if (request !== historyRequest.current) return // a newer History was opened
      setHistoryLogs(logs ?? [])
      setIsHistoryOpen(true)
      // Ask the backend whether this record is deleted and whether a restore
      // request is already pending, so the dialog can show the live
      // "Request restore" affordance (or "Restore pending...").
      const status = await fetchRecordRestoreStatus(member.id)
      if (request === historyRequest.current && status) setRestoreStatus(status)
    } catch (error) {
      console.error("Failed to load history", error)
      showToast("Network error while fetching record history.", "error")
    }
  };

  // UNDO AN EDIT: every entry that changed the record saved its own "before"
  // values on the server, so each one can be undone on its own from History.
  const handleRevertEdit = async (recordId: string, logId: string) => {
    setRevertingLogId(logId);
    try {
      const result = await revertRecordEdit(recordId, logId);
      showToast(result.message, result.ok ? "success" : "error");
      if (!result.ok) return;
      await fetchGlobalMembers();
      // Only the open dialog for this record needs its entries reloaded, so the
      // undone edit is followed by a visible "undid the edit" entry; a closed
      // dialog refetches when it opens.
      if (isHistoryOpen && activeMember?.id === recordId) {
        try {
          const logs = await fetchRecordHistory<LogEntry>(recordId);
          if (logs) setHistoryLogs(logs);
        } catch { /* the edit is already undone; History refresh is best-effort */ }
      }
    } finally {
      setRevertingLogId(null);
    }
  };

  // RESTORE FROM HISTORY: Admin restores directly with a reason; a Clerk
  // files a ticket for approval; an open ticket shows "pending".
  const handleRequestRestore = async () => {
    if (!activeMember || !restoreStatus?.is_deleted) return;
    const isAdmin = restoreStatus.current_role === "Admin";
    const reason = (await confirmDialog({
      mode: "prompt",
      title: `${isAdmin ? "Restore now" : "Request restore"} — ${activeMember.sbn_no}`,
      message: isAdmin
        ? "As Admin you can bring the record back immediately. A reason is recorded in the audit log."
        : "Tell the Admin why this record should come back. It goes to the Admin console for approval.",
      fieldNote: isAdmin ? undefined : "Shown in Activity History next to the restore request.",
      confirmLabel: isAdmin ? "Restore now" : "Send request",
    })) as string | null;
    if (reason === null) return;
    setRestoreBusy(true);
    try {
      const result = await fileRecordRestore(activeMember.id, reason);
      showToast(result.message, result.ok ? "success" : "error");
      if (!result.ok) return;
      if (result.status === "success") {
        await fetchGlobalMembers();
        setIsHistoryOpen(false);
      } else {
        // ticket_filed: the dialog stays open and its button now reads "pending".
        try {
          const status = await fetchRecordRestoreStatus(activeMember.id);
          if (status) setRestoreStatus(status);
        } catch { /* already filed; the banner just keeps its wording */ }
      }
    } finally {
      setRestoreBusy(false);
    }
  };

  const handleDeleteOne = async (member: Member) => {
    const ok = await confirmDialog({
      mode: "confirm",
      title: `Delete SBN ${member.sbn_no}`,
      message: "The record is removed from the list. Use Undo, or restore it later from its History.",
      destructive: true,
      confirmLabel: "Delete",
    });
    if (!ok) return;
    setIsDeleting(true);
    try {
      const res = await fetchWithAuth(`${API_URL}/api/operators/${encodeURIComponent(member.sbn_no)}`, { method: "DELETE" });
      if (res.ok) {
        await fetchGlobalMembers();
        showToast(`Operator ${member.sbn_no} deleted successfully.`, "success", {
          ttl: 10_000,
          undo: async () => {
            try {
              const ures = await fetchWithAuth(`${API_URL}/api/operators/${encodeURIComponent(member.id)}/restore`, { method: "POST" });
              if (ures.ok) {
                await fetchGlobalMembers();
                showToast(`Operator ${member.sbn_no} restored.`, "success");
              } else {
                const uerr = await ures.json().catch(() => ({}));
                showToast(uerr.detail || "Could not restore the operator.", "error");
              }
            } catch {
              showToast("Network error while trying to restore.", "error");
            }
          },
        });
      } else {
        const err = await res.json();
        showToast(err.detail || "Failed to delete operator.", "error");
      }
    } catch {
      showToast("Network error while trying to delete operator.", "error");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault()

    // Exactly the flow a TODA line uses: one shared payload, the Settings
    // preference for the motor date, the same refusal wording, then the same
    // preview and undo offer. Global Search only differs in where the record
    // came from.
    const result = await saveRecord(formData, formData.route, false)
    if (result.kind === "unreachable") {
      showToast("Network error while trying to save record.", "error")
      return
    }
    if (result.kind === "refused") {
      showToast(result.detail, "error")
      return
    }

    setIsEditOpen(false)
    const refreshed = await fetchGlobalMembers()
    // Keep the saved record highlighted in the results after the dialog closes.
    setSpotlightId(formData.id || null)

    const { issue: returnedIssue, valid: returnedValid, sbn: returnedSBN } = savedSummary(result.data, formData.sbn_no)

    // UNDO-ON-SAVE: right after a successful EDIT, the toast offers a
    // one-click Undo. The server already saved the record's pre-edit
    // values inside the audit entry this edit just wrote, so only the
    // newest entry that carries one is needed. A failed lookup still
    // saves the record; the toast simply appears without the button.
    const savedRecordId = formData.id
    const undoLogId = savedRecordId ? await newestUndoableLogId(savedRecordId) : null
    const undoEdit = savedRecordId && undoLogId
      ? () => { void handleRevertEdit(savedRecordId, undoLogId); }
      : undefined

    // SAME BEHAVIOUR AS THE TODA PAGE: when the office asked to see the
    // record after saving, open the certificate preview so it can be
    // printed or downloaded without hunting for the row again.
    if (readSavePreview()) {
      showToast(`Record updated. Date Issued: ${returnedIssue}, Valid until: ${returnedValid}, SBN: ${returnedSBN}.`, "success", undoEdit ? { undo: undoEdit } : undefined);
      const saved = refreshed.find((m) => m.sbn_no === returnedSBN)
        || refreshed.find((m) => m.id === formData.id);
      if (saved) {
        setViewMember(saved);
        setIsViewOpen(true);
      }
    } else {
      showToast(`Saved SBN: ${returnedSBN}`, "success", undoEdit ? { undo: undoEdit } : undefined);
    }
  };

  const handleDownloadWord = (member: Member) => {
    if (isDownloadingId) return;
    const filename = `${member.sbn_no}.docx`;
    
    const action = async () => {
      setIsDownloadingId(member.id);
      try {
        const response = await fetchWithAuth(`${API_URL}/franchise/download/word/${member.id}`, { method: 'POST' });
        
        if (response.ok) {
          const blob = await response.blob();
          const url = window.URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.style.display = 'none';
          a.href = url;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          
          setTimeout(() => {
            document.body.removeChild(a);
            window.URL.revokeObjectURL(url);
          }, 1000);

          setWordSuccessId(member.id);
          showToast(`${filename} downloaded successfully.`, "success");
          setTimeout(() => setWordSuccessId(null), 2000);
        } else {
          showToast(`Failed to download ${filename}.`, "error");
        }
      } catch (error) {
        console.error("Download Error", error);
        showToast(`Network error downloading ${filename}.`, "error");
      } finally {
        setIsDownloadingId(null);
      }
    };

    executeDownloadWithGuard(filename, action);
  };

  const handleNativePrint = async (member: Member) => {
    if (isGeneratingId) return;
    setIsGeneratingId(member.id);

    try {
      const response = await fetchWithAuth(`${API_URL}/franchise/generate/${member.id}`, { method: 'POST' });
      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        if (blob.type === "application/pdf") {
          const existingIframe = document.getElementById('pasada-print-frame');
          if (existingIframe) document.body.removeChild(existingIframe);
          
          const iframe = document.createElement('iframe');
          iframe.id = 'pasada-print-frame';
          iframe.style.position = 'fixed';
          iframe.style.right = '-2000px';
          iframe.style.bottom = '-2000px';
          iframe.style.width = '500px';
          iframe.style.height = '500px';
          iframe.src = url;
          
          document.body.appendChild(iframe);
          
          setTimeout(() => {
            try {
              iframe.contentWindow?.focus();
              iframe.contentWindow?.print();
            } catch (e) {
              console.error(e);
            }
            setIsGeneratingId(null);
            showToast(`Print dialog opened for ${member.sbn_no}.`, "success");
            setTimeout(() => window.URL.revokeObjectURL(url), 300000);
          }, 1500); 
        } else {
          const a = document.createElement('a');
          a.style.display = 'none';
          a.href = url;
          a.download = `${member.sbn_no}.docx`;
          document.body.appendChild(a);
          a.click();
          setIsGeneratingId(null);
          showToast(`Downloaded fallback ${member.sbn_no}.docx successfully.`, "success");
          setTimeout(() => document.body.removeChild(a), 100);
        }
      } else {
        setIsGeneratingId(null);
        showToast("Print generation failed on the server.", "error");
      }
    } catch (error) {
      console.error(error);
      setIsGeneratingId(null);
      showToast("Network error during print generation.", "error");
    }
  };

  const renderPagination = (position: 'top' | 'bottom') => (
    <div className={`flex flex-col sm:flex-row items-center justify-between px-6 py-4 bg-muted/10 border-border/60 ${position === 'top' ? 'border-b' : 'border-t'}`}>
      <div className="text-sm text-muted-foreground font-bold mb-4 sm:mb-0">
        Showing {filteredMembers.length === 0 ? 0 : ((currentPage - 1) * rowsPerPage) + 1} to {Math.min(currentPage * rowsPerPage, filteredMembers.length)} of {filteredMembers.length} records
      </div>
      <div className="flex items-center gap-6">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-muted-foreground">Rows per page:</span>
          <select
              value={rowsPerPage}
              onChange={(e) => { setRowsPerPage(Number(e.target.value)); setCurrentPage(1); }}
            className="appearance-none bg-[url('data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23888888%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpolyline%20points%3D%226%209%2012%2015%2018%209%22%3E%3C%2Fpolyline%3E%3C%2Fsvg%3E')] bg-no-repeat bg-[right_0.5rem_center] bg-[length:16px_16px] h-8 w-20 rounded-md border border-input bg-background text-foreground px-3 py-1 text-sm shadow-sm font-bold focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer pr-8"
          >
            <option value={50}>50</option>
            <option value={100}>100</option>
            <option value={250}>250</option>
            <option value={500}>500</option>
          </select>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="font-bold shadow-sm border-border/60" onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1 || isLoading}>Previous</Button>
          <Button variant="outline" size="sm" className="font-bold shadow-sm border-border/60" onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages || totalPages === 0 || isLoading}>Next</Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6 p-4 md:p-8 pt-6 animate-in fade-in duration-500 min-h-screen bg-muted/5">
      <div className="mb-6 flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div className="flex min-w-0 shrink-0 items-center gap-3">
          <Globe className="h-8 w-8 shrink-0 text-blue-600" />
          <div className="min-w-0">
            <h2 className="text-2xl font-black tracking-tight text-foreground sm:text-3xl md:text-4xl">Global Registry Search</h2>
            <p className="mt-1 text-sm text-muted-foreground md:text-base">
              Querying {members.length.toLocaleString()} total operators across all routes.
            </p>
          </div>
        </div>

        <div className="w-full xl:w-[24rem] xl:shrink-0">
          <div className="relative w-full">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchInputRef}
              type="search"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search across all TODAs..."
              title="Press / from anywhere on this page to jump here."
              aria-label="Search every record in the municipality"
              className="h-11 w-full rounded-lg border-2 border-blue-500/40 pl-9 pr-3 text-sm font-bold shadow-sm focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>
      </div>

      <Card className="shadow-sm border-border/60 rounded-2xl overflow-hidden bg-card">
        <CardHeader className="bg-muted/10 pb-5 border-b border-border/50">
          <CardTitle className="text-xl font-bold">Search Results</CardTitle>
          <CardDescription className="mt-1 font-medium">
            {filteredMembers.length} matches found globally.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {renderPagination('top')}
          <div className="overflow-x-auto min-h-[500px]">
            <Table>
              <TableHeader className="bg-muted/20 border-b border-border/60">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="font-bold text-muted-foreground w-[160px] pl-6 h-12">SBN No.</TableHead>
                  <TableHead className="font-bold text-muted-foreground w-64">Operator Profile</TableHead>
                  <TableHead className="font-bold text-muted-foreground w-32">Plate No.</TableHead>
                  <TableHead className="font-bold text-muted-foreground">Renewal Date</TableHead>
                  <TableHead className="font-bold text-muted-foreground">Status</TableHead>
                  <TableHead className="text-center font-bold text-muted-foreground w-[160px]">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableSkeleton columns={6} rows={10} />
                ) : paginatedMembers.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-[400px] text-center text-muted-foreground font-medium">
                      <div className="flex flex-col items-center justify-center">
                        {deferredSearch
                          ? <SearchX className="h-12 w-12 mb-3 opacity-20" />
                          : <Search className="h-12 w-12 mb-3 opacity-20" />}
                        {deferredSearch
                          ? "No global matches found for this search."
                          : "Type a name, SBN, plate, motor or route to search every TODA line."}
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedMembers.map((member) => {
                    const issueStr = member.issue_date ? String(member.issue_date).slice(0, 10) : "";
                    const issueYear = member.issue_date ? Number(issueStr.slice(0, 4)) || 0 : 0;
                    const rowStatus = member.status || (
                      !member.operator_name || member.operator_name.trim() === "" ? "VACANT"
                      : issueStr && issueStr > todayStr ? "FLAGGED"
                      : (member.is_active === false || issueYear <= currentYear - 2) ? "REVOKED"
                      : issueYear <= currentYear - 1 ? "FLAGGED"
                      : "ACTIVE"
                    );
                    const isVacant = rowStatus === "VACANT";
                    
                    let rowColor = "hover:bg-muted/30 transition-colors duration-200";
                    let statusBadge = <Badge variant="outline" className="bg-green-500/10 text-green-700 border-green-500/20 dark:text-green-400 font-bold tracking-wide shadow-sm"><CheckCircle className="h-3 w-3 mr-1"/> Active</Badge>;
                    
                    if (rowStatus === "VACANT") {
                      rowColor = "bg-blue-50/60 dark:bg-blue-950/20 hover:bg-blue-100/80 dark:hover:bg-blue-900/30 transition-colors duration-200";
                      statusBadge = <Badge variant="outline" className="bg-blue-500/10 text-blue-700 border-blue-500/20 dark:text-blue-400 font-bold tracking-wide shadow-sm">VACANT</Badge>;
                    } else if (rowStatus === "REVOKED") {
                      rowColor = "bg-red-50/60 dark:bg-red-950/20 hover:bg-red-100/80 dark:hover:bg-red-900/30 transition-colors duration-200";
                      statusBadge = <Badge variant="outline" className="bg-red-500/10 text-red-700 border-red-500/20 dark:text-red-400 font-bold tracking-wide shadow-sm"><XCircle className="h-3 w-3 mr-1"/> Revoked</Badge>;
                    } else if (rowStatus === "FLAGGED") {
                      rowColor = "bg-amber-50/60 dark:bg-amber-950/20 hover:bg-amber-100/80 dark:hover:bg-amber-900/30 transition-colors duration-200";
                      statusBadge = <Badge variant="outline" className="bg-amber-500/10 text-amber-700 border-amber-500/20 dark:text-amber-400 font-bold tracking-wide shadow-sm"><AlertCircle className="h-3 w-3 mr-1"/> 1-Year Non-Renewal</Badge>;
                    }

                    const isSpotlit = spotlightId === member.id;
                    return (
                      <TableRow key={member.id} className={`${rowColor} border-b border-border/40 ${isSpotlit ? "ring-2 ring-inset ring-blue-500 bg-blue-50/40 dark:bg-blue-950/30" : ""}`}>
                        <TableCell className="pl-6 font-mono font-bold text-[13px] text-foreground/90 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <span>{member.sbn_no}</span>
                            <Badge variant="outline" className="bg-blue-600 text-white border-blue-700 text-[10px] px-2 py-0 shadow-sm leading-tight h-5 uppercase">
                              {member.route}
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell className="py-3">
                          <div className="font-bold text-foreground truncate max-w-[250px]">{member.operator_name || <span className="text-blue-600 italic">VACANT SLOT</span>}</div>
                          <div className="text-xs text-muted-foreground truncate max-w-[250px] mt-0.5 font-medium">{member.make || "No Vehicle Info"}</div>
                        </TableCell>
                        <TableCell>
                          {member.plate_no ? <Badge variant="secondary" className="font-mono tracking-widest shadow-sm bg-background/60 font-bold">{member.plate_no}</Badge> : <span className="text-muted-foreground/60 italic text-xs font-bold tracking-wide px-1">NO PLATE</span>}
                        </TableCell>
                        <TableCell className="text-sm font-bold text-muted-foreground">
                          {isVacant ? "None" : formatSafeDate(member.issue_date)}
                        </TableCell>
                        <TableCell>{statusBadge}</TableCell>
                        <TableCell className="text-center">
                          <div className="flex items-center justify-center gap-1">
                            <Button variant="outline" size="icon" className="h-8 w-8 bg-background/50 hover:bg-background hover:text-blue-600 transition-all hover:scale-105 border-border/60 shadow-sm" aria-label="View Certificate Preview" data-tip-align-right data-tip="Opens the MTOP certificate preview for this operator, where you can print or download it." onClick={() => handleOpenView(member)}>
                              <Eye className="h-3.5 w-3.5 text-slate-700 dark:text-slate-200" />
                            </Button>
                            {!isViewer && (
                            <Button variant="outline" size="icon" className="h-8 w-8 bg-background/50 hover:bg-background hover:text-blue-600 transition-all hover:scale-105 border-border/60 shadow-sm" aria-label="Edit Operator" data-tip-align-right data-tip="Edit or renew this record. Editing the SBN counts as a renewal and updates the dates." onClick={() => handleOpenEdit(member)}>
                              <Edit className="h-3.5 w-3.5" />
                            </Button>
                            )}
                            <Button variant="outline" size="icon" className="h-8 w-8 bg-background/50 hover:bg-background hover:text-blue-600 transition-all hover:scale-105 border-border/60 shadow-sm" aria-label="Record History" data-tip-align-right data-tip="Every change ever recorded for this operator, with dates and who made them." onClick={() => handleOpenHistory(member)}>
                              <History className="h-3.5 w-3.5" />
                            </Button>
                            {!isViewer && (
                            <Button 
                                variant="outline" 
                                size="icon" 
                                disabled={isDeleting}
                              onClick={() => handleDeleteOne(member)}
                              className="h-8 w-8 bg-background/50 hover:bg-red-50 hover:text-red-600 hover:border-red-300 transition-all hover:scale-105 border-border/60 shadow-sm"aria-label="Delete Operator" data-tip-align-right data-tip="Asks first, and the delete can still be undone right after."
                            >
                              <Trash2 className="h-3.5 w-3.5 text-red-500" />
                            </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
          {renderPagination('bottom')}
        </CardContent>
      </Card>

      {/* VIEW DOCUMENT PREVIEW MODAL */}
      <Dialog open={isViewOpen} onOpenChange={setIsViewOpen}>
        <DialogContent className="sm:max-w-[550px] shadow-2xl rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-2xl font-bold flex items-center gap-2">
              <Shield className="h-6 w-6 text-blue-600" /> MTOP Certificate Preview
            </DialogTitle>
            <DialogDescription>
              Verify operator details before printing or downloading the MTOP form.
            </DialogDescription>
          </DialogHeader>
          
          {viewMember && (
            <div className="space-y-4 py-2">
              <div className="p-4 bg-muted/30 border border-border rounded-xl space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-muted-foreground uppercase">SBN Number</span>
                  <Badge variant="secondary" className="font-mono text-base font-bold">{viewMember.sbn_no}</Badge>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-muted-foreground uppercase">Operator Name</span>
                  <span className="font-bold text-foreground text-sm">{viewMember.operator_name || "VACANT SLOT"}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-muted-foreground uppercase">Address</span>
                  <span className="text-sm font-medium text-foreground text-right">{viewMember.address || "None"}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-muted-foreground uppercase">Route Assignment</span>
                  <Badge className="font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                    {viewMember.driving_route || viewMember.route}
                  </Badge>
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-3 p-4 bg-muted/30 border border-border rounded-xl text-sm">
                <div>
                  <p className="text-xs font-bold text-muted-foreground uppercase">Make / Brand</p>
                  <p className="font-bold mt-0.5">{viewMember.make || "None"}</p>
                </div>
                <div>
                  <p className="text-xs font-bold text-muted-foreground uppercase">Plate Number</p>
                  <p className="font-mono font-bold mt-0.5">{viewMember.plate_no || "NO PLATE"}</p>
                </div>
                <div>
                  <p className="text-xs font-bold text-muted-foreground uppercase">Motor Number</p>
                  <p className="font-mono font-bold mt-0.5">{viewMember.motor_no || "None"}</p>
                </div>
                <div>
                  <p className="text-xs font-bold text-muted-foreground uppercase">Chassis Number</p>
                  <p className="font-mono font-bold mt-0.5">{viewMember.chassis_no || "None"}</p>
                </div>
              </div>

              <div className="flex justify-between items-center px-4 py-3 bg-muted/30 border border-border rounded-xl text-xs font-bold text-muted-foreground">
                <span>Last Renewal Date: <span className="text-foreground">{formatSafeDate(viewMember.issue_date)}</span></span>
                <span>Valid Until: <span className="text-foreground">{formatSafeDate(viewMember.valid_until)}</span></span>
              </div>
            </div>
          )}

          <DialogFooter className="flex gap-2 sm:justify-end">
            {viewMember && (
              <>
                <Button 
                  variant="outline" 
                  onClick={() => handleDownloadWord(viewMember)} 
                  disabled={isDownloadingId === viewMember.id}
                  className="font-bold"
                >
                  {isDownloadingId === viewMember.id ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin text-blue-600" />
                  ) : wordSuccessId === viewMember.id ? (
                    <CheckCircle2 className="mr-2 h-4 w-4 text-emerald-500" />
                  ) : (
                    <FileText className="mr-2 h-4 w-4 text-blue-600" />
                  )}
                  Download Word File
                </Button>
                <Button onClick={() => handleNativePrint(viewMember)} disabled={isGeneratingId === viewMember.id} className="font-bold bg-blue-600 hover:bg-blue-700 text-white">
                  {isGeneratingId === viewMember.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
                  Print MTOP
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* EDIT OPERATOR DIALOG: one shared component, so a TODA line and
          Global Search cannot drift apart in fields or wording. */}
      <RecordEditDialog
        open={isEditOpen}
        onOpenChange={setIsEditOpen}
        form={formData}
        onFormChange={(patch) => setFormData(prev => ({ ...prev, ...patch }))}
        onSubmit={handleSubmitForm}
        onShowPreview={() => { if (activeMember) handleOpenView(activeMember) }}
      />

      {/* RECORD HISTORY DIALOG */}
      <Dialog open={isHistoryOpen} onOpenChange={setIsHistoryOpen}>
        <DialogContent className="sm:max-w-[650px] max-h-[85vh] overflow-hidden flex flex-col p-0 rounded-2xl shadow-2xl">
          <div className="p-6 bg-muted/30 border-b border-border/50 shrink-0">
            <DialogHeader>
              <DialogTitle className="text-2xl font-bold flex items-center gap-2"><History className="h-5 w-5 text-blue-600" /> Record History</DialogTitle>
              <DialogDescription className="mt-1">Action history for <span className="font-bold text-foreground">{activeMember?.operator_name || "VACANT"}</span></DialogDescription>
            </DialogHeader>
            {/* RESTORE VIA HISTORY: a deleted record gets its way back from
                inside its own history. Admin restores directly with a
                reason; Clerk files a ticket; an open ticket shows "pending". */}
            {restoreStatus?.is_deleted && (
              <div className="mt-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-black text-amber-800 dark:text-amber-300">This record is deleted.</p>
                  <p className="text-xs text-amber-700/80 dark:text-amber-400/80 font-medium mt-0.5">
                    {restoreStatus.restore_requested
                      ? "A restore request is already waiting for approval."
                      : "Bring it back in the registry — or ask the Admin to."}
                  </p>
                </div>
                <Button
                  size="sm"
                  disabled={restoreBusy || restoreStatus.restore_requested}
                  onClick={handleRequestRestore}
                  className="shrink-0 font-bold bg-blue-600 hover:bg-blue-700 text-white border-none shadow-sm"
                >
                  {restoreBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  {restoreStatus.restore_requested ? "Restore pending approval" : restoreStatus.current_role === "Admin" ? "Restore now" : "Request Restore"}
                </Button>
              </div>
            )}
          </div>
          <div className="p-6 overflow-y-auto custom-scrollbar">
            <div className="space-y-6">
              {historyLogs.length === 0 ? (
                <div className="py-12 text-center flex flex-col items-center justify-center opacity-50">
                  <ArchiveX className="h-10 w-10 mb-3" />
                  <p className="text-sm font-medium text-muted-foreground">No historical interactions recorded.</p>
                </div>
              ) : historyLogs.map((log) => (
                <div key={log.id} className="relative pl-6 pb-6 border-l-2 border-blue-500/30 last:border-0 last:pb-0">
                  <div className="absolute w-3.5 h-3.5 bg-blue-600 rounded-full -left-[8px] top-1 shadow-sm ring-4 ring-background" />
                  <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">{new Date(log.timestamp).toLocaleString()}</p>
                  <p className="text-sm font-bold text-foreground flex items-center gap-1.5">
                    {log.action} <span className="font-normal text-muted-foreground text-xs bg-muted px-2 py-0.5 rounded-full ml-2">by {log.clerk_name}</span>
                  </p>
                  <div className="mt-2.5 bg-muted/30 p-3 rounded-lg text-sm border border-border/40 text-foreground/80 leading-relaxed shadow-sm font-medium">
                    {log.details}
                  </div>
                  {/* UNDO PER EDIT: every entry that changed the record saved
                      its own "before" values on the server, so each one can be
                      undone on its own, same as on a TODA page. */}
                  {log.before_values && activeMember && (
                    <div className="mt-2 flex items-center justify-between gap-3">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={revertingLogId === log.id}
                        onClick={() => { void handleRevertEdit(activeMember.id, log.id); }}
                        className="h-8 text-xs font-bold border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 hover:text-amber-800 dark:hover:text-amber-200"
                      >
                        {revertingLogId === log.id ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Undo2 className="w-3.5 h-3.5 mr-1.5" />}
                        Undo this edit
                      </Button>
                      <span className="text-[11px] text-muted-foreground font-medium text-right">Puts the record back to its values before this entry.</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* DUPLICATE DOWNLOAD GUARD MODAL */}
      <Dialog open={dupModalOpen} onOpenChange={setDupModalOpen}>
        <DialogContent className="sm:max-w-[400px] shadow-2xl rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2">
              <Download className="h-5 w-5 text-orange-500" /> Re-download File?
            </DialogTitle>
            <DialogDescription className="text-sm mt-2 font-medium">
              You have already downloaded <span className="font-bold text-foreground">&ldquo;{pendingDownload?.name}&rdquo;</span> during this session. Do you want to download it again?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-4 flex gap-2">
            <Button variant="outline" onClick={() => { setDupModalOpen(false); setPendingDownload(null); }} className="font-bold">
              Cancel
            </Button>
            <Button 
              onClick={() => {
                if (pendingDownload) pendingDownload.action();
                setDupModalOpen(false);
                setPendingDownload(null);
              }} 
              className="font-bold bg-blue-600 hover:bg-blue-700 text-white"
            >
              Download Again
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CUSTOM TOAST CONTAINER */}
      {/* Toasts stay inside the window: a fixed right-6 bubble with a long
          filename used to run past the left edge of a small window. */}
      <div className="pointer-events-none fixed inset-x-3 bottom-3 z-[9999] flex flex-col gap-2 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:max-w-md">
        {toasts.map(toast => (
          <div key={toast.id} className={`pointer-events-auto flex w-full items-center gap-2 px-4 py-3 rounded-lg shadow-lg border text-sm font-bold animate-in slide-in-from-right-8 fade-in duration-300 ${toast.type === 'success' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-red-50 text-red-800 border-red-200'}`}>
            {toast.type === 'success' ? <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" /> : <XCircle className="h-5 w-5 text-red-500 shrink-0" />}
            <span className="flex-1">{toast.message}</span>
            {toast.undo && (
              <button
                onClick={() => { setToasts(prev => prev.filter(t => t.id !== toast.id)); toast.undo?.(); }}
                className="mr-1 underline underline-offset-2 hover:opacity-70 shrink-0"
              >
                Undo
              </button>
            )}
            <button onClick={() => setToasts(prev => prev.filter(t => t.id !== toast.id))} className="ml-4 opacity-50 hover:opacity-100 transition-opacity shrink-0"><X className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function SearchPage() {
  return (
    <Suspense fallback={
      <div className="space-y-6 p-4 md:p-8 pt-6">
        <PageHeaderSkeleton />
        <div className="h-[500px] animate-pulse rounded-2xl border border-border bg-muted/40" />
      </div>
    }>
      <GlobalSearchClient />
    </Suspense>
  )
}