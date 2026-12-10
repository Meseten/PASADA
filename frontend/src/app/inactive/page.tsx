"use client";

import { useEffect, useState, useCallback } from "react";
import { ArchiveX, AlertTriangle, Loader2, Download, Eye, FileText, Printer, ArrowUpDown, Filter, Shield, X, CheckCircle2, XCircle, Undo2, ChevronUp, ChevronDown } from "lucide-react";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { API_URL, fetchWithAuth } from "@/lib/api";
import { loadJson } from "@/lib/load";
import { useStoredString } from "@/lib/client-store";


interface FranchiseRecord {
    id: string;
    sbn_no: string;
    operator_name: string;
    plate_no: string;
    motor_no: string;
    chassis_no: string;
    make: string;
    address: string;
    route: string;
    issue_date: string;
    valid_until: string;
    is_active: boolean;
}

interface Toast {
    id: number;
    message: string;
    type: 'success' | 'error';
}

export default function InactiveLines() {
    const [records, setRecords] = useState<FranchiseRecord[]>([]);
    const [search, setSearch] = useState("");
    const [routeFilter, setRouteFilter] = useState("ALL");
    const [sortBy, setSortBy] = useState("ROUTE_ASC");
    const [loading, setLoading] = useState(true);
    const [isExporting, setIsExporting] = useState(false);
    const [exportSuccess, setExportSuccess] = useState(false);
    const [isDownloadingId, setIsDownloadingId] = useState<string | null>(null);
    const [wordSuccessId, setWordSuccessId] = useState<string | null>(null);
    const [isPrinting, setIsPrinting] = useState<string | null>(null);
    const [toasts, setToasts] = useState<Toast[]>([]);
    const [downloadedFiles, setDownloadedFiles] = useState<Set<string>>(new Set());
    const [dupModalOpen, setDupModalOpen] = useState(false);
    const [pendingDownload, setPendingDownload] = useState<{name: string, action: () => void} | null>(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [rowsPerPage, setRowsPerPage] = useState(50);
    const [isViewOpen, setIsViewOpen] = useState(false);
    const [viewMember, setViewMember] = useState<FranchiseRecord | null>(null);

    // DELETED RECORDS (trash bin). Every record deleted here lands in
    // /api/operators/deleted and stays recoverable until restored. This UI is
    // what used to be missing: the backend could restore records and even
    // file restore tickets, but no screen exposed either path, so a record
    // deleted yesterday (after closing the app) was unreachable from the UI.
    const [deletedRecords, setDeletedRecords] = useState<FranchiseRecord[]>([]);
    const [deletedOpen, setDeletedOpen] = useState(false);
    const [deletedLoading, setDeletedLoading] = useState(false);
    const [deletedLoaded, setDeletedLoaded] = useState(false);
    const [restoringId, setRestoringId] = useState<string | null>(null);
    const [filingRestore, setFilingRestore] = useState(false);
    const isAdmin = useStoredString(["pasada_role"], "")[0] === "Admin";

    const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
        const id = Date.now();
        setToasts(prev => [...prev, { id, message, type }]);
        setTimeout(() => {
            setToasts(prev => prev.filter(t => t.id !== id));
        }, 4000);
    }, []);

    const executeDownloadWithGuard = (filename: string, action: () => void) => {
        if (downloadedFiles.has(filename)) {
            setPendingDownload({ name: filename, action });
            setDupModalOpen(true);
        } else {
            action();
            setDownloadedFiles(prev => new Set(prev).add(filename));
        }
    };

    // A 4xx/5xx is not a network failure and stays quiet; only an unreachable
    // server is logged and reported.
    const fetchInactive = useCallback(async () => {
        const result = await loadJson<FranchiseRecord[]>(`${API_URL}/franchise/status/inactive`);
        if (result.kind === "ok") setRecords(result.data);
        else if (result.kind === "unreachable") {
            console.error("Failed to fetch inactive records", result.error);
            showToast("Failed to fetch inactive records.", "error");
        }
        setLoading(false);
    }, [showToast]);

    useEffect(() => {
        let cancelled = false;
        loadJson<FranchiseRecord[]>(`${API_URL}/franchise/status/inactive`)
            .then(result => {
                if (cancelled) return;
                if (result.kind === "ok") setRecords(result.data);
                else if (result.kind === "unreachable") {
                    console.error("Failed to fetch inactive records", result.error);
                    showToast("Failed to fetch inactive records.", "error");
                }
            })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [showToast]);

    // React's documented "adjusting state when props change" pattern: the page
    // resets to the first one while rendering after a filter change, instead of
    // in an effect that would render the old page first.
    const filterKey = `${search}\u0000${routeFilter}\u0000${sortBy}`;
    const [lastFilterKey, setLastFilterKey] = useState(filterKey);
    if (filterKey !== lastFilterKey) {
        setLastFilterKey(filterKey);
        setCurrentPage(1);
    }

    const uniqueRoutes = Array.from(new Set(records.map(r => r.route))).sort();

    const filteredRecords = records.filter(r => {
        if (routeFilter !== "ALL" && r.route !== routeFilter) return false;
        const term = search.toLowerCase();
        return (
            r.operator_name?.toLowerCase().includes(term) ||
            r.sbn_no?.toLowerCase().includes(term) ||
            r.route?.toLowerCase().includes(term) ||
            r.plate_no?.toLowerCase().includes(term)
        );
    });

    const sortedRecords = [...filteredRecords].sort((a, b) => {
        if (sortBy === "ROUTE_ASC") {
            const cmp = (a.route || "").localeCompare(b.route || "");
            if (cmp !== 0) return cmp;
            const numA = parseInt((a.sbn_no.match(/\d+/) || ["999999"])[0], 10);
            const numB = parseInt((b.sbn_no.match(/\d+/) || ["999999"])[0], 10);
            return numA - numB;
        }
        if (sortBy === "YEAR_NEWEST") {
            const dateA = a.issue_date ? new Date(a.issue_date).getTime() : 0;
            const dateB = b.issue_date ? new Date(b.issue_date).getTime() : 0;
            return dateB - dateA;
        }
        if (sortBy === "YEAR_OLDEST") {
            const dateA = a.issue_date ? new Date(a.issue_date).getTime() : 0;
            const dateB = b.issue_date ? new Date(b.issue_date).getTime() : 0;
            return dateA - dateB;
        }
        if (sortBy === "SBN_ASC") {
            const numA = parseInt((a.sbn_no.match(/\d+/) || ["999999"])[0], 10);
            const numB = parseInt((b.sbn_no.match(/\d+/) || ["999999"])[0], 10);
            return numA - numB;
        }
        if (sortBy === "NAME_ASC") {
            const nameA = a.operator_name || "zzz";
            const nameB = b.operator_name || "zzz";
            return nameA.localeCompare(nameB);
        }
        return 0;
    });

    const totalPages = Math.ceil(sortedRecords.length / rowsPerPage);
    const paginatedRecords = sortedRecords.slice((currentPage - 1) * rowsPerPage, currentPage * rowsPerPage);

    const formatSafeDate = (dateStr: string | null | undefined) => {
        if (!dateStr) return "None";
        const d = new Date(dateStr);
        return isNaN(d.getTime()) ? "Invalid Date" : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    };

    const handleOpenView = (member: FranchiseRecord) => {
        setViewMember(member);
        setIsViewOpen(true);
    };

    const fetchDeleted = useCallback(async () => {
        setDeletedLoading(true);
        try {
            const res = await fetchWithAuth(`${API_URL}/api/operators/deleted`);
            if (res.ok) setDeletedRecords(await res.json());
            else showToast("Failed to load deleted records.", "error");
        } catch {
            showToast("Network error while loading deleted records.", "error");
        } finally {
            setDeletedLoading(false);
            setDeletedLoaded(true);
        }
    }, [showToast]);

    const toggleDeleted = () => {
        const next = !deletedOpen;
        setDeletedOpen(next);
        // Fetch the trash bin the first time it is shown, not on every page
        // load — the list is usually empty and the extra request is noise.
        if (next && !deletedLoaded) fetchDeleted();
    };

    const handleRestoreOne = async (record: FranchiseRecord) => {
        setRestoringId(record.id);
        try {
            const res = await fetchWithAuth(`${API_URL}/api/operators/${encodeURIComponent(record.id)}/restore`, { method: "POST" });
            if (res.ok) {
                showToast(`Operator ${record.sbn_no} restored. It is back on its TODA page.`, "success");
                await Promise.all([fetchDeleted(), fetchInactive()]);
            } else {
                const err = await res.json().catch(() => ({}));
                showToast(err.detail || "Failed to restore this record.", "error");
            }
        } catch {
            showToast("Network error while trying to restore.", "error");
        } finally {
            setRestoringId(null);
        }
    };

    // Bring back EVERY deleted record. Single-key rule (2026-10-14): the Admin
    // executes directly and types a written reason that goes into the audit
    // log; a Clerk files a restore ticket that waits on the Admin page.
    // Both roles hit the same /api/restore-records/ticket endpoint — the
    // backend branches on the role and enforces the reason requirement.
    const handleRequestRestoreAll = async () => {
        const role = localStorage.getItem("pasada_role") || "";
        if (role === "Admin") {
            const typed = await confirmDialog({
                mode: "prompt",
                title: "Reason required",
                message: `This restores ALL ${deletedRecords.length} deleted record(s) right away, and the reason is written into the audit log.`,
                fieldNote: "Shown in Activity History next to the change.",
            });
            if (typeof typed !== "string" || !typed.trim()) return;
            setFilingRestore(true);
            try {
                const res = await fetchWithAuth(`${API_URL}/api/restore-records/ticket`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ all: true, override_reason: typed.trim() }),
                    cache: "no-store",
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                    showToast(data.message || "Restored all deleted records.", "success");
                    await Promise.all([fetchDeleted(), fetchInactive()]);
                } else {
                    showToast(data.detail || "Failed to restore the records.", "error");
                }
            } catch {
                showToast("Network error while restoring.", "error");
            } finally {
                setFilingRestore(false);
            }
            return;
        }
        const ok = await confirmDialog({
            mode: "confirm",
            title: "File restore request",
            message: `Sends the Admin a request to bring back ALL ${deletedRecords.length} deleted record(s). Nothing is restored until the Admin approves it on the Admin page.`,
            confirmLabel: "File the request",
        });
        if (!ok) return;
        setFilingRestore(true);
        try {
            const res = await fetchWithAuth(`${API_URL}/api/restore-records/ticket`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ all: true }),
                cache: "no-store",
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                showToast(data.message || "Restore request sent to the Admin for approval.", "success");
            } else {
                showToast(data.detail || "Failed to file the restore request.", "error");
            }
        } catch {
            showToast("Network error while filing the restore request.", "error");
        } finally {
            setFilingRestore(false);
        }
    };

    const executeExport = async () => {
        setIsExporting(true);
        const year = new Date().getFullYear();
        const routePrefix = routeFilter === "ALL" ? "ALL_ROUTES" : routeFilter;
        const filename = `${routePrefix} ${year} - REVOKED.xlsx`;
        
        try {
            const response = await fetchWithAuth(`${API_URL}/export/masterlist/${routeFilter}?status_filter=REVOKED`);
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
                
                setExportSuccess(true);
                showToast("Inactive masterlist exported successfully.", "success");
                setTimeout(() => setExportSuccess(false), 2000);
            } else {
                showToast("Failed to export inactive records.", "error");
            }
        } catch {
            showToast("Network error while exporting.", "error");
        } finally {
            setIsExporting(false);
        }
    };

    const handleExportInactive = () => {
        const year = new Date().getFullYear();
        const routePrefix = routeFilter === "ALL" ? "ALL_ROUTES" : routeFilter;
        const filename = `${routePrefix} ${year} - REVOKED.xlsx`;
        executeDownloadWithGuard(filename, executeExport);
    };

    const handleDownloadWord = (member: FranchiseRecord) => {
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
                showToast("Network error while downloading Word file.", "error");
            } finally {
                setIsDownloadingId(null);
            }
        };
        executeDownloadWithGuard(filename, action);
    };

    const handleNativePrint = async (member: FranchiseRecord) => {
        if (isPrinting) return;
        setIsPrinting(member.id);
        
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
                        setIsPrinting(null);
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
                    setIsPrinting(null);
                    showToast(`Downloaded ${member.sbn_no}.docx successfully.`, "success");
                    setTimeout(() => document.body.removeChild(a), 100);
                }
            } else {
                setIsPrinting(null);
                showToast("Print generation failed.", "error");
            }
        } catch (error) {
            console.error(error);
            setIsPrinting(null);
            showToast("Network error during print generation.", "error");
        }
    };

    const renderPagination = (position: 'top' | 'bottom') => (
      <div className={`flex flex-col sm:flex-row items-center justify-between px-6 py-4 bg-muted/10 border-border/60 ${position === 'top' ? 'border-b' : 'border-t'}`}>
        <div className="text-sm text-muted-foreground font-bold mb-4 sm:mb-0">
          Showing {filteredRecords.length === 0 ? 0 : ((currentPage - 1) * rowsPerPage) + 1} to {Math.min(currentPage * rowsPerPage, filteredRecords.length)} of {filteredRecords.length} records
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
            <Button variant="outline" size="sm" className="font-bold shadow-sm border-border/60" onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1 || loading}>Previous</Button>
            <Button variant="outline" size="sm" className="font-bold shadow-sm border-border/60" onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages || totalPages === 0 || loading}>Next</Button>
          </div>
        </div>
      </div>
    );

    return (
        <div className="p-6 md:p-8 animate-in fade-in duration-500 min-h-screen bg-muted/5">
            
            {/* HEADER WITH CONTROLS */}
            <div className="flex flex-col 2xl:flex-row 2xl:items-start justify-between gap-6 mb-8" data-tour="tour-inactive">
                <div className="flex items-center gap-3 min-w-0">
                    <ArchiveX className="w-8 h-8 text-red-600 shrink-0" />
                    <div className="min-w-0">
                        <h1 className="text-3xl font-black tracking-tight break-words">2+ Years Non-Renewal / Inactive</h1>
                        <p className="text-muted-foreground mt-1 font-medium">Historical archive of operators with 2 or more years of non-renewal.</p>
                    </div>
                </div>
                
                {/* Two rows by two columns, matching the Activity History page
                    exactly: top row both dropdowns (Sort / All TODA Routes),
                    bottom row Export Excel and Search. Same width, same size,
                    same placement on both pages. */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full 2xl:w-[42rem] min-w-0 md:ml-auto">
                    {/* SORT BY DROPDOWN */}
                    <div className="flex items-center gap-1.5 bg-background border border-border/60 rounded-lg px-3 h-11 shadow-sm">
                        <ArrowUpDown className="h-4 w-4 text-muted-foreground shrink-0" />
                        <select
                            value={sortBy}
                            onChange={(e) => setSortBy(e.target.value)}
                            className="bg-transparent text-sm font-bold focus:outline-none cursor-pointer text-foreground w-full min-w-0"
                        >
                            <option value="ROUTE_ASC">Sort: TODA Route (A Z)</option>
                            <option value="YEAR_NEWEST">Sort: Renewal Year (Newest)</option>
                            <option value="YEAR_OLDEST">Sort: Renewal Year (Oldest)</option>
                            <option value="SBN_ASC">Sort: SBN Number</option>
                            <option value="NAME_ASC">Sort: Operator Name (A Z)</option>
                        </select>
                    </div>

                    {/* FILTER BY TODA ROUTE */}
                    <div className="flex items-center gap-1.5 bg-background border border-border/60 rounded-lg px-3 h-11 shadow-sm">
                        <Filter className="h-4 w-4 text-muted-foreground shrink-0" />
                        <select
                            value={routeFilter}
                            onChange={(e) => setRouteFilter(e.target.value)}
                            className="bg-transparent text-sm font-bold focus:outline-none cursor-pointer text-foreground w-full min-w-0"
                        >
                            <option value="ALL">All TODA Routes</option>
                            {uniqueRoutes.map(r => (
                                <option key={r} value={r}>{r}</option>
                            ))}
                        </select>
                    </div>

                    <Button variant="outline" onClick={handleExportInactive} disabled={isExporting} className="shadow-sm hover:shadow-md transition-all duration-300 h-11 rounded-lg font-bold border-border/60 bg-background text-emerald-600 w-full" data-tip="Downloads the inactive list as an Excel file. Only the records matching the TODA route filter above are included.">
                        {isExporting ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : exportSuccess ? <CheckCircle2 className="mr-2 h-5 w-5 text-emerald-500" /> : <Download className="mr-2 h-5 w-5" />}
                        Export Excel
                    </Button>

                    <div className="relative group">
                        <Input
                            type="search"
                            placeholder="Search Operator, SBN..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="h-11 bg-card border-border/50 focus:bg-background rounded-lg shadow-sm font-medium w-full"
                        />
                    </div>
                </div>
            </div>

            {/* VIEW DOCUMENT PREVIEW MODAL */}
            <Dialog open={isViewOpen} onOpenChange={setIsViewOpen}>
                <DialogContent className="sm:max-w-[550px] shadow-2xl rounded-2xl">
                    <DialogHeader>
                        <DialogTitle className="text-2xl font-bold flex items-center gap-2">
                            <Shield className="h-6 w-6 text-red-600" /> Inactive Operator Profile
                        </DialogTitle>
                        <DialogDescription>
                            Archived municipal tricycle franchise record details.
                        </DialogDescription>
                    </DialogHeader>
                    
                    {viewMember && (
                        <div className="space-y-4 py-2">
                            <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl space-y-3">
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
                                    <span className="text-xs font-bold text-muted-foreground uppercase">TODA Route</span>
                                    <Badge className="font-bold bg-red-500 text-white">{viewMember.route}</Badge>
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
                                <Badge variant="outline" className="text-red-600 border-red-300 bg-red-50 font-bold">2+ Years Non-Renewal</Badge>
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
                                <Button onClick={() => handleNativePrint(viewMember)} disabled={isPrinting === viewMember.id} className="font-bold bg-blue-600 hover:bg-blue-700 text-white">
                                    {isPrinting === viewMember.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
                                    Print MTOP
                                </Button>
                            </>
                        )}
                    </DialogFooter>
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

            {/* DELETED RECORDS (TRASH BIN) — recover accidental deletions.
                The record banks live on /api/operators/deleted; the Admin
                restores everything directly with a written reason, a Clerk
                files one restore ticket that waits on the Admin page. */}
            <div className="bg-card shadow-sm border border-border/60 rounded-2xl overflow-hidden">
                <div className="flex flex-wrap items-center gap-2 p-4 border-b border-border/60 bg-muted/10">
                    <ArchiveX className="h-5 w-5 text-muted-foreground shrink-0" />
                    <h2 className="text-base font-black text-foreground">Deleted records</h2>
                    <Badge variant="outline" className="font-bold">{deletedRecords.length} recoverable</Badge>
                    <div className="ml-auto flex items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={handleRequestRestoreAll}
                            disabled={filingRestore || deletedLoading || deletedRecords.length === 0}
                            className="h-9 px-3 font-bold text-blue-600 border-border/60 shadow-sm"
                            data-tip={isAdmin
                                ? "Brings back every deleted record right away. You must type a reason that goes into the audit log."
                                : "Sends the Admin a request to bring back every deleted record. Nothing happens until it is approved."}
                        >
                            {filingRestore ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Undo2 className="mr-1 h-4 w-4" />}
                            {isAdmin ? "Restore all…" : "File restore request"}
                        </Button>
                        <Button variant="outline" size="sm" onClick={toggleDeleted} className="h-9 px-3 font-bold border-border/60 shrink-0">
                            {deletedOpen ? "Hide" : "Show"}
                            {deletedOpen ? <ChevronUp className="ml-1 h-4 w-4" /> : <ChevronDown className="ml-1 h-4 w-4" />}
                        </Button>
                    </div>
                </div>
                {deletedOpen && (
                    deletedLoading ? (
                        <div className="flex items-center justify-center py-10 text-muted-foreground font-medium">
                            <Loader2 className="h-5 w-5 mr-2 animate-spin" /> Loading deleted records…
                        </div>
                    ) : deletedRecords.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
                            <CheckCircle2 className="h-8 w-8 mb-2 text-emerald-500 opacity-60" />
                            <span className="font-medium">Nothing is in the trash bin. Deleted operators will appear here.</span>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <Table>
                                <TableHeader className="bg-muted/20 border-b border-border/60">
                                    <TableRow className="hover:bg-transparent">
                                        <TableHead className="font-bold text-muted-foreground w-[160px] pl-6 h-12">SBN No.</TableHead>
                                        <TableHead className="font-bold text-muted-foreground">Operator Name</TableHead>
                                        <TableHead className="font-bold text-muted-foreground">TODA Line</TableHead>
                                        <TableHead className="text-center font-bold text-muted-foreground w-[140px]">Actions</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {deletedRecords.map((record) => (
                                        <TableRow key={record.id} className="hover:bg-muted/30 transition-colors">
                                            <TableCell className="font-mono font-bold pl-6 text-[13px]">{record.sbn_no}</TableCell>
                                            <TableCell className="font-bold">{record.operator_name || "VACANT SLOT"}</TableCell>
                                            <TableCell><Badge variant="secondary" className="font-bold">{record.route}</Badge></TableCell>
                                            <TableCell className="text-center">
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => handleRestoreOne(record)}
                                                    disabled={restoringId === record.id}
                                                    className="h-8 px-3 font-bold text-blue-600 border-border/60"
                                                    data-tip="Puts this operator record back on its TODA page immediately."
                                                >
                                                    {restoringId === record.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Undo2 className="mr-1 h-4 w-4" />}
                                                    Restore
                                                </Button>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    )
                )}
            </div>

            <div className="bg-card shadow-sm border border-border/60 rounded-2xl overflow-hidden">
                {renderPagination('top')}
                <div className="overflow-x-auto min-h-[400px]">
                    <Table>
                        <TableHeader className="bg-muted/20 border-b border-border/60">
                            <TableRow className="hover:bg-transparent">
                                <TableHead className="font-bold text-muted-foreground w-[160px] pl-6 h-12">SBN No.</TableHead>
                                <TableHead className="font-bold text-muted-foreground">Operator Name</TableHead>
                                <TableHead className="font-bold text-muted-foreground">TODA Line</TableHead>
                                <TableHead className="font-bold text-muted-foreground">Last Renewal Date</TableHead>
                                <TableHead className="font-bold text-muted-foreground">Status</TableHead>
                                <TableHead className="text-center font-bold text-muted-foreground w-[160px]">Actions</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {loading ? (
                                // PULSING SKELETON LOADER
                                Array.from({ length: Math.min(rowsPerPage, 10) }).map((_, i) => (
                                <TableRow key={`skeleton-${i}`} className="animate-pulse hover:bg-transparent">
                                    <TableCell className="pl-6"><div className="h-4 w-20 bg-muted/60 rounded" /></TableCell>
                                    <TableCell><div className="h-4 w-48 bg-muted/60 rounded" /></TableCell>
                                    <TableCell><div className="h-6 w-24 bg-muted/60 rounded-md" /></TableCell>
                                    <TableCell><div className="h-4 w-24 bg-muted/60 rounded" /></TableCell>
                                    <TableCell><div className="h-6 w-24 bg-red-500/20 rounded-full" /></TableCell>
                                    <TableCell>
                                    <div className="flex justify-center">
                                        <div className="h-8 w-8 bg-muted/60 rounded-md" />
                                    </div>
                                    </TableCell>
                                </TableRow>
                                ))
                            ) : paginatedRecords.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={6} className="h-64 text-center text-muted-foreground font-medium">
                                        <div className="flex flex-col items-center justify-center">
                                            <AlertTriangle className="h-10 w-10 mb-3 opacity-20" />
                                            No inactive operators found in the archive.
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ) : (
                                paginatedRecords.map((record) => (
                                    <TableRow key={record.id} className="hover:bg-muted/30 transition-colors bg-red-50/20 dark:bg-red-950/10">
                                        <TableCell className="font-mono font-bold pl-6 text-[13px]">{record.sbn_no}</TableCell>
                                        <TableCell className="font-bold">{record.operator_name || "VACANT SLOT"}</TableCell>
                                        <TableCell><Badge variant="secondary" className="font-bold">{record.route}</Badge></TableCell>
                                        <TableCell className="text-sm font-bold text-muted-foreground">
                                            {formatSafeDate(record.issue_date)}
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant="outline" className="bg-red-500/10 text-red-700 border-red-500/20 dark:text-red-400 font-bold shadow-sm">
                                                Revoked
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="text-center">
                                            <div className="flex items-center justify-center gap-1">
                                                <Button variant="outline" size="icon" className="h-8 w-8 bg-background/50 hover:bg-background hover:text-blue-600 transition-all hover:scale-105 border-border/60 shadow-sm" aria-label="View Certificate Preview" title="View Certificate Preview" data-tip-align-right data-tip="Opens this archived record's MTOP certificate preview. You can still print the certificate for a revoked operator from here." onClick={() => handleOpenView(record)}>
                                                    <Eye className="h-3.5 w-3.5 text-slate-700 dark:text-slate-200" />
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>
                {renderPagination('bottom')}
            </div>

            {/* CUSTOM TOAST CONTAINER */}
            <div className="fixed bottom-6 right-6 z-[9999] flex flex-col gap-2 pointer-events-none">
                {toasts.map(toast => (
                    <div key={toast.id} className={`pointer-events-auto flex items-center gap-2 px-4 py-3 rounded-lg shadow-lg border text-sm font-bold animate-in slide-in-from-right-8 fade-in duration-300 ${toast.type === 'success' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-red-50 text-red-800 border-red-200'}`}>
                        {toast.type === 'success' ? <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" /> : <XCircle className="h-5 w-5 text-red-500 shrink-0" />}
                        <span className="flex-1">{toast.message}</span>
                        <button onClick={() => setToasts(prev => prev.filter(t => t.id !== toast.id))} className="ml-4 opacity-50 hover:opacity-100 transition-opacity shrink-0"><X className="h-4 w-4" /></button>
                    </div>
                ))}
            </div>
        </div>
    );
}