"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { ArchiveX, AlertTriangle, Loader2, Download, Eye, FileText, Printer, ArrowUpDown, Filter, Shield, Tags, X, CheckCircle2, XCircle } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { API_URL, fetchWithAuth } from "@/lib/api";
import { loadJson } from "@/lib/load";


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
    status?: string;
}

// The archive holds two kinds of rows: a slot with no operator (VACANT) and
// an operator who stopped renewing (REVOKED). The table and the filter use the
// same rule, so a vacant row is never labelled Revoked.
type InactiveStatus = "REVOKED" | "VACANT";

const statusOf = (record: FranchiseRecord): InactiveStatus => {
    // The server already computed the status. Trust it, and keep the old rule
    // only as a fallback, so the page and the export cannot drift apart.
    if (record.status === "VACANT" || record.status === "REVOKED") return record.status;
    return !record.operator_name || record.operator_name.trim() === "" ? "VACANT" : "REVOKED";
};

// The SBN number is the group before the optional year suffix: BBS-004-22
// sorts by 004, and CO1TODA-004-22 sorts by 004 too. The old parser used the
// first number in the text and sorted CO1TODA rows by the 1 in the code.
const sbnNumber = (sbn: string | null | undefined): number => {
    const match = String(sbn || "").match(/-(\d+)(?:-\d{2})?$/);
    return match ? parseInt(match[1], 10) : 999999;
};

interface Toast {
    id: number;
    message: string;
    type: 'success' | 'error';
}

