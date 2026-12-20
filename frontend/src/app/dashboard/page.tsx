"use client";

import { useEffect, useState, useCallback } from "react";
import { Database, Users, AlertTriangle, ArchiveX, Activity, Calendar, MapPin, Settings2, Loader2, FileText, CheckCircle2, X, XCircle, Printer, Download } from "lucide-react";
import { LineChart, Line, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { API_URL, fetchWithAuth } from "@/lib/api";
import { loadJson } from "@/lib/load";
import { useMounted, useStoredString } from "@/lib/client-store";
import { BACKUP_SNOOZE_DAYS, backupSucceeded, createBackupDismissal, isBackupReminderDismissed } from "@/lib/backup-reminder";

const COLORS = ['#10b981', '#f59e0b', '#ef4444'];


interface GlobalStats {
    total_system_capacity: number;
    vacant_slots: number;
    daily_apps: number;
    weekly_apps: number;
    monthly_apps: number;
    yearly_apps: number;
    flagged_pending: number;
    route_breakdown: { route: string; total: number; active: number; count: number }[];
    daily_trend: { name: string; val: number }[];
    weekly_trend: { name: string; val: number }[];
    monthly_trend: { name: string; val: number }[];
}

interface Toast {
    id: number;
    message: string;
    type: 'success' | 'error';
}

interface FeatureImportance {
    factor: string;
    weight: number;
}

interface Prediction {
    forecast_period: string;
    expected_renewals: number | string;
    model_confidence: string;
    plausibility: string;
    plausibility_note: string;
    feature_importances: FeatureImportance[];
    clustered?: boolean;
    silhouette: number;
    davies_bouldin: number | string;
    calinski_harabasz: number;
}

interface SummaryRow {
    route: string;
    total: number | string;
    renewed: number | string;
}

interface SummaryData {
    year?: number | string;
    as_of_date: string;
    rows: SummaryRow[];
    grand_total: number | string;
    grand_renewed: number | string;
}

export default function Dashboard() {
    const chartsReady = useMounted();
    const [stats, setStats] = useState<GlobalStats | null>(null);
    const [activePrediction, setActivePrediction] = useState("");
    const [predictionData, setPredictionData] = useState<Prediction | null>(null);
    const [routeInfo, setRouteInfo] = useState<{ daily_boardings: number | null; road_length_km: number | null } | null>(null);
    const [boardings, setBoardings] = useState("");
    const [roadLength, setRoadLength] = useState("");
    const [isUpdatingRoute, setIsUpdatingRoute] = useState(false);
    const [toasts, setToasts] = useState<Toast[]>([]);

    // PREVIEW MODAL STATE
    const [isSummaryOpen, setIsSummaryOpen] = useState(false);
    const [summaryData, setSummaryData] = useState<SummaryData | null>(null);
    const [isSummaryLoading, setIsSummaryLoading] = useState(false);
    const [isDownloadingSummary, setIsDownloadingSummary] = useState(false);
    const [isPrintingSummary, setIsPrintingSummary] = useState(false);
    const [summaryWordSuccess, setSummaryWordSuccess] = useState(false);
    const [isDownloadingMasterlist, setIsDownloadingMasterlist] = useState(false);
    // Backup health: a registry whose only copies live on this PC is one
    // lightning strike away from being gone, so a stale backup is shown here
    // where the office actually looks every morning. A dismissal is stored
    // against the newest backup file so it survives navigation and restarts.
    // "No backup yet" is only snoozed, because hiding that warning forever
    // would leave the office with no off-machine copy at all.
    type BackupStatus = { age_hours: number | null; latest_file: string | null; stale: boolean };
    const [backupStatus, setBackupStatus] = useState<BackupStatus | null>(null);
    const [backupDismissal, setBackupDismissal] = useStoredString(["pasada_backup_banner_dismissed"], "");
    const backupEpisode = backupStatus?.latest_file ?? "none";
    const backupDismissed = isBackupReminderDismissed(backupDismissal, backupEpisode);

    useEffect(() => {
        let alive = true;
        fetchWithAuth(`${API_URL}/backup/status`)
            .then(async (res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (!alive || !data) return;
                const latestFile = data.latest_file ?? null;
                const stale = Boolean(data.stale);
                setBackupStatus({
                    age_hours: data.age_hours ?? null,
                    latest_file: latestFile,
                    stale,
                });
                // A real, current backup settles the warning. Do not let an
                // old dismissal suppress the next time it goes stale.
                if (backupSucceeded(latestFile, stale)) setBackupDismissal("");
            })
            .catch(() => { /* the banner stays hidden rather than guess */ });
        return () => { alive = false; };
    }, [setBackupDismissal]);

    const [downloadedFiles, setDownloadedFiles] = useState<Set<string>>(new Set());
    const [dupModalOpen, setDupModalOpen] = useState(false);
    const [pendingDownload, setPendingDownload] = useState<{name: string, action: () => void} | null>(null);

    // SYNC HEALTH BANNER: the moment the dashboard opens (backend already
    // reports ready before this route loads), one live check runs against
    // every visible peer. A failing trusted computer shows a banner with the
    // exact reason and auto-retries every 5 minutes; a healthy cluster stays
    // silent — no green noise for the routine case.
    type SyncDiagResult = { peer: string; name?: string | null; ok: boolean; reason?: string | null; detail?: string };
    type SyncDiag = { results: SyncDiagResult[]; checked_at?: string };
    const [syncDiag, setSyncDiag] = useState<SyncDiag | null>(null);
    const isSyncAdmin = useStoredString(["pasada_role"], "Clerk")[0] === "Admin";
    const [syncBannerDismissed, setSyncBannerDismissed] = useState(false);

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
        }
    };

    useEffect(() => {
        const fetchStats = async () => {
            try {
                const res = await fetchWithAuth(`${API_URL}/stats/global`);
                if (res.ok) {
                    const data = await res.json();
                    // Prevent needless component re-renders if stats are identical
                    setStats(prev => JSON.stringify(prev) === JSON.stringify(data) ? prev : data);
                    setActivePrediction((prev) => {
                        if (prev === "" && data.route_breakdown.length > 0) {
                            return data.route_breakdown[0].route;
                        }
                        return prev;
                    });
                }
            } catch (e) {
                console.error("Dashboard failed to fetch stats", e);
            }
        };
        
        fetchStats();
        const interval = setInterval(fetchStats, 15000);
        return () => clearInterval(interval);
    }, []);

    useEffect(() => {
        if (!isSyncAdmin) return;
        let alive = true;
        const runCheck = async () => {
            try {
                const res = await fetchWithAuth(`${API_URL}/system/sync-diagnostics`, { method: "POST" });
                if (alive && res.ok) setSyncDiag(await res.json());
            } catch {
                /* a failed probe leaves the previous result (or none) shown */
            }
        };
        // Initial run right after mount; then re-check every 5 minutes so the
        // banner self-heals (disappears) the moment the peer recovers.
        void runCheck();
        const timer = setInterval(() => { void runCheck(); }, 5 * 60 * 1000);
        return () => { alive = false; clearInterval(timer); };
    }, [isSyncAdmin]);

    const failingPeers = (syncDiag?.results ?? []).filter(r => r.peer !== "this computer" && !r.ok);

    useEffect(() => {
        if (!activePrediction) return;
        let cancelled = false;
        // The estimate endpoint answers a one-item list. A refusal leaves the
        // estimate already on screen alone; only an unreachable server clears it.
        loadJson<Prediction[]>(`${API_URL}/predict/${activePrediction}`).then(result => {
            if (cancelled) return;
            if (result.kind === "refused") return;
            if (result.kind === "unreachable") { setPredictionData(null); return; }
            setPredictionData(result.data.length > 0 ? result.data[0] : null);
        });
        return () => { cancelled = true; };
    }, [activePrediction]);

    // ROUTE INFO PREFILL: the Population and Road inputs show the numbers
    // already saved for this route instead of empty "e.g. 5000" hints, so the
    // office always sees what is in the database before editing it. Values
    // come from their own endpoint; blank means never set (the ML engine's
    // 5000 / 5.0 are internal defaults, not saved values).
    useEffect(() => {
        if (!activePrediction) return;
        let cancelled = false;
        fetchWithAuth(`${API_URL}/route_data/${activePrediction}`)
            .then(res => (res.ok ? res.json() : null))
            .then(data => {
                if (cancelled || !data) return;
                setBoardings(data.daily_boardings != null ? String(data.daily_boardings) : "");
                setRoadLength(data.road_length_km != null ? String(data.road_length_km) : "");
                setRouteInfo(data.exists ? data : null);
            })
            .catch(() => {});
        return () => { cancelled = true };
    }, [activePrediction]);

    const handleUpdateRouteData = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!boardings || !roadLength) return;
        
        setIsUpdatingRoute(true);
        try {
            const res = await fetchWithAuth(`${API_URL}/route_data/${activePrediction}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    daily_boardings: parseInt(boardings),
                    road_length_km: parseFloat(roadLength)
                })
            });
            if (res.ok) {
                const refreshed = await loadJson<Prediction[]>(`${API_URL}/predict/${activePrediction}`);
                if (refreshed.kind === "ok") setPredictionData(refreshed.data.length > 0 ? refreshed.data[0] : null);
                // Re-pull the saved values so the inputs show exactly what
                // the database now holds (normalized, e.g. 5.50 -> 5.5).
                try {
                    const again = await fetchWithAuth(`${API_URL}/route_data/${activePrediction}`);
                    if (again.ok) {
                        const data = await again.json();
                        setBoardings(data.daily_boardings != null ? String(data.daily_boardings) : "");
                        setRoadLength(data.road_length_km != null ? String(data.road_length_km) : "");
                        setRouteInfo(data.exists ? data : null);
                    }
                } catch {}
            }
        } catch (err) {
            console.error(err);
        } finally {
            setIsUpdatingRoute(false);
        }
    };

    const handleOpenSummaryPreview = async () => {
        setIsSummaryOpen(true);
        setIsSummaryLoading(true);
        try {
            const res = await fetchWithAuth(`${API_URL}/api/toda-summary`);
            if (res.ok) {
                setSummaryData(await res.json());
            } else {
                showToast("Failed to load summary data.", "error");
            }
        } catch {
            showToast("Network error while loading summary.", "error");
        } finally {
            setIsSummaryLoading(false);
        }
    };

    const handleDownloadSummaryWord = async () => {
        if (isDownloadingSummary || !summaryData) return;
        const filename = `TOTAL RENEWAL ${summaryData?.year || new Date().getFullYear()}.docx`;
        
        const action = async () => {
            setIsDownloadingSummary(true);
            try {
                const response = await fetchWithAuth(`${API_URL}/toda-summary/download/word`, { method: 'POST' });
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
                        a.remove();
                        window.URL.revokeObjectURL(url);
                    }, 1000);
                    
                    setDownloadedFiles(prev => new Set(prev).add(filename));
                    setSummaryWordSuccess(true);
                    showToast(`${filename} downloaded successfully.`, "success");
                    setTimeout(() => setSummaryWordSuccess(false), 2000);
                } else {
                    showToast("Failed to download Word document.", "error");
                }
            } catch {
                showToast("Network error during download.", "error");
            } finally {
                setIsDownloadingSummary(false);
            }
        };
        executeDownloadWithGuard(filename, action);
    };

    // ALL-ROUTES MASTERLIST: one workbook, one sheet per TODA line, same
    // columns as the per-route export. Read-only, so the Viewer PC can print it.
    const handleDownloadAllMasterlist = async () => {
        if (isDownloadingMasterlist) return;
        setIsDownloadingMasterlist(true);
        try {
            const res = await fetchWithAuth(`${API_URL}/export/masterlist-all`);
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                showToast(err.detail || "Masterlist export failed.", "error");
                return;
            }
            const blob = await res.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `MASTERLIST ALL ROUTES ${new Date().getFullYear()}.xlsx`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => window.URL.revokeObjectURL(url), 2000);
            showToast("Masterlist downloaded: one sheet per TODA line.", "success");
        } catch {
            showToast("Network error while exporting the masterlist.", "error");
        } finally {
            setIsDownloadingMasterlist(false);
        }
    };

    const handlePrintSummaryPDF = async () => {
        if (isPrintingSummary || !summaryData) return;
        setIsPrintingSummary(true);
        
        try {
            const response = await fetchWithAuth(`${API_URL}/toda-summary/generate`, { method: 'POST' });
            if (response.ok) {
                const blob = await response.blob();
                const url = window.URL.createObjectURL(blob);
                
                if (blob.type === "application/pdf") {
                    const existingIframe = document.getElementById('pasada-print-frame');
                    if (existingIframe) existingIframe.remove();
                    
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
                        setIsPrintingSummary(false);
                        showToast(`Print dialog opened for TODA Summary.`, "success");
                        setTimeout(() => window.URL.revokeObjectURL(url), 300000);
                    }, 1500); 
                } else {
                    const a = document.createElement('a');
                    a.style.display = 'none';
                    a.href = url;
                    a.download = `TOTAL RENEWAL ${summaryData?.year || new Date().getFullYear()}.docx`;
                    document.body.appendChild(a);
                    a.click();
                    setIsPrintingSummary(false);
                    showToast(`Downloaded fallback Word doc successfully.`, "success");
                    setTimeout(() => a.remove(), 100);
                }
            } else {
                setIsPrintingSummary(false);
                showToast("Print generation failed.", "error");
            }
        } catch {
            setIsPrintingSummary(false);
            showToast("Network error during print generation.", "error");
        }
    };

    if (!stats) {
        return (
            <div className="space-y-4 p-4 md:p-6 animate-in fade-in duration-500 bg-background min-h-screen">
                <header className="mb-4 space-y-2">
                    <div className="h-8 w-64 bg-muted/60 rounded-md animate-pulse"></div>
                    <div className="h-4 w-96 bg-muted/60 rounded-md animate-pulse"></div>
                </header>
                
                {/* Skeleton KPI Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                    {Array.from({ length: 4 }).map((_, i) => (
                        <div key={i} className="bg-card border border-border p-4 rounded-xl shadow-sm h-[104px] flex flex-col justify-between animate-pulse">
                            <div className="flex justify-between items-center">
                                <div className="h-3 w-32 bg-muted/60 rounded"></div>
                                <div className="h-4 w-4 bg-muted/60 rounded"></div>
                            </div>
                            <div>
                                <div className="h-8 w-16 bg-muted/60 rounded mb-1.5"></div>
                                <div className="h-2 w-40 bg-muted/60 rounded"></div>
                            </div>
                        </div>
                    ))}
                </div>
                
                {/* Skeleton Mini Charts */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {Array.from({ length: 3 }).map((_, i) => (
                        <div key={i} className="bg-card border border-border p-4 rounded-xl shadow-sm h-28 flex flex-col justify-between animate-pulse">
                            <div className="flex justify-between items-start">
                                <div className="h-3 w-24 bg-muted/60 rounded"></div>
                                <div className="h-3 w-3 bg-muted/60 rounded"></div>
                            </div>
                            <div className="flex items-end justify-between">
                                <div className="h-8 w-12 bg-muted/60 rounded"></div>
                                <div className="h-10 w-24 bg-muted/60 rounded"></div>
                            </div>
                        </div>
                    ))}
                </div>
                
                {/* Skeleton Bottom Grids */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch h-[420px]">
                    <div className="lg:col-span-1 bg-card border border-border rounded-xl animate-pulse"></div>
                    <div className="lg:col-span-2 bg-card border border-border rounded-xl animate-pulse"></div>
                </div>
            </div>
        );
    }

    const compliantCount = stats.total_system_capacity - stats.vacant_slots - stats.flagged_pending;
    
    const pieData = [
        { name: 'Active Operators', short: 'Active', value: Math.max(0, compliantCount) },
        { name: '1-Year Non-Renewal', short: '1-Year', value: stats.flagged_pending },
        { name: '2+ Years Non-Renewal / Vacant', short: '2+ Years', value: stats.vacant_slots },
    ];
    const pieTotal = pieData.reduce((sum, item) => sum + item.value, 0);
    const pieLegend = pieData.map(item => ({
        ...item,
        percent: pieTotal > 0 ? Math.round((item.value / pieTotal) * 100) : 0,
    }));

    const activeRoutes = stats.route_breakdown.map(r => r.route);

    const statusText = predictionData?.forecast_period || "";
    let clusterColor = "bg-blue-50/50 border-blue-500/20 text-blue-600 dark:bg-blue-950/20";
    let textColor = "text-blue-600";
    
    if (statusText.includes("GREEN")) {
        clusterColor = "bg-emerald-50/50 border-emerald-500/30 text-emerald-700 dark:bg-emerald-950/20";
        textColor = "text-emerald-600";
    } else if (statusText.includes("YELLOW")) {
        clusterColor = "bg-amber-50/50 border-amber-500/30 text-amber-700 dark:bg-amber-950/20";
        textColor = "text-amber-600";
    } else if (statusText.includes("RED")) {
        clusterColor = "bg-red-50/50 border-red-500/30 text-red-700 dark:bg-red-950/20";
        textColor = "text-red-600";
    }

    return (
        <div className="space-y-4 p-4 md:p-6 animate-in fade-in duration-500 bg-background min-h-screen">
            
            {/* SYNC HEALTH BANNER: shown only when a live auto-check against a
                trusted computer FAILED (auto-retries every 5 minutes so it
                clears itself on recovery). Healthy clusters stay silent. */}
            {isSyncAdmin && !syncBannerDismissed && failingPeers.length > 0 && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex items-start gap-3" role="alert">
                    <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                        <p className="font-bold text-amber-700 dark:text-amber-400 text-sm">
                            Sharing problem detected ({failingPeers.length === 1 ? "1 computer" : `${failingPeers.length} computers`})
                        </p>
                        {failingPeers.map(r => (
                            <p key={r.peer} className="text-xs text-amber-700/90 dark:text-amber-400/90 mt-1">
                                <span className="font-bold">{r.name || r.peer}</span> — {r.reason}{r.detail ? `: ${r.detail}` : ""}
                            </p>
                        ))}
                        <p className="text-[11px] text-muted-foreground mt-2">
                            Fix: restart PASADA on both computers (they re-pair on their own). If it still fails after a restart, the Admin Console {'>'} Technical has manual key recovery. Rechecking automatically every 5 minutes.
                        </p>
                    </div>
                    <button onClick={() => setSyncBannerDismissed(true)} aria-label="Dismiss sharing problem banner" className="text-amber-600 hover:text-amber-800 shrink-0">
                        <X className="h-4 w-4" />
                    </button>
                </div>
            )}
            {/* TODA SUMMARY PREVIEW MODAL */}
            {backupStatus?.stale && !backupDismissed && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex items-start gap-3" role="alert">
                    <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                        <p className="font-bold text-amber-700 dark:text-amber-400 text-sm">
                            {backupStatus.age_hours === null
                                ? "This computer has no registry backup yet"
                                : `The last registry backup is ${Math.round(backupStatus.age_hours / 24)} day(s) old`}
                        </p>
                        <p className="text-xs text-amber-700/90 dark:text-amber-400/90 mt-1">
                            If this computer fails, everything in PASADA goes with it. Open Settings, then Backup, and download a copy to a USB drive kept outside the office.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            setBackupDismissal(createBackupDismissal(backupEpisode));
                            showToast(
                                backupEpisode === "none"
                                    ? `Backup reminder snoozed for ${BACKUP_SNOOZE_DAYS} days`
                                    : "Backup reminder hidden until the next backup is overdue",
                                "success",
                            );
                        }}
                        aria-label="Dismiss backup warning"
                        title="Dismiss"
                        className="shrink-0 rounded-lg p-1.5 -m-1 text-amber-700 hover:bg-amber-500/20 hover:text-amber-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:text-amber-400 dark:hover:text-amber-200"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>
            )}

            <Dialog open={isSummaryOpen} onOpenChange={setIsSummaryOpen}>
                <DialogContent className="sm:max-w-[700px] shadow-2xl rounded-2xl max-h-[85vh] overflow-hidden flex flex-col">
                    <DialogHeader className="shrink-0">
                        <DialogTitle className="text-2xl font-bold flex items-center gap-2">
                            <FileText className="h-6 w-6 text-blue-600" /> TODA Renewal Summary Preview
                        </DialogTitle>
                        <DialogDescription>
                            Verify route counts before printing or downloading the official summary document.
                        </DialogDescription>
                    </DialogHeader>
                    
                    <div className="flex-1 overflow-y-auto py-4 custom-scrollbar">
                        {isSummaryLoading ? (
                            <div className="flex flex-col items-center justify-center h-48 space-y-4">
                                <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
                                <p className="text-sm font-bold text-muted-foreground animate-pulse">Calculating route totals...</p>
                            </div>
                        ) : summaryData ? (
                            <div className="space-y-4">
                                <div className="border rounded-xl overflow-hidden shadow-sm">
                                    {/* Fixed layout + normal wrapping: the shadcn Table container
                                        is overflow-x-auto with nowrap cells, which made this preview
                                        scroll sideways on narrow windows. Locking column widths and
                                        allowing wraps keeps the whole table visible with no h-scroll. */}
                                    <Table className="[&_[data-slot=table]]:table-fixed [&_th]:whitespace-normal [&_td]:whitespace-normal [&_td]:[overflow-wrap:anywhere]">
                                        <TableHeader className="bg-muted/30">
                                            <TableRow>
                                                <TableHead className="font-bold w-12">#</TableHead>
                                                <TableHead className="font-bold uppercase w-[36%]">TODA</TableHead>
                                                <TableHead className="font-bold text-center uppercase w-[27%]">MEMBER PER TODA</TableHead>
                                                <TableHead className="font-bold text-center text-emerald-600 uppercase w-[27%]">
                                                    RENEWAL AS OF <br /> {summaryData.as_of_date}
                                                </TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {summaryData.rows.map((row: SummaryRow, i: number) => (
                                                <TableRow key={row.route}>
                                                    <TableCell className="font-medium text-muted-foreground">{i + 1}</TableCell>
                                                    <TableCell className="font-bold">{row.route}</TableCell>
                                                    <TableCell className="font-mono text-center text-[15px]">{row.total}</TableCell>
                                                    <TableCell className="font-mono text-center font-bold text-emerald-600 text-[15px]">{row.renewed}</TableCell>
                                                </TableRow>
                                            ))}
                                            <TableRow className="bg-muted/30 hover:bg-muted/30">
                                                <TableCell colSpan={2} className="font-black text-right pr-6 uppercase">TOTAL</TableCell>
                                                <TableCell className="font-black font-mono text-center text-lg">{summaryData.grand_total}</TableCell>
                                                <TableCell className="font-black font-mono text-center text-lg text-emerald-600">{summaryData.grand_renewed}</TableCell>
                                            </TableRow>
                                        </TableBody>
                                    </Table>
                                </div>
                            </div>
                        ) : (
                            <div className="flex flex-col items-center justify-center h-48 text-muted-foreground">
                                <AlertTriangle className="w-8 h-8 mb-2 opacity-50" />
                                <p className="font-medium">Failed to load preview data.</p>
                            </div>
                        )}
                    </div>

                    <DialogFooter className="shrink-0 pt-4 border-t">
                        {summaryData && (
                            <>
                                <Button 
                                    variant="outline" 
                                    onClick={handleDownloadSummaryWord} 
                                    disabled={isDownloadingSummary}
                                    className="font-bold"
                                >
                                    {isDownloadingSummary ? (
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin text-blue-600" />
                                    ) : summaryWordSuccess ? (
                                        <CheckCircle2 className="mr-2 h-4 w-4 text-emerald-500" />
                                    ) : (
                                        <FileText className="mr-2 h-4 w-4 text-blue-600" />
                                    )}
                                    Download Word File
                                </Button>
                                <Button onClick={handlePrintSummaryPDF} disabled={isPrintingSummary} className="font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-md">
                                    {isPrintingSummary ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
                                    Print PDF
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

            <header className="mb-4">
                <h1 className="text-2xl md:text-3xl font-black tracking-tight text-foreground">
                    Franchise Registry Dashboard
                </h1>
                <p className="text-muted-foreground mt-0.5 text-sm font-medium">
                    Overview of municipal tricycle operators and route counts.
                </p>
            </header>
            
            {/* KPI SUMMARY CARDS */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4" data-tour="dashboard-stats">
                <div className="bg-card border-l-4 border-l-slate-700 border border-border p-4 rounded-xl shadow-sm flex flex-col justify-between" data-tip="Every franchise slot on every route, filled or vacant.">
                    <div className="flex justify-between items-center mb-2">
                        <p className="text-xs font-bold text-muted-foreground">Total Registered Operators</p>
                        <Database className="text-slate-400" size={16} />
                    </div>
                    <div>
                        <h3 className="text-2xl font-black text-slate-800 dark:text-slate-100">
                            {stats.total_system_capacity}
                        </h3>
                        <p className="text-[10px] font-semibold text-muted-foreground mt-0.5">
                            Total operators across {stats.route_breakdown.length} routes
                        </p>
                    </div>
                </div>
                <div className="bg-card border-l-4 border-l-emerald-500 border border-border p-4 rounded-xl shadow-sm flex flex-col justify-between" data-tip="Operators who renewed for the current year. Their certificates are valid until December 31.">
                    <div className="flex justify-between items-center mb-2">
                        <p className="text-xs font-bold text-emerald-600">Active Operators</p>
                        <Users className="text-emerald-500/50" size={16} />
                    </div>
                    <div>
                        <h3 className="text-2xl font-black text-emerald-600">
                            {Math.max(0, compliantCount)}
                        </h3>
                        <p className="text-[10px] font-semibold text-emerald-600/70 mt-0.5">
                            Current year active renewals
                        </p>
                    </div>
                </div>
                <div className="bg-card border-l-4 border-l-amber-500 border border-border p-4 rounded-xl shadow-sm flex flex-col justify-between" data-tip="Did not renew last year. They keep the slot but must renew this year to stay active.">
                    <div className="flex justify-between items-center mb-2">
                        <p className="text-xs font-bold text-amber-600">1-Year Non-Renewal</p>
                        <AlertTriangle className="text-amber-500/50" size={16} />
                    </div>
                    <div>
                        <h3 className="text-2xl font-black text-amber-600">
                            {stats.flagged_pending}
                        </h3>
                        <p className="text-[10px] font-semibold text-amber-600/70 mt-0.5">
                            Pending renewal from last year
                        </p>
                    </div>
                </div>
                <div className="bg-card border-l-4 border-l-red-500 border border-border p-4 rounded-xl shadow-sm flex flex-col justify-between" data-tip="Slots with no operator, or whose franchise was revoked after 2+ years without renewal. These can be reassigned.">
                    <div className="flex justify-between items-center mb-2">
                        <p className="text-xs font-bold text-red-600">2+ Years Non-Renewal / Vacant</p>
                        <ArchiveX className="text-red-500/50" size={16} />
                    </div>
                    <div>
                        <h3 className="text-2xl font-black text-red-600">
                            {stats.vacant_slots}
                        </h3>
                        <p className="text-[10px] font-semibold text-red-600/70 mt-0.5">
                            Revoked or unassigned slots
                        </p>
                    </div>
                </div>
            </div>
            
            {/* TIME-SERIES VOLUME CHARTS */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-card border border-border p-4 rounded-xl shadow-sm flex flex-col justify-between" data-tip="Issuances and renewals recorded today. The line shows how the all-time totals spread across the days of the week.">
                    <div className="flex justify-between items-start mb-2">
                        <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest">Daily Volume</p>
                        <Activity className="text-blue-500" size={14} />
                    </div>
                    <div className="flex items-end justify-between">
                        <h3 className="text-3xl font-black">{stats.daily_apps}</h3>
                        <div className="w-24 h-10">
                            {chartsReady && (
                            <ResponsiveContainer width="100%" height="100%">
                                <LineChart data={stats.daily_trend}>
                                    <XAxis dataKey="name" hide />
                                    <Tooltip
                                        labelFormatter={(label) => `${label}`}
                                        formatter={(value) => [value, ""]}
                                        separator=""
                                        contentStyle={{ fontSize: '10px', borderRadius: '4px', padding: '2px 6px', fontWeight: 'bold', backgroundColor: '#1e293b', color: '#f8fafc', border: 'none' }}
                                        itemStyle={{ color: '#60a5fa' }}
                                        cursor={{ stroke: 'rgba(59, 130, 246, 0.2)' }}
                                    />
                                    <Line type="monotone" dataKey="val" stroke="#3b82f6" strokeWidth={2} dot={{ r: 2, fill: "#3b82f6" }} />
                                </LineChart>
                            </ResponsiveContainer>
                            )}
                        </div>
                    </div>
                </div>
                <div className="bg-card border border-border p-4 rounded-xl shadow-sm flex flex-col justify-between" data-tip="Issuances and renewals since Monday of this week. The line shows the last 5 weeks.">
                    <div className="flex justify-between items-start mb-2">
                        <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest">Weekly Volume</p>
                        <Activity className="text-blue-500" size={14} />
                    </div>
                    <div className="flex items-end justify-between">
                        <h3 className="text-3xl font-black">{stats.weekly_apps}</h3>
                        <div className="w-24 h-10">
                            {chartsReady && (
                            <ResponsiveContainer width="100%" height="100%">
                                <LineChart data={stats.weekly_trend}>
                                    <XAxis dataKey="name" hide />
                                    <Tooltip
                                        labelFormatter={(label) => `Week of ${label}`}
                                        formatter={(value) => [value, ""]}
                                        separator=""
                                        contentStyle={{ fontSize: '10px', borderRadius: '4px', padding: '2px 6px', fontWeight: 'bold', backgroundColor: '#1e293b', color: '#f8fafc', border: 'none' }}
                                        itemStyle={{ color: '#60a5fa' }}
                                        cursor={{ stroke: 'rgba(59, 130, 246, 0.2)' }}
                                    />
                                    <Line type="monotone" dataKey="val" stroke="#3b82f6" strokeWidth={2} dot={{ r: 2, fill: "#3b82f6" }} />
                                </LineChart>
                            </ResponsiveContainer>
                            )}
                        </div>
                    </div>
                </div>
                <div className="bg-card border border-border p-4 rounded-xl shadow-sm flex flex-col justify-between" data-tip="Issuances and renewals this calendar month. The bars show the last 6 months.">
                    <div className="flex justify-between items-start mb-2">
                        <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest">Monthly Volume</p>
                        <Calendar className="text-blue-500" size={14} />
                    </div>
                    <div className="flex items-end justify-between">
                        <h3 className="text-3xl font-black">{stats.monthly_apps}</h3>
                        <div className="w-24 h-10">
                            {chartsReady && (
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={stats.monthly_trend}>
                                    <XAxis dataKey="name" hide />
                                    <Tooltip
                                        labelFormatter={(label) => `${label}`}
                                        formatter={(value) => [value, ""]}
                                        separator=""
                                        contentStyle={{ fontSize: '10px', borderRadius: '4px', padding: '2px 6px', fontWeight: 'bold', backgroundColor: '#1e293b', color: '#f8fafc', border: 'none' }}
                                        itemStyle={{ color: '#60a5fa' }}
                                        cursor={{ fill: 'transparent' }}
                                    />
                                    <Bar dataKey="val" fill="#3b82f6" radius={[2, 2, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                            )}
                        </div>
                    </div>
                </div>
            </div>
            
            {/* COMPLIANCE PIE & ROUTE DISTRIBUTION BAR CHARTS */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
                <div className="lg:col-span-1 bg-card border border-border p-4 rounded-xl shadow-sm flex flex-col">
                    <div className="flex flex-col mb-1">
                        <h3 className="text-sm font-bold text-foreground">Operator Compliance</h3>
                        <p className="text-[10px] text-muted-foreground mt-0.5">Share of active, pending, and revoked operators.</p>
                    </div>
                    <div className="flex-1 min-h-[200px] flex items-center justify-center">
                        {chartsReady && (
                        <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                                <Pie
                                    data={pieData}
                                    cx="50%" cy="50%"
                                    innerRadius={44} outerRadius={70}
                                    paddingAngle={3}
                                    dataKey="value"
                                    labelLine={false}
                                    label={({ x, y, percent, value }) => {
                                        if (!value) return null;
                                        return (
                                            <text x={x} y={y} fill="#ffffff" textAnchor="middle" dominantBaseline="central" fontSize={10} fontWeight={800}>
                                                {Math.round((percent ?? 0) * 100)}%
                                            </text>
                                        );
                                    }}
                                >
                                    {pieData.map((entry, index) => (
                                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                                    ))}
                                </Pie>
                                <text x="50%" y="47%" textAnchor="middle" dominantBaseline="central" fontSize={20} fontWeight={900} fill="currentColor">
                                    {pieTotal}
                                </text>
                                <text x="50%" y="58%" textAnchor="middle" dominantBaseline="central" fontSize={9} fontWeight={700} fill="currentColor" opacity={0.65}>
                                    TOTAL
                                </text>
                                <Tooltip
                                    formatter={(value, name) => [`${value} operators`, name]}
                                    contentStyle={{ fontSize: '11px', borderRadius: '6px', padding: '4px 8px', fontWeight: 'bold', border: 'none', backgroundColor: '#1e293b', color: '#f8fafc' }}
                                    itemStyle={{ color: '#60a5fa' }}
                                />
                            </PieChart>
                        </ResponsiveContainer>
                        )}
                    </div>
                    <div className="mt-2 space-y-1.5 text-[10px] font-bold text-slate-700 dark:text-slate-200">
                        {pieLegend.map((item, index) => (
                            <div key={item.name} className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5">
                                    <div className="h-2 w-2 shrink-0 rounded-sm" style={{ backgroundColor: COLORS[index % COLORS.length] }}></div>
                                    <span className="truncate">{item.short}</span>
                                </div>
                                <span className="shrink-0 font-mono tabular-nums">{item.value} ({item.percent}%)</span>
                            </div>
                        ))}
                    </div>
                </div>
                
                <div className="lg:col-span-2 bg-card border border-border p-4 rounded-xl shadow-sm flex flex-col text-slate-800 dark:text-slate-200" data-tour="route-chart">
                    <div className="mb-1 flex flex-wrap items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-col">
                            <h3 className="text-sm font-bold text-foreground">Route Distribution</h3>
                            <p className="text-[10px] text-muted-foreground mt-0.5">Active vs. Unrenewed operators per TODA line.</p>
                        </div>
                        {/* EXPORT ACTIONS: both downloads sit in one right-aligned
                            group. Before, they were direct children of a
                            justify-between row, so the free space opened a gap
                            between title and buttons and put Masterlist in the
                            middle of the card; it also carried its own left
                            margin. One group keeps the title left and the two
                            actions flush right, with equal height and icons. */}
                        <div className="flex shrink-0 items-center gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={handleOpenSummaryPreview}
                                title="Preview the renewal totals for every TODA line before printing them."
                                className="h-8 shrink-0 gap-1.5 px-2.5 text-[10px] font-bold shadow-sm"
                            >
                                <FileText className="h-3.5 w-3.5 shrink-0" />
                                TODA Renewal Summary
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={handleDownloadAllMasterlist}
                                disabled={isDownloadingMasterlist}
                                title="Download one Excel workbook with a masterlist sheet for every TODA line."
                                className="h-8 shrink-0 gap-1.5 px-2.5 text-[10px] font-bold shadow-sm"
                            >
                                {isDownloadingMasterlist
                                    ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                                    : <Download className="h-3.5 w-3.5 shrink-0" />}
                                Masterlist
                            </Button>
                        </div>
                    </div>
                    <div className="flex-1 min-h-[280px] w-full mt-2">
                        {chartsReady && (
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={stats.route_breakdown.map(r => ({...r, remaining: r.total - r.active}))}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                                {/* Full TODA names are 7 to 10 chars and must never be cut or skipped:
                                    - interval={0} forces a tick for every route (default skips labels that collide)
                                    - dynamic height fits the longest label at -90° (9.5px per char at this size, capped at 105) */}
                                <XAxis
                                    dataKey="route"
                                    angle={-90}
                                    textAnchor="end"
                                    interval={0}
                                    height={Math.min(105, Math.max(55, 12 + 9.5 * Math.max(...stats.route_breakdown.map(r => r.route.length))))}
                                    fontSize={10}
                                    tickLine={false}
                                    axisLine={false}
                                    tick={{ fill: 'currentColor', fontWeight: 'bold' }}
                                />
                                <YAxis fontSize={11} tickLine={false} axisLine={false} tick={{ fill: 'currentColor', fontWeight: 'bold' }} />
                                <Tooltip
                                    cursor={{ fill: 'transparent' }}
                                    content={({ active, payload, label }) => {
                                        if (active && payload && payload.length) {
                                            const data = payload[0].payload;
                                            return (
                                                <div className="bg-slate-900 text-slate-100 p-3 rounded-lg shadow-xl border border-slate-800 text-xs font-bold z-50">
                                                    <p className="text-[14px] text-blue-400 mb-2 border-b border-slate-700 pb-1">{label}</p>
                                                    <p className="mb-1 text-slate-300">Total: <span className="font-mono text-[13px] text-white ml-1">{data.total}</span></p>
                                                    <p className="text-emerald-400 mb-1">Active: <span className="font-mono text-[13px] ml-1">{data.active}</span></p>
                                                    <p className="text-red-400">Unrenewed/Vacant: <span className="font-mono text-[13px] ml-1">{data.remaining}</span></p>
                                                </div>
                                            );
                                        }
                                        return null;
                                    }}
                                />
                                <Bar dataKey="active" stackId="a" fill="#10b981" radius={[0, 0, 0, 0]} />
                                <Bar dataKey="remaining" stackId="a" fill="#64748b" radius={[3, 3, 0, 0]} />
                            </BarChart>
                        </ResponsiveContainer>
                        )}
                    </div>
                </div>
            </div>
            
            {/* ROUTE DENSITY ANALYSIS */}                <div className="bg-card border border-border p-5 rounded-xl shadow-sm mt-6" data-tour="route-status">
                <h3 className="text-sm font-bold flex items-center gap-2 mb-3">
                    <MapPin className="w-4 h-4 text-slate-700 dark:text-slate-300" />
                    How Full Is The Route?
                </h3>
                
                <div className="flex flex-wrap gap-1.5 mb-4">
                    {activeRoutes.map((toda) => (
                        <button
                            key={toda}
                            onClick={() => setActivePrediction(toda)}
                            data-tip={routeInfo && activePrediction === toda
                                ? `${toda} — ${routeInfo.daily_boardings?.toLocaleString() ?? "no count"} boardings/day, ${routeInfo.road_length_km ?? "no"} km`
                                : `${toda} — click to run the estimate`}
                            className={`px-3 py-1 rounded-md text-[10px] font-bold transition-all border shadow-sm ${
                                activePrediction === toda
                                    ? "bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:text-white dark:border-blue-600"
                                    : "bg-background text-slate-700 dark:text-slate-200 border-border hover:bg-slate-100 dark:hover:bg-slate-800"
                            }`}
                        >
                            {toda}
                        </button>
                    ))}
                </div>

                {/* COUNT CHECK: a full-width row of its own. Inside the
                    two-column analysis area it made that column taller than the
                    fixed 160px card beside it, so the row came out lopsided
                    whenever a count was flagged. Full width keeps the three
                    cards level. */}
                {predictionData && (predictionData.plausibility === "HIGH" || predictionData.plausibility === "LOW") && (
                    <div
                        role="alert"
                        className="mb-4 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold leading-snug text-amber-900 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
                    >
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>Check this count: {predictionData.plausibility_note}</span>
                    </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className={`col-span-1 border rounded-xl p-4 flex flex-col items-center justify-center text-center shadow-inner h-[160px] transition-colors duration-500 ${clusterColor}`}>
                        <p className="text-[10px] font-black uppercase tracking-widest mb-1 opacity-80">
                            HOW FULL IS THIS ROUTE
                        </p>
                        <h2 className="text-sm md:text-md font-black mb-2 leading-tight px-2">
                            {predictionData ? predictionData.forecast_period : "AWAITING DATA"}
                        </h2>
                        <div className="flex items-center gap-2 mb-1">
                            <h3 className={`text-4xl font-black ${textColor}`}>
                                {predictionData ? predictionData.expected_renewals : "0"}
                            </h3>
                        </div>
                        <p className="text-[10px] font-bold opacity-80 mb-2">
                            Current Active Operators
                        </p>
                        {routeInfo && (routeInfo.daily_boardings != null || routeInfo.road_length_km != null) && (
                            <p className="text-[10px] font-semibold opacity-80">
                                {routeInfo.daily_boardings != null && `Boardings ${routeInfo.daily_boardings.toLocaleString()}/day`}
                                {routeInfo.daily_boardings != null && routeInfo.road_length_km != null && " · "}
                                {routeInfo.road_length_km != null && `${routeInfo.road_length_km} km`}
                            </p>
                        )}
                        <div
                            className="bg-background/80 backdrop-blur-sm border border-border/50 px-3 py-1 rounded-md text-[10px] font-bold shadow-sm cursor-help"
                            data-tip={predictionData ? `Fullness score: active units per thousand boardings per kilometer, from the measured commuter count and the route length.` : "Run an estimate by choosing a route above."}
                        >
                            {predictionData ? predictionData.model_confidence : "Fullness Score: 0.00"}
                        </div>
                    </div>
                    
                    <div className="col-span-2">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 h-[160px]">
                            <div>
                                <h4 className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mb-2 flex items-center gap-1.5">
                                    <Activity size={12} /> What Affects This
                                </h4>
                                <div className="space-y-2 relative group">
                                    {predictionData ? predictionData.feature_importances.map((feat: FeatureImportance) => (
                                        <div key={feat.factor} className="flex items-center gap-3 relative">
                                            <span className="w-1/2 text-[9px] font-bold text-right text-muted-foreground truncate">
                                                {feat.factor}
                                            </span>
                                            <div className="w-1/2 bg-muted rounded-full h-2.5 overflow-hidden relative cursor-crosshair">
                                                <div
                                                    className={`h-2.5 rounded-full transition-all duration-1000 ${feat.factor.includes('Fullness') ? 'bg-slate-700 dark:bg-slate-300' : 'bg-blue-500'}`}
                                                    style={{ width: `${feat.weight}%` }}
                                                ></div>
                                            </div>
                                        </div>
                                    )) : (
                                        <div className="text-xs font-medium text-muted-foreground italic text-center py-4 bg-muted/30 rounded-lg border border-border">
                                            Not enough info yet. Enter the measured daily boardings and the road length on the right.
                                        </div>
                                    )}
                                </div>
                            </div>
                            
                            <div className="bg-muted/20 border border-border/50 rounded-lg p-3 flex flex-col justify-between">
                                <h4 className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mb-2 flex items-center gap-1.5">
                                    <Settings2 size={12} /> Route Info (boardings and road length)
                                </h4>
                                <form onSubmit={handleUpdateRouteData} className="space-y-2.5">
                                    <div className="flex items-center gap-2">
                                        <label className="text-[9px] font-bold w-20 shrink-0 text-foreground">
                                            Boardings/day:
                                        </label>
                                        <input
                                            type="number"
                                            value={boardings}
                                            onChange={(e) => setBoardings(e.target.value)}
                                            required
                                            placeholder="e.g. 1800"
                                            className="flex-1 h-7 text-xs px-2 rounded-md border border-input bg-background font-mono shadow-sm"
                                        />
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <label className="text-[9px] font-bold w-20 shrink-0 text-foreground">
                                            Road (km):
                                        </label>
                                        <input
                                            type="number"
                                            step="0.01"
                                            required
                                            value={roadLength}
                                            onChange={(e) => setRoadLength(e.target.value)}
                                            placeholder="e.g. 4.2"
                                            className="flex-1 h-7 text-xs px-2 rounded-md border border-input bg-background font-mono shadow-sm"
                                        />
                                    </div>
                                    <button
                                        type="submit"
                                        disabled={isUpdatingRoute}
                                        className="w-full h-7 mt-1 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-md text-[10px] font-bold hover:opacity-90 transition-opacity disabled:opacity-50"
                                    >
                                        {isUpdatingRoute ? "Saving..." : "Save Route Info"}
                                    </button>
                                </form>
                            </div>
                        </div>
                    </div>
                </div>

                {/* HOW SURE ARE WE: plain-words version of the grouping checks */}
                {predictionData && (
            <>
                {(predictionData.clustered === false) ? (
                    <div className="mt-4 pt-3 border-t border-border/50 flex items-center gap-2">
                        <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">
                            How sure are we?
                        </span>
                        <span className="text-[10px] font-semibold text-muted-foreground">
                            Not enough routes with different fullness yet — the check runs once more routes are added.
                        </span>
                    </div>
                ) : (
                    <div className="mt-4 pt-3 border-t border-border/50 flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">
                            How sure are we?
                        </span>
                        <span
                            data-tip={`Silhouette score: compares each route to its own group versus the next-closest group. 1.0 is perfect, near 0 means the groups overlap. At ${predictionData.silhouette} the grouping is ${predictionData.silhouette >= 0.5 ? "strong: trust the fullness estimate." : predictionData.silhouette >= 0.26 ? "usable, but double-check big decisions." : "weak: treat the estimate as a hint only."}`}
                            className={`text-[10px] font-bold flex items-center gap-1 cursor-help ${predictionData.silhouette >= 0.5 ? "text-emerald-600 dark:text-emerald-400" : predictionData.silhouette >= 0.26 ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400"}`}
                        >
                            {predictionData.silhouette >= 0.5 ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                            {`Silhouette ${predictionData.silhouette}: ${predictionData.silhouette >= 0.5 ? "Groups are clear and far apart" : predictionData.silhouette >= 0.26 ? "Groups somewhat overlap" : "Groups overlap a lot. Double-check before deciding"}`}
                        </span>
                        <span
                            data-tip={`Davies-Bouldin score: how similar routes inside a group are to each other. LOWER is better, 0 is perfect. At ${predictionData.davies_bouldin} the grouping is ${Number(predictionData.davies_bouldin) > 0 && Number(predictionData.davies_bouldin) <= 1 ? "tight: routes in a group really belong together." : "loose: some grouped routes are not that alike."}`}
                            className="text-[10px] font-semibold text-muted-foreground cursor-help"
                        >
                            {`Davies-Bouldin ${predictionData.davies_bouldin}: ${Number(predictionData.davies_bouldin) > 0 && Number(predictionData.davies_bouldin) <= 1 ? "Close and alike routes grouped well" : "Route groupings could be tighter"}`}
                        </span>
                        <span
                            data-tip={`Calinski-Harabasz score: how well the routes split into distinct groups overall. HIGHER is better, and it grows with more routes. At ${Math.round(predictionData.calinski_harabasz)} the split is ${Number(predictionData.calinski_harabasz) >= 100 ? "strong for this many routes." : "based on few routes so far; it improves as you add more."}`}
                            className="text-[10px] font-semibold text-muted-foreground cursor-help"
                        >
                            {`Calinski-Harabasz ${Math.round(predictionData.calinski_harabasz)}: ${Number(predictionData.calinski_harabasz) >= 100 ? "Strong grouping for this many routes" : "Few routes to compare so far"}`}
                        </span>
                    </div>
                )}
            </>
        )}
            </div>
            
            {/* CUSTOM TOAST CONTAINER */}
            {/* Toasts stay inside the window: a fixed right-6 bubble with a
                long filename used to run past the left edge of a small
                window. */}
            <div className="pointer-events-none fixed inset-x-3 bottom-3 z-[9999] flex flex-col gap-2 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:max-w-md">
                {toasts.map(toast => (
                    <div key={toast.id} className={`pointer-events-auto flex w-full items-center gap-2 px-4 py-3 rounded-lg shadow-lg border text-sm font-bold animate-in slide-in-from-right-8 fade-in duration-300 ${toast.type === 'success' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-red-50 text-red-800 border-red-200'}`}>
                        {toast.type === 'success' ? <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" /> : <XCircle className="h-5 w-5 text-red-500 shrink-0" />}
                        <span className="flex-1">{toast.message}</span>
                        <button onClick={() => setToasts(prev => prev.filter(t => t.id !== toast.id))} className="ml-4 opacity-50 hover:opacity-100 transition-opacity shrink-0"><X className="h-4 w-4" /></button>
                    </div>
                ))}
            </div>
        </div>
    );
}