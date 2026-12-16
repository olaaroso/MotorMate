"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { onAuthStateChanged } from "firebase/auth";
import {
    AlertTriangle,
    ArrowLeft,
    CheckCircle2,
    Clock,
    ExternalLink,
    FileText,
    Flag,
    Loader2,
    MessageSquarePlus,
    RefreshCw,
    Send,
    ShieldAlert,
    ShieldCheck,
    UserCheck,
    XCircle,
} from "lucide-react";
import { auth } from "@/lib/firebase";
import { authenticatedFetch } from "@/lib/authenticatedFetch";

const API = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

type TicketStatus = "open" | "in_review" | "resolved" | "closed";

type FollowUpEntry = {
    author_uid?: string;
    author_email?: string;
    message: string;
    created_at: string;
};

type SupportTicket = {
    id: string;
    reporter_uid: string;
    reporter_email: string;
    source: "tool_rental" | "help_faq" | string;
    category: string;
    subject: string;
    description: string;
    rental_id?: string | null;
    tool_id?: string | null;
    tool_name?: string | null;
    appointment_id?: string | null;
    other_party_uid?: string | null;
    other_party_email?: string | null;
    evidence_urls?: string[];
    context?: Record<string, unknown>;
    status: TicketStatus;
    admin_notes?: string | null;
    resolution_summary?: string | null;
    follow_ups?: FollowUpEntry[];
    created_at?: string;
    updated_at?: string;
};

type AccessRequest = {
    id: string;
    requester_uid: string;
    requester_email: string;
    requester_name?: string;
    current_role?: string;
    reason: string;
    status: "pending" | "approved" | "denied";
    admin_notes?: string | null;
    reviewed_by_uid?: string | null;
    reviewed_at?: string | null;
    created_at?: string;
};

function fmtDateTime(iso?: string | null) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
    });
}

function ticketStatusBadge(status: TicketStatus) {
    switch (status) {
        case "open":
            return "bg-red-50 text-red-700 ring-red-200";
        case "in_review":
            return "bg-amber-50 text-amber-800 ring-amber-200";
        case "resolved":
            return "bg-emerald-50 text-emerald-700 ring-emerald-200";
        case "closed":
            return "bg-slate-100 text-slate-600 ring-slate-200";
    }
}