export default function InactiveLines() {
    const [records, setRecords] = useState<FranchiseRecord[]>([]);
    const [search, setSearch] = useState("");
    const [routeFilter, setRouteFilter] = useState("ALL");
    const [statusFilter, setStatusFilter] = useState("ALL");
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
    const searchInputRef = useRef<HTMLInputElement>(null);

    const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
        const id = Date.now();
        setToasts(prev => [...prev, { id, message, type }]);
        setTimeout(() => {
            setToasts(prev => prev.filter(t => t.id !== id));
        }, 4000);
    }, []);

    // A file counts as downloaded only after the action reports success, so a
    // failed export does not make the next click ask "Download again?".
    const executeDownloadWithGuard = (filename: string, action: () => Promise<boolean> | boolean) => {
        const run = async () => {
            const ok = await action();
            if (ok) setDownloadedFiles(prev => new Set(prev).add(filename));
        };
        if (downloadedFiles.has(filename)) {
            setPendingDownload({ name: filename, action: () => { void run(); } });
            setDupModalOpen(true);
        } else {
            void run();
        }
    };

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
    const filterKey = `${search}\u0000${routeFilter}\u0000${statusFilter}\u0000${sortBy}`;
    const [lastFilterKey, setLastFilterKey] = useState(filterKey);
    if (filterKey !== lastFilterKey) {
        setLastFilterKey(filterKey);
        setCurrentPage(1);
    }

    const uniqueRoutes = Array.from(new Set(records.map(r => r.route))).sort();

    const filteredRecords = records.filter(r => {
        if (routeFilter !== "ALL" && r.route !== routeFilter) return false;
        if (statusFilter !== "ALL" && statusOf(r) !== statusFilter) return false;
        const term = search.toLowerCase();
        return (
            r.operator_name?.toLowerCase().includes(term) ||
            r.sbn_no?.toLowerCase().includes(term) ||
            r.route?.toLowerCase().includes(term) ||
            r.plate_no?.toLowerCase().includes(term) ||
            r.motor_no?.toLowerCase().includes(term) ||
            r.chassis_no?.toLowerCase().includes(term) ||
            r.make?.toLowerCase().includes(term)
        );
    });

    const sortedRecords = [...filteredRecords].sort((a, b) => {
        if (sortBy === "ROUTE_ASC") {
            const cmp = (a.route || "").localeCompare(b.route || "");
            if (cmp !== 0) return cmp;
            const numA = sbnNumber(a.sbn_no);
            const numB = sbnNumber(b.sbn_no);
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
            const numA = sbnNumber(a.sbn_no);
            const numB = sbnNumber(b.sbn_no);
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

    const executeExport = async (filename: string): Promise<boolean> => {
        setIsExporting(true);
        // INACTIVE asks the backend for both archived statuses, so "All
        // Inactive" exports every row the page shows. The search term travels
        // with it, so the file matches the screen.
        const statusParam = statusFilter === "ALL" ? "INACTIVE" : statusFilter;
        const params = new URLSearchParams({ status_filter: statusParam });
        if (search.trim()) params.set("search", search.trim());
        const count = filteredRecords.length;

        try {
            const response = await fetchWithAuth(`${API_URL}/export/masterlist/${encodeURIComponent(routeFilter)}?${params.toString()}`);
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
                showToast(`${count} record(s) exported to ${filename}.`, "success");
                setTimeout(() => setExportSuccess(false), 2000);
                return true;
            }
            const err = await response.json().catch(() => ({}));
            showToast(err.detail || "Failed to export inactive records.", "error");
            return false;
        } catch {
            showToast("Network error while exporting.", "error");
            return false;
        } finally {
            setIsExporting(false);
        }
    };

    const handleExportInactive = () => {
        if (filteredRecords.length === 0) {
            showToast("Nothing to export. Change the filters or clear the search.", "error");
            return;
        }
        const year = new Date().getFullYear();
        const routePrefix = routeFilter === "ALL" ? "ALL_ROUTES" : routeFilter;
        const statusSuffix = statusFilter === "ALL"
            ? "INACTIVE"
            : statusFilter === "REVOKED" ? "2+ YEARS NON-RENEWAL" : "VACANT";
        const filename = `${routePrefix} ${year} - ${statusSuffix}.xlsx`;
        executeDownloadWithGuard(filename, () => executeExport(filename));
    };

    const handleDownloadWord = (member: FranchiseRecord) => {
        if (isDownloadingId) return;
        const filename = `${member.sbn_no}.docx`;
        
        const action = async (): Promise<boolean> => {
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
                    return true;
                }
                showToast(`Failed to download ${filename}.`, "error");
                return false;
            } catch (error) {
                console.error("Download Error", error);
                showToast("Network error while downloading Word file.", "error");
                return false;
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

    // Filters in the address bar: a refresh or a copied link keeps the route,
    // status, sort and search. Read once on mount, then replace the URL.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const route = params.get("route");
        const status = params.get("status");
        const sort = params.get("sort");
        const term = params.get("q");
        // The address bar is external state. Apply it just after the first
        // paint so the server HTML and the first client render still match.
        queueMicrotask(() => {
            if (route) setRouteFilter(route);
            if (status === "REVOKED" || status === "VACANT") setStatusFilter(status);
            if (sort) setSortBy(sort);
            if (term) setSearch(term);
        });
    }, []);

    useEffect(() => {
        const params = new URLSearchParams();
        if (routeFilter !== "ALL") params.set("route", routeFilter);
        if (statusFilter !== "ALL") params.set("status", statusFilter);
        if (sortBy !== "ROUTE_ASC") params.set("sort", sortBy);
        if (search.trim()) params.set("q", search.trim());
        const query = params.toString();
        window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    }, [routeFilter, statusFilter, sortBy, search]);

    // "/" focuses the search box and Alt+E exports, like a TODA page. The
    // effect re-binds each render so the handlers stay current.
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            const el = document.activeElement;
            const isTyping = el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.tagName === "SELECT" ||
                (el as HTMLElement)?.isContentEditable;
            const hasDialog = document.querySelector('[role="dialog"]') !== null;
            if (e.key === "/" && !isTyping && !hasDialog) {
                e.preventDefault();
                searchInputRef.current?.focus();
            }
            if (e.altKey && e.key.toLowerCase() === "e" && !hasDialog) {
                e.preventDefault();
                handleExportInactive();
            }
        };
        // Capture phase: this effect re-binds on every render, so a bubble
        // listener would sit after the app shell's own "/" handler and lose
        // the focus to the global search box. Capture always runs first, and
        // the shell's handler then sees a focused input and stands down.
        window.addEventListener("keydown", onKeyDown, true);
        return () => window.removeEventListener("keydown", onKeyDown, true);
    });

    return (
        <div className="p-6 md:p-8 animate-in fade-in duration-500 min-h-screen bg-muted/5">
            
            {/* PAGE HEADER: same shape as a TODA line page (see
                TodaClient). Title and subtitle hug the left edge, the
                filters and actions sit at the right, and the header becomes
                one row at xl (1280px), the width of the app window.
                The TODA page's Refresh DB, Batch Print and Add Operator do
                not apply to an archive. */}
            <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-6 mb-6" data-tour="tour-inactive">
                <div className="min-w-0 xl:shrink-0">
                    <div className="flex items-center gap-3">
                        <ArchiveX className="w-8 h-8 text-red-600 shrink-0" />
                        <h1 className="text-3xl font-black tracking-tight break-words xl:whitespace-nowrap">Inactive Operators</h1>
                    </div>
                    <p className="text-muted-foreground text-sm md:text-base font-bold mt-1 max-w-[24rem]">Operators not renewed for 2 or more years, plus vacant slots.</p>
                </div>

                {/* 2x2 block: Sort and Route on the top row, Status and
                    Export Excel on the bottom row. Two equal columns keep
                    the right edge of the header straight. */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full xl:w-[34rem] xl:shrink-0">
                    <div className="relative w-full">
                        <ArrowUpDown className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground pointer-events-none" />
                        <select
                            value={sortBy}
                            onChange={(e) => setSortBy(e.target.value)}
                            className="w-full appearance-none bg-[url('data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23888888%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpolyline%20points%3D%226%209%2012%2015%2018%209%22%3E%3C%2Fpolyline%3E%3C%2Fsvg%3E')] bg-no-repeat bg-[right_1rem_center] bg-[length:16px_16px] bg-background text-foreground pl-8 pr-8 h-11 rounded-lg border border-border/60 text-[13px] font-bold shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                        >
                            <option value="ROUTE_ASC">Sort: Route (A-Z)</option>
                            <option value="YEAR_NEWEST">Sort: Newest First</option>
                            <option value="YEAR_OLDEST">Sort: Oldest First</option>
                            <option value="SBN_ASC">Sort: SBN</option>
                            <option value="NAME_ASC">Sort: Name (A-Z)</option>
                        </select>
                    </div>

                    <div className="relative w-full">
                        <Filter className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground pointer-events-none" />
                        <select
                            value={routeFilter}
                            onChange={(e) => setRouteFilter(e.target.value)}
                            className="w-full appearance-none bg-[url('data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23888888%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpolyline%20points%3D%226%209%2012%2015%2018%209%22%3E%3C%2Fpolyline%3E%3C%2Fsvg%3E')] bg-no-repeat bg-[right_1rem_center] bg-[length:16px_16px] bg-background text-foreground pl-8 pr-8 h-11 rounded-lg border border-border/60 text-[13px] font-bold shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                        >
                            <option value="ALL">All Routes ({records.length})</option>
                            {uniqueRoutes.map(r => (
                                <option key={r} value={r}>{`${r} (${records.filter(x => x.route === r).length})`}</option>
                            ))}
                        </select>
                    </div>

                    {/* STATUS FILTER, same idea as a TODA page but limited to
                        the two statuses this archive can hold. */}
                    <div className="relative w-full">
                        <Tags className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground pointer-events-none" />
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="w-full appearance-none bg-[url('data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%23888888%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpolyline%20points%3D%226%209%2012%2015%2018%209%22%3E%3C%2Fpolyline%3E%3C%2Fsvg%3E')] bg-no-repeat bg-[right_1rem_center] bg-[length:16px_16px] bg-background text-foreground pl-8 pr-8 h-11 rounded-lg border border-border/60 text-[13px] font-bold shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                        >
                            <option value="ALL">{`All Inactive (${records.length})`}</option>
                            <option value="REVOKED">{`2+ Years Non-Renewal (${records.filter(x => statusOf(x) === "REVOKED").length})`}</option>
                            <option value="VACANT">{`Vacant Slots (${records.filter(x => statusOf(x) === "VACANT").length})`}</option>
                        </select>
                    </div>

                    {/* Export Excel fills the bottom right cell. The search
                        box lives in the list header below. */}
                    <div className="w-full">
                    <Button variant="outline" onClick={handleExportInactive} disabled={isExporting || filteredRecords.length === 0} className="shadow-sm hover:shadow-md transition-all duration-300 h-11 w-full rounded-lg font-bold border-border/60 bg-background text-emerald-600 px-4" data-tip-below data-tip-align-right data-tip="Downloads the inactive list as an Excel file. Only the records matching the route, status and search below are included. (Alt+E)">
                        {isExporting ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : exportSuccess ? <CheckCircle2 className="mr-2 h-5 w-5 text-emerald-500" /> : <Download className="mr-2 h-5 w-5" />}
                        Export Excel
                    </Button>
                    </div>
                </div>
            </div>

            {/* VIEW DOCUMENT PREVIEW MODAL */}
            <Dialog open={isViewOpen} onOpenChange={setIsViewOpen}>
                <DialogContent className="sm:max-w-[550px] shadow-2xl rounded-2xl">
                    <DialogHeader>
                        <DialogTitle className="text-2xl font-bold flex items-center gap-2">
                            <Shield className="h-6 w-6 text-red-600" /> {viewMember && statusOf(viewMember) === "VACANT" ? "Vacant Slot" : "Inactive Operator Profile"}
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
                                {/* A vacant slot shows the same words as the table row. */}
                                <span>Last Renewal Date: <span className="text-foreground">{statusOf(viewMember) === "VACANT" ? "Vacant slot" : formatSafeDate(viewMember.issue_date)}</span></span>
                                <Badge variant="outline" className={viewMember && statusOf(viewMember) === "VACANT" ? "text-blue-600 border-blue-300 bg-blue-50 font-bold" : "text-red-600 border-red-300 bg-red-50 font-bold"}>
                                    {viewMember && statusOf(viewMember) === "VACANT" ? "Vacant Slot" : "2+ Years Non-Renewal"}
                                </Badge>
                            </div>
                        </div>
                    )}

                    <DialogFooter className="flex gap-2 sm:justify-end">
                        {viewMember && (
                            <>
                                <Button 
                                    variant="outline" 
                                    onClick={() => handleDownloadWord(viewMember)} 
                                    disabled={isDownloadingId === viewMember.id || statusOf(viewMember) === "VACANT"}
                                    title={statusOf(viewMember) === "VACANT" ? "A vacant slot has no operator to print." : undefined}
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
                                <Button onClick={() => handleNativePrint(viewMember)} disabled={isPrinting === viewMember.id || statusOf(viewMember) === "VACANT"} title={statusOf(viewMember) === "VACANT" ? "A vacant slot has no operator to print." : undefined} className="font-bold bg-blue-600 hover:bg-blue-700 text-white">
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

            <div className="bg-card shadow-sm border border-border/60 rounded-2xl overflow-hidden">
                {/* Table header, same shape as the TODA line page: a list
                    title, the live total, and the search box on the right. */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 px-6 py-5 bg-muted/10 border-b border-border/50">
                    <div>
                        <h2 className="text-xl font-bold flex items-center gap-2">
                            <ArchiveX className="h-5 w-5 text-red-600" /> Inactive List
                        </h2>
                        <p className="text-sm text-muted-foreground font-medium mt-1">Total of {filteredRecords.length} inactive records found.</p>
                    </div>
                    <div className="relative w-full md:w-[24rem]">
                        <Input
                            ref={searchInputRef}
                            type="search"
                            placeholder="Search Operator, SBN..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="h-10 bg-muted/40 border-border/50 focus:bg-background rounded-lg shadow-sm font-medium"
                        />
                    </div>
                </div>
                {renderPagination('top')}
                <div className="overflow-x-auto min-h-[400px]">
                    {/* table-fixed lets the name column take the spare width and
                        shorten it with "..." instead of forcing the table wider
                        than the window. Widths below are the narrow-window set;
                        the xl values apply at 1280 px and wider. */}
                    <Table className="table-fixed min-w-0">
                        <TableHeader className="bg-muted/20 border-b border-border/60">
                            {/* Column widths are fixed only from xl (1280 px).
                                Below that the columns take their content width,
                                so the table fits the 1024 px minimum window
                                instead of scrolling sideways. */}
                            <TableRow className="hover:bg-transparent">
                                <TableHead className="font-bold text-muted-foreground w-[160px] xl:w-[150px] pl-6 h-12">SBN No.</TableHead>
                                <TableHead className="font-bold text-muted-foreground">Operator Name</TableHead>
                                <TableHead className="font-bold text-muted-foreground w-[104px] xl:w-[120px]">TODA Line</TableHead>
                                <TableHead className="font-bold text-muted-foreground w-[120px] xl:w-[150px] whitespace-normal xl:whitespace-nowrap leading-tight">Last Renewal Date</TableHead>
                                <TableHead className="font-bold text-muted-foreground w-[88px] xl:w-[110px]">Status</TableHead>
                                <TableHead className="text-center font-bold text-muted-foreground w-[64px] xl:w-[100px]">Actions</TableHead>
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
                                            No inactive operators match these filters. Clear the search or choose All Inactive.
                                        </div>
                                    </TableCell>
                                </TableRow>
                            ) : (
                                paginatedRecords.map((record) => (
                                    <TableRow key={record.id} className="hover:bg-muted/30 transition-colors bg-red-50/20 dark:bg-red-950/10">
                                        <TableCell className="font-mono font-bold pl-6 text-[13px] whitespace-nowrap truncate">{record.sbn_no}</TableCell>
                                        <TableCell className="font-bold">
                                            {/* Long names shorten with "..." so the Actions column
                                                stays on screen at 1280 px. The full name is in the
                                                hover title and in the view dialog. */}
                                            <span className="block truncate" title={record.operator_name || "VACANT SLOT"}>
                                                {record.operator_name || "VACANT SLOT"}
                                            </span>
                                        </TableCell>
                                        <TableCell className="whitespace-nowrap"><Badge variant="secondary" className="font-bold">{record.route}</Badge></TableCell>
                                        <TableCell className="text-sm font-bold text-muted-foreground whitespace-nowrap">
                                            {statusOf(record) === "VACANT"
                                                ? <span className="italic font-medium">Vacant slot</span>
                                                : formatSafeDate(record.issue_date)}
                                        </TableCell>
                                        <TableCell>
                                            {statusOf(record) === "VACANT" ? (
                                                <Badge variant="outline" className="bg-blue-500/10 text-blue-700 border-blue-500/20 dark:text-blue-400 font-bold shadow-sm">
                                                    Vacant
                                                </Badge>
                                            ) : (
                                                <Badge variant="outline" className="bg-red-500/10 text-red-700 border-red-500/20 dark:text-red-400 font-bold shadow-sm">
                                                    Revoked
                                                </Badge>
                                            )}
                                        </TableCell>
                                        <TableCell className="text-center pr-4">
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
            <div className="fixed bottom-24 right-6 z-[9999] flex flex-col gap-2 pointer-events-none">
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