export default function AdminConsolePage() {
    const [checkingAuth, setCheckingAuth] = useState(true);
    const [isAdmin, setIsAdmin] = useState(false);
    const [adminEmail, setAdminEmail] = useState("");
    const [activeTab, setActiveTab] = useState<"tickets" | "access">("tickets");

    const [tickets, setTickets] = useState<SupportTicket[]>([]);
    const [accessRequests, setAccessRequests] = useState<AccessRequest[]>([]);
    const [loadingData, setLoadingData] = useState(false);
    const [error, setError] = useState("");
    const [banner, setBanner] = useState("");

    // Filters & selection for tickets
    const [statusFilter, setStatusFilter] = useState<string>("all");
    const [sourceFilter, setSourceFilter] = useState<string>("all");
    const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);

    // Ticket edit form state
    const [editStatus, setEditStatus] = useState<TicketStatus>("open");
    const [editAdminNotes, setEditAdminNotes] = useState("");
    const [editResolution, setEditResolution] = useState("");
    const [followUpMessage, setFollowUpMessage] = useState("");
    const [savingTicket, setSavingTicket] = useState(false);

    // Access request review state
    const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
    const [reviewingId, setReviewingId] = useState<string | null>(null);

    const loadQueues = useCallback(async () => {
        setLoadingData(true);
        setError("");
        try {
            const [ticketsRes, requestsRes] = await Promise.all([
                authenticatedFetch(`${API}/api/admin/tickets`, { cache: "no-store" }),
                authenticatedFetch(`${API}/api/admin/access-requests`, { cache: "no-store" }),
            ]);
            const ticketsData = await ticketsRes.json().catch(() => ({}));
            const requestsData = await requestsRes.json().catch(() => ({}));

            if (!ticketsRes.ok) {
                throw new Error(ticketsData.detail || "Failed to load support tickets.");
            }
            if (!requestsRes.ok) {
                throw new Error(requestsData.detail || "Failed to load access requests.");
            }

            const loadedTickets: SupportTicket[] = Array.isArray(ticketsData.tickets)
                ? ticketsData.tickets
                : [];
            const loadedRequests: AccessRequest[] = Array.isArray(requestsData.requests)
                ? requestsData.requests
                : [];

            setTickets(loadedTickets);
            setAccessRequests(loadedRequests);

            if (loadedTickets.length > 0 && !selectedTicketId) {
                setSelectedTicketId(loadedTickets[0].id);
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to load admin queues.");
        } finally {
            setLoadingData(false);
        }
    }, [selectedTicketId]);

    useEffect(() => {
        const unsub = onAuthStateChanged(auth, async (user) => {
            if (!user) {
                setIsAdmin(false);
                setCheckingAuth(false);
                return;
            }
            try {
                const meRes = await authenticatedFetch(`${API}/api/admin/me`, {
                    cache: "no-store",
                });
                const meData = await meRes.json().catch(() => ({}));
                if (meRes.ok && meData.is_admin) {
                    setIsAdmin(true);
                    setAdminEmail(meData.email || user.email || "");
                    await loadQueues();
                } else {
                    setIsAdmin(false);
                }
            } catch {
                setIsAdmin(false);
            } finally {
                setCheckingAuth(false);
            }
        });
        return () => unsub();
    }, [loadQueues]);

    const filteredTickets = useMemo(() => {
        return tickets.filter((t) => {
            if (statusFilter !== "all" && t.status !== statusFilter) return false;
            if (sourceFilter !== "all" && t.source !== sourceFilter) return false;
            return true;
        });
    }, [tickets, statusFilter, sourceFilter]);

    const selectedTicket = useMemo(
        () => tickets.find((t) => t.id === selectedTicketId) || filteredTickets[0] || null,
        [tickets, selectedTicketId, filteredTickets]
    );

    useEffect(() => {
        if (!selectedTicket) return;
        setEditStatus(selectedTicket.status);
        setEditAdminNotes(selectedTicket.admin_notes || "");
        setEditResolution(selectedTicket.resolution_summary || "");
        setFollowUpMessage("");
    }, [selectedTicket?.id]);

    const handleSaveTicket = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedTicket || savingTicket) return;

        setSavingTicket(true);
        setError("");
        setBanner("");

        try {
            const res = await authenticatedFetch(
                `${API}/api/admin/tickets/${encodeURIComponent(selectedTicket.id)}`,
                {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        status: editStatus,
                        admin_notes: editAdminNotes,
                        resolution_summary: editResolution,
                        follow_up_message: followUpMessage.trim() || null,
                    }),
                }
            );
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(
                    typeof data.detail === "string" ? data.detail : "Could not update ticket."
                );
            }

            setTickets((prev) => prev.map((t) => (t.id === data.id ? data : t)));
            setFollowUpMessage("");
            setBanner("Ticket updated and follow-up saved.");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to update ticket.");
        } finally {
            setSavingTicket(false);
        }
    };

    const handleReviewRequest = async (
        requestId: string,
        decision: "approved" | "denied"
    ) => {
        if (reviewingId) return;
        setReviewingId(requestId);
        setError("");
        setBanner("");

        try {
            const res = await authenticatedFetch(
                `${API}/api/admin/access-requests/${encodeURIComponent(requestId)}`,
                {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        decision,
                        admin_notes: (reviewNotes[requestId] || "").trim() || null,
                    }),
                }
            );
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(
                    typeof data.detail === "string"
                        ? data.detail
                        : "Could not process access request."
                );
            }

            setAccessRequests((prev) =>
                prev.map((r) => (r.id === data.id ? data : r))
            );
            setBanner(
                decision === "approved"
                    ? "Access request approved and user promoted to admin."
                    : "Access request denied."
            );
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to review access request."
            );
        } finally {
            setReviewingId(null);
        }
    };

    const openTicketCount = tickets.filter((t) => t.status === "open" || t.status === "in_review").length;
    const pendingRequestCount = accessRequests.filter((r) => r.status === "pending").length;

    if (checkingAuth) {
        return (
            <div className="flex min-h-[70vh] items-center justify-center text-slate-600">
                <Loader2 className="mr-3 animate-spin text-[#001F3F]" />
                Verifying administrator credentials...
            </div>
        );
    }

    if (!isAdmin) {
        return (
            <div className="mx-auto max-w-xl px-6 py-20 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-600">
                    <ShieldAlert size={28} />
                </div>
                <h1 className="mt-4 text-2xl font-bold text-[#001F3F]">
                    Administrator Access Required
                </h1>
                <p className="mt-2 text-sm text-slate-600">
                    Your account does not currently have admin privileges. You can request admin access from Account Settings.
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                    <Link
                        href="/account"
                        className="rounded-xl bg-[#001F3F] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#003366]"
                    >
                        Go to Account Settings
                    </Link>
                    <Link
                        href="/userDashboard"
                        className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                        Back to Dashboard
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-slate-50">
            {/* Header */}
            <div className="bg-[#001F3F] px-6 py-10 text-white">
                <div className="mx-auto max-w-7xl">
                    <Link
                        href="/userDashboard"
                        className="inline-flex items-center gap-2 text-sm font-medium text-blue-200 transition hover:text-white"
                    >
                        <ArrowLeft size={16} />
                        Back to Dashboard
                    </Link>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                        <div>
                            <p className="text-xs font-bold uppercase tracking-wider text-blue-300">
                                MotorMate &amp; ToolDrop Administration
                            </p>
                            <h1 className="mt-1 text-3xl font-bold">
                                Admin Moderation &amp; Resolution Console
                            </h1>
                            <p className="mt-1 text-sm text-slate-200">
                                Signed in as <strong>{adminEmail}</strong>
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={loadQueues}
                            disabled={loadingData}
                            className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/20 disabled:opacity-50"
                        >
                            <RefreshCw size={15} className={loadingData ? "animate-spin" : ""} />
                            Refresh Queues
                        </button>
                    </div>
                </div>
            </div>

            <div className="mx-auto max-w-7xl px-6 py-8">
                {error && (
                    <div
                        role="alert"
                        className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
                    >
                        {error}
                    </div>
                )}
                {banner && (
                    <div
                        role="status"
                        className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
                    >
                        {banner}
                    </div>
                )}

                {/* Summary Cards */}
                <div className="grid gap-4 sm:grid-cols-3">
                    <div className="rounded-2xl border bg-white p-5 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-sm font-medium text-slate-500">
                                Active Issues &amp; Disputes
                            </span>
                            <Flag size={18} className="text-red-600" />
                        </div>
                        <p className="mt-2 text-2xl font-bold text-[#001F3F]">{openTicketCount}</p>
                    </div>

                    <div className="rounded-2xl border bg-white p-5 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-sm font-medium text-slate-500">
                                Total Logged Tickets
                            </span>
                            <FileText size={18} className="text-[#001F3F]" />
                        </div>
                        <p className="mt-2 text-2xl font-bold text-[#001F3F]">{tickets.length}</p>
                    </div>

                    <div className="rounded-2xl border bg-white p-5 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-sm font-medium text-slate-500">
                                Pending Access Requests
                            </span>
                            <UserCheck size={18} className="text-amber-600" />
                        </div>
                        <p className="mt-2 text-2xl font-bold text-[#001F3F]">
                            {pendingRequestCount}
                        </p>
                    </div>
                </div>

                {/* View Switcher Tabs */}
                <div className="mt-8 flex gap-2 border-b border-slate-200">
                    <button
                        type="button"
                        onClick={() => setActiveTab("tickets")}
                        className={`border-b-2 px-5 py-3 text-sm font-semibold transition ${
                            activeTab === "tickets"
                                ? "border-[#001F3F] text-[#001F3F]"
                                : "border-transparent text-slate-500 hover:text-slate-800"
                        }`}
                    >
                        Disputes &amp; Support Tickets ({tickets.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab("access")}
                        className={`border-b-2 px-5 py-3 text-sm font-semibold transition ${
                            activeTab === "access"
                                ? "border-[#001F3F] text-[#001F3F]"
                                : "border-transparent text-slate-500 hover:text-slate-800"
                        }`}
                    >
                        Admin Access Requests ({pendingRequestCount} pending)
                    </button>
                </div>

                {activeTab === "tickets" ? (
                    <div className="mt-6 grid gap-6 lg:grid-cols-12">
                        {/* Left Column: Filterable Ticket Queue */}
                        <div className="space-y-4 lg:col-span-5">
                            <div className="flex flex-wrap gap-2 rounded-2xl border bg-white p-4 shadow-xs">
                                <select
                                    value={statusFilter}
                                    onChange={(e) => setStatusFilter(e.target.value)}
                                    aria-label="Filter by status"
                                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-[#001F3F]"
                                >
                                    <option value="all">All Statuses</option>
                                    <option value="open">Open</option>
                                    <option value="in_review">In Review</option>
                                    <option value="resolved">Resolved</option>
                                    <option value="closed">Closed</option>
                                </select>

                                <select
                                    value={sourceFilter}
                                    onChange={(e) => setSourceFilter(e.target.value)}
                                    aria-label="Filter by source"
                                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-[#001F3F]"
                                >
                                    <option value="all">All Sources</option>
                                    <option value="tool_rental">ToolDrop Rentals</option>
                                    <option value="help_faq">Help &amp; FAQ</option>
                                </select>
                            </div>

                            {filteredTickets.length === 0 ? (
                                <div className="rounded-2xl border border-dashed bg-white p-8 text-center text-sm text-slate-500">
                                    No tickets match the selected filters.
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {filteredTickets.map((t) => {
                                        const isSelected = selectedTicket?.id === t.id;
                                        return (
                                            <button
                                                key={t.id}
                                                type="button"
                                                onClick={() => setSelectedTicketId(t.id)}
                                                className={`w-full rounded-2xl border p-4 text-left transition ${
                                                    isSelected
                                                        ? "border-[#001F3F] bg-blue-50/40 shadow-sm"
                                                        : "border-slate-200 bg-white hover:bg-slate-50"
                                                }`}
                                            >
                                                <div className="flex items-start justify-between gap-2">
                                                    <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
                                                        {t.source === "tool_rental"
                                                            ? "Tool Rental Dispute"
                                                            : "Help & FAQ Ticket"}
                                                    </span>
                                                    <span
                                                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ring-1 ${ticketStatusBadge(
                                                            t.status
                                                        )}`}
                                                    >
                                                        {t.status.replace("_", " ")}
                                                    </span>
                                                </div>
                                                <h3 className="mt-1 font-bold text-slate-900 line-clamp-1">
                                                    {t.subject}
                                                </h3>
                                                <p className="mt-0.5 text-xs text-slate-500">
                                                    {t.category} · {t.reporter_email || t.reporter_uid}
                                                </p>
                                                <p className="mt-2 text-[11px] text-slate-400">
                                                    Submitted {fmtDateTime(t.created_at)}
                                                </p>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Right Column: Ticket Inspector & Resolution Form */}
                        <div className="lg:col-span-7">
                            {!selectedTicket ? (
                                <div className="rounded-2xl border bg-white p-10 text-center text-sm text-slate-500">
                                    Select a ticket from the queue to inspect evidence and resolve it.
                                </div>
                            ) : (
                                <div className="space-y-6 rounded-2xl border bg-white p-6 shadow-xs">
                                    <div className="border-b pb-4">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-[#001F3F]">
                                                {selectedTicket.category}
                                            </span>
                                            <span className="text-xs text-slate-400">
                                                ID: {selectedTicket.id}
                                            </span>
                                        </div>
                                        <h2 className="mt-3 text-xl font-bold text-[#001F3F]">
                                            {selectedTicket.subject}
                                        </h2>
                                        <p className="mt-1 text-xs text-slate-500">
                                            Reported by{" "}
                                            <strong>
                                                {selectedTicket.reporter_email ||
                                                    selectedTicket.reporter_uid}
                                            </strong>{" "}
                                            on {fmtDateTime(selectedTicket.created_at)}
                                        </p>
                                    </div>

                                    {/* Description */}
                                    <div>
                                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                                            User Report
                                        </h3>
                                        <p className="mt-2 whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">
                                            {selectedTicket.description}
                                        </p>
                                    </div>

                                    {/* Linked Rental / Appointment Metadata */}
                                    {(selectedTicket.rental_id ||
                                        selectedTicket.tool_name ||
                                        selectedTicket.appointment_id ||
                                        selectedTicket.other_party_uid) && (
                                        <div>
                                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                                                Linked Context &amp; Involved Parties
                                            </h3>
                                            <div className="mt-2 grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-2">
                                                {selectedTicket.tool_name && (
                                                    <div>
                                                        <span className="text-slate-400">Tool:</span>{" "}
                                                        <strong className="text-slate-800">
                                                            {selectedTicket.tool_name}
                                                        </strong>
                                                    </div>
                                                )}
                                                {selectedTicket.rental_id && (
                                                    <div>
                                                        <span className="text-slate-400">Rental ID:</span>{" "}
                                                        <span className="font-mono text-slate-800">
                                                            {selectedTicket.rental_id}
                                                        </span>
                                                    </div>
                                                )}
                                                {selectedTicket.appointment_id && (
                                                    <div>
                                                        <span className="text-slate-400">
                                                            Appointment ID:
                                                        </span>{" "}
                                                        <span className="font-mono text-slate-800">
                                                            {selectedTicket.appointment_id}
                                                        </span>
                                                    </div>
                                                )}
                                                {selectedTicket.other_party_uid && (
                                                    <div>
                                                        <span className="text-slate-400">
                                                            Other Party UID:
                                                        </span>{" "}
                                                        <span className="font-mono text-slate-800">
                                                            {selectedTicket.other_party_email ||
                                                                selectedTicket.other_party_uid}
                                                        </span>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* Condition Evidence & Notes */}
                                    {((selectedTicket.evidence_urls &&
                                            selectedTicket.evidence_urls.length > 0) ||
                                        (selectedTicket.context &&
                                            Object.keys(selectedTicket.context).length > 0)) && (
                                        <div>
                                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                                                Condition Evidence &amp; Handoff Notes
                                            </h3>

                                            {selectedTicket.evidence_urls &&
                                                selectedTicket.evidence_urls.length > 0 && (
                                                    <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                                                        {selectedTicket.evidence_urls.map(
                                                            (url, i) => (
                                                                <a
                                                                    key={`${url}-${i}`}
                                                                    href={url}
                                                                    target="_blank"
                                                                    rel="noreferrer"
                                                                    className="group relative block overflow-hidden rounded-xl border bg-slate-100"
                                                                >
                                                                    <img
                                                                        src={url}
                                                                        alt={`Evidence ${i + 1}`}
                                                                        className="h-24 w-full object-cover transition group-hover:opacity-85"
                                                                    />
                                                                    <span className="flex items-center justify-center gap-1 bg-white py-1 text-[11px] font-semibold text-[#001F3F]">
                                                                        Photo {i + 1}{" "}
                                                                        <ExternalLink size={11} />
                                                                    </span>
                                                                </a>
                                                            )
                                                        )}
                                                    </div>
                                                )}

                                            {selectedTicket.context &&
                                                Object.keys(selectedTicket.context).length > 0 && (
                                                    <pre className="mt-3 max-h-44 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                                                        {JSON.stringify(
                                                            selectedTicket.context,
                                                            null,
                                                            2
                                                        )}
                                                    </pre>
                                                )}
                                        </div>
                                    )}

                                    {/* Follow-Up Log */}
                                    {selectedTicket.follow_ups &&
                                        selectedTicket.follow_ups.length > 0 && (
                                            <div>
                                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                                                    Admin Follow-Up History
                                                </h3>
                                                <div className="mt-2 space-y-2">
                                                    {selectedTicket.follow_ups.map((item, idx) => (
                                                        <div
                                                            key={idx}
                                                            className="rounded-xl border border-blue-100 bg-blue-50/50 p-3 text-xs"
                                                        >
                                                            <div className="flex justify-between text-slate-500">
                                                                <span className="font-semibold text-[#001F3F]">
                                                                    {item.author_email || "Admin"}
                                                                </span>
                                                                <span>
                                                                    {fmtDateTime(item.created_at)}
                                                                </span>
                                                            </div>
                                                            <p className="mt-1 text-slate-700">
                                                                {item.message}
                                                            </p>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                    {/* Resolution & Follow-Up Form */}
                                    <form
                                        onSubmit={handleSaveTicket}
                                        className="space-y-4 border-t pt-5"
                                    >
                                        <div className="grid gap-4 sm:grid-cols-2">
                                            <div>
                                                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                                                    Ticket Status
                                                </label>
                                                <select
                                                    value={editStatus}
                                                    onChange={(e) =>
                                                        setEditStatus(
                                                            e.target.value as TicketStatus
                                                        )
                                                    }
                                                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#001F3F]"
                                                >
                                                    <option value="open">Open</option>
                                                    <option value="in_review">In Review</option>
                                                    <option value="resolved">Resolved</option>
                                                    <option value="closed">Closed</option>
                                                </select>
                                            </div>
                                        </div>

                                        <div>
                                            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                                                Internal Admin Notes
                                            </label>
                                            <textarea
                                                rows={2}
                                                value={editAdminNotes}
                                                onChange={(e) => setEditAdminNotes(e.target.value)}
                                                placeholder="Investigation notes, deposit decision, or verification details..."
                                                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#001F3F]"
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                                                Resolution Summary
                                            </label>
                                            <textarea
                                                rows={2}
                                                value={editResolution}
                                                onChange={(e) => setEditResolution(e.target.value)}
                                                placeholder="Final outcome recorded for this dispute or support request..."
                                                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#001F3F]"
                                            />
                                        </div>

                                        <div>
                                            <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                                                <MessageSquarePlus size={14} />
                                                Add Follow-Up Note for Involved Parties
                                            </label>
                                            <textarea
                                                rows={2}
                                                value={followUpMessage}
                                                onChange={(e) => setFollowUpMessage(e.target.value)}
                                                placeholder="Optional message appended to the ticket follow-up log..."
                                                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#001F3F]"
                                            />
                                        </div>

                                        <div className="flex justify-end">
                                            <button
                                                type="submit"
                                                disabled={savingTicket}
                                                className="inline-flex items-center gap-2 rounded-xl bg-[#001F3F] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#003366] disabled:opacity-50"
                                            >
                                                {savingTicket ? (
                                                    <Loader2 size={15} className="animate-spin" />
                                                ) : (
                                                    <Send size={15} />
                                                )}
                                                {savingTicket
                                                    ? "Saving..."
                                                    : "Update Ticket & Log Follow-Up"}
                                            </button>
                                        </div>
                                    </form>
                                </div>
                            )}
                        </div>
                    </div>
                ) : (
                    /* Admin Access Requests Tab */
                    <div className="mt-6 space-y-4">
                        {accessRequests.length === 0 ? (
                            <div className="rounded-2xl border border-dashed bg-white p-10 text-center text-sm text-slate-500">
                                No admin access requests have been submitted yet.
                            </div>
                        ) : (
                            accessRequests.map((req) => (
                                <div
                                    key={req.id}
                                    className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
                                >
                                    <div className="flex flex-wrap items-start justify-between gap-4">
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <ShieldCheck size={18} className="text-[#001F3F]" />
                                                <h3 className="text-lg font-bold text-slate-900">
                                                    {req.requester_name || req.requester_email}
                                                </h3>
                                                <span
                                                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                                                        req.status === "approved"
                                                            ? "bg-emerald-100 text-emerald-700"
                                                            : req.status === "denied"
                                                                ? "bg-red-100 text-red-700"
                                                                : "bg-amber-100 text-amber-800"
                                                    }`}
                                                >
                                                    {req.status}
                                                </span>
                                            </div>
                                            <p className="mt-1 text-xs text-slate-500">
                                                {req.requester_email} · Current role:{" "}
                                                <strong className="capitalize">
                                                    {req.current_role || "personal"}
                                                </strong>{" "}
                                                · Requested {fmtDateTime(req.created_at)}
                                            </p>
                                            <p className="mt-3 rounded-xl bg-slate-50 p-3.5 text-sm text-slate-700">
                                                {req.reason}
                                            </p>
                                            {req.admin_notes && req.status !== "pending" && (
                                                <p className="mt-2 text-xs text-slate-500">
                                                    Review note: {req.admin_notes}
                                                </p>
                                            )}
                                        </div>

                                        {req.status === "pending" && (
                                            <div className="w-full space-y-3 sm:w-80">
                                                <input
                                                    type="text"
                                                    value={reviewNotes[req.id] || ""}
                                                    onChange={(e) =>
                                                        setReviewNotes((prev) => ({
                                                            ...prev,
                                                            [req.id]: e.target.value,
                                                        }))
                                                    }
                                                    placeholder="Optional admin note..."
                                                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs outline-none focus:border-[#001F3F]"
                                                />
                                                <div className="flex gap-2">
                                                    <button
                                                        type="button"
                                                        disabled={reviewingId === req.id}
                                                        onClick={() =>
                                                            handleReviewRequest(req.id, "approved")
                                                        }
                                                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-600 disabled:opacity-50"
                                                    >
                                                        <CheckCircle2 size={14} />
                                                        Approve
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={reviewingId === req.id}
                                                        onClick={() =>
                                                            handleReviewRequest(req.id, "denied")
                                                        }
                                                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50"
                                                    >
                                                        <XCircle size={14} />
                                                        Deny
                                                    </button>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}