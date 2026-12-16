"use client";
import { authenticatedFetch } from "@/lib/authenticatedFetch";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { onAuthStateChanged } from "firebase/auth";
import {
    AlertTriangle,
    CalendarDays,
    CheckCircle2,
    ClipboardCheck,
    Clock,
    CreditCard,
    Flag,
    ImagePlus,
    Loader2,
    Package,
    Receipt,
    Search,
    ShieldCheck,
    X,
    XCircle,
} from "lucide-react";
import { auth } from "@/lib/firebase";
import RentalHandoffControls from "../../../components/RentalHandoffControls";
import RentalExtensionControls from "../../../components/RentalExtensionControls";
import RentalHandoffInstructions from "@/components/RentalHandoffInstructions";
import RentalConditionReport from "../../../components/RentalConditionReport";
import RentalMessages from "@/components/RentalMessages";
import QRHandoffButton, { type HandoffStage } from "../../../components/QRHandoffButton";

type Status =
    | "pending"
    | "approved"
    | "pickup_pending"
    | "active"
    | "return_pending"
    | "completed"
    | "cancelled"
    | "rejected";

type Rental = {
    photo_requirements?: import("@/components/PhotoRequirementsEditor").PhotoRequirement[];
    late_fee?: number;
    late_days?: number;
    cancellation_reason?: string;
    id: string;
    listing_id: string;
    renter_id: string;
    owner_id: string;
    renter_name: string;
    seller_name: string;
    tool_name: string;
    photo_urls?: string[];
    location?: string;
    start_date: string;
    end_date: string;
    rental_price: number;
    deposit: number;
    total_with_deposit?: number;
    authorized_total?: number;
    authorization_ref?: string;
    card_last4?: string;
    card_brand?: string;
    payment_status?: string;
    deposit_status?: string;
    status: Status;
    handoff_issue_open?: boolean;
    handoff_issue?: { reason?: string; reported_by?: string };
    extension_request?: {
        status?: string;
        requested_end_date?: string;
        additional_cost?: number;
    };
    pickup_owner_evidence?: { photo_url?: string; notes?: string };
    pickup_borrower_evidence?: { photo_url?: string; photo_urls?: string[]; notes?: string };
    return_borrower_evidence?: { photo_url?: string; photo_urls?: string[]; notes?: string };
    return_owner_evidence?: { photo_url?: string; notes?: string };
    pickup_owner_confirmed_at?: string;
    pickup_borrower_confirmed_at?: string;
    return_borrower_submitted_at?: string;
    return_owner_confirmed_at?: string;
};

type UserTicket = {
    id: string;
    source: string;
    category: string;
    subject: string;
    description: string;
    tool_name?: string | null;
    rental_id?: string | null;
    status: "open" | "in_review" | "resolved" | "closed";
    resolution_summary?: string | null;
    follow_ups?: { author_email?: string; message: string; created_at: string }[];
    created_at?: string;
};

const API = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
const today = () => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 10);
};
const fmt = (s: string) =>
    s
        ? new Date(`${s}T12:00:00`).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
            year: "numeric",
        })
        : "—";
const usd = (v: number) => `$${Number(v || 0).toFixed(2)}`;
const statusLabel: Record<Status, string> = {
    pending: "Pending",
    approved: "Approved — Pickup Not Confirmed",
    pickup_pending: "PICKUP — Waiting for Your Confirmation",
    active: "You Have This Tool",
    return_pending: "DROP-OFF — Owner Confirmation Needed",
    completed: "Returned",
    cancelled: "Cancelled",
    rejected: "Rejected",
};

function rentalStatusStyles(status: Status, overdue = false) {
    if (overdue)
        return {
            className: "bg-red-50 text-red-700 ring-red-100",
            icon: AlertTriangle,
        };
    switch (status) {
        case "pending":
        case "pickup_pending":
        case "return_pending":
            return {
                className: "bg-amber-50 text-amber-700 ring-amber-100",
                icon: Clock,
            };
        case "approved":
        case "active":
            return {
                className: "bg-emerald-50 text-emerald-700 ring-emerald-100",
                icon: CheckCircle2,
            };
        case "completed":
            return {
                className: "bg-blue-50 text-blue-700 ring-blue-100",
                icon: ClipboardCheck,
            };
        case "cancelled":
        case "rejected":
            return {
                className: "bg-red-50 text-red-700 ring-red-100",
                icon: XCircle,
            };
    }
}

function getPaymentBadge(r: Rental) {
    const hasDeposit = Number(r.deposit || 0) > 0;
    if (r.status === "pending") {
        return {
            label: "Authorization Hold Placed",
            className: "border-blue-200 bg-blue-50 text-[#001F3F]",
        };
    }
    if (["approved", "pickup_pending", "active", "return_pending"].includes(r.status)) {
        return {
            label: hasDeposit ? "Rental Paid · Deposit Held" : "Rental Paid",
            className: "border-emerald-200 bg-emerald-50 text-emerald-800",
        };
    }
    if (r.status === "completed") {
        const underReview =
            r.deposit_status === "held_for_review" ||
            Boolean(r.handoff_issue_open) ||
            Number(r.late_fee || 0) > 0;
        if (underReview) {
            return {
                label: "Deposit Held — Issue / Late Fee Review",
                className: "border-amber-200 bg-amber-50 text-amber-800",
            };
        }
        return {
            label: hasDeposit ? "Rental Paid · Deposit Released" : "Rental Paid",
            className: "border-emerald-200 bg-emerald-50 text-emerald-800",
        };
    }
    return {
        label: "Hold Voided / Refunded",
        className: "border-slate-200 bg-slate-100 text-slate-600",
    };
}

async function uploadToCloudinary(file: File): Promise<string> {
    const cloud = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const preset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
    if (!cloud || !preset) {
        throw new Error("Image uploads are not configured.");
    }
    const formData = new FormData();
    formData.append("file", file);
    formData.append("upload_preset", preset);
    const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/image/upload`,
        { method: "POST", body: formData }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.secure_url) {
        throw new Error(data.error?.message || "Image upload failed.");
    }
    return String(data.secure_url);
}

export default function MyRentalsPage() {
    const [rentals, setRentals] = useState<Rental[]>([]);
    const [myTickets, setMyTickets] = useState<UserTicket[]>([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");
    const [toCancel, setToCancel] = useState<Rental | null>(null);
    const [openThreadId, setOpenThreadId] = useState<string | null>(null);

    // Issue / Dispute reporting state
    const [issueRental, setIssueRental] = useState<Rental | null>(null);
    const [issueCategory, setIssueCategory] = useState("Tool Condition / Malfunction");
    const [issueSubject, setIssueSubject] = useState("");
    const [issueDescription, setIssueDescription] = useState("");
    const [uploadedPhotos, setUploadedPhotos] = useState<string[]>([]);
    const [uploadingPhoto, setUploadingPhoto] = useState(false);
    const [issueBusy, setIssueBusy] = useState(false);
    const [issueError, setIssueError] = useState("");

    const now = today();
    const load = useCallback(async () => {
        const u = auth.currentUser;
        if (!u) {
            setRentals([]);
            setMyTickets([]);
            return;
        }
        const [res, ticketsRes] = await Promise.all([
            authenticatedFetch(
                `${API}/api/diy/rental-requests/renter/${encodeURIComponent(u.uid)}`,
                { cache: "no-store" }
            ),
            authenticatedFetch(`${API}/api/admin/tickets/mine`, { cache: "no-store" }),
        ]);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.detail || "Failed to load rentals.");
        setRentals(Array.isArray(data.results) ? data.results : []);

        if (ticketsRes.ok) {
            const tData = await ticketsRes.json().catch(() => ({}));
            const list: UserTicket[] = Array.isArray(tData.tickets) ? tData.tickets : [];
            setMyTickets(list.filter((t) => t.source === "tool_rental" || Boolean(t.rental_id)));
        }
    }, []);

    useEffect(() => {
        let live = true;
        const unsub = onAuthStateChanged(auth, async (u) => {
            if (!u) {
                if (live) {
                    setRentals([]);
                    setMyTickets([]);
                    setLoading(false);
                }
                return;
            }
            if (live) {
                setLoading(true);
                setError("");
            }
            try {
                const [r, ticketsRes] = await Promise.all([
                    authenticatedFetch(
                        `${API}/api/diy/rental-requests/renter/${encodeURIComponent(u.uid)}`,
                        { cache: "no-store" }
                    ),
                    authenticatedFetch(`${API}/api/admin/tickets/mine`, { cache: "no-store" }),
                ]);
                const data = await r.json().catch(() => ({}));
                if (!r.ok) throw new Error(data.detail || "Failed to load rentals.");
                if (live) {
                    setRentals(Array.isArray(data.results) ? data.results : []);
                    if (ticketsRes.ok) {
                        const tData = await ticketsRes.json().catch(() => ({}));
                        const list: UserTicket[] = Array.isArray(tData.tickets)
                            ? tData.tickets
                            : [];
                        setMyTickets(
                            list.filter((t) => t.source === "tool_rental" || Boolean(t.rental_id))
                        );
                    }
                }
            } catch (e) {
                if (live)
                    setError(
                        e instanceof Error ? e.message : "Unable to load rentals."
                    );
            } finally {
                if (live) setLoading(false);
            }
        });
        return () => {
            live = false;
            unsub();
        };
    }, []);

    const eligible = (r: Rental) =>
        !r.handoff_issue_open && (r.status === "pending" || r.status === "approved");

    const cancel = async () => {
        if (!toCancel || busy) return;
        const u = auth.currentUser;
        if (!u || u.uid !== toCancel.renter_id) {
            setError("Sign in as the borrower to cancel.");
            setToCancel(null);
            return;
        }
        setBusy(true);
        setError("");
        try {
            const r = await authenticatedFetch(
                `${API}/api/diy/rental-requests/${encodeURIComponent(
                    toCancel.id
                )}/borrower-cancel?renter_id=${encodeURIComponent(u.uid)}`,
                { method: "PATCH" }
            );
            const data = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(data.detail || "Could not cancel rental.");
            setRentals((old) =>
                old.map((v) =>
                    v.id === toCancel.id ? { ...v, status: "cancelled" } : v
                )
            );
            setToCancel(null);
            setSuccess("Rental cancelled, authorization hold voided, and moved to history.");
            await load();
        } catch (e) {
            setError(e instanceof Error ? e.message : "Cancellation failed");
        } finally {
            setBusy(false);
        }
    };

    const openIssueModal = (r: Rental) => {
        setIssueRental(r);
        setIssueCategory("Tool Condition / Malfunction");
        setIssueSubject(`Issue with ${r.tool_name}`);
        setIssueDescription("");
        setUploadedPhotos([]);
        setIssueError("");
    };

    const handleAttachImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (!file.type.startsWith("image/")) {
            setIssueError("Please choose an image file.");
            return;
        }
        setUploadingPhoto(true);
        setIssueError("");
        try {
            const url = await uploadToCloudinary(file);
            setUploadedPhotos((prev) => [...prev, url]);
        } catch (err) {
            setIssueError(err instanceof Error ? err.message : "Image upload failed.");
        } finally {
            setUploadingPhoto(false);
            e.target.value = "";
        }
    };

    const qrStageForRental = (r: Rental): HandoffStage | null => {
        const hasPickupPhoto = Boolean(
            r.pickup_borrower_evidence?.photo_url ||
            r.pickup_borrower_evidence?.photo_urls?.length
        );
        const hasReturnPhoto = Boolean(
            r.return_borrower_evidence?.photo_url ||
            r.return_borrower_evidence?.photo_urls?.length
        );
        if (r.status === "pickup_pending" && !hasPickupPhoto) {
            return "pickup_borrower";
        }
        if (r.status === "active" && !hasReturnPhoto) {
            return "return_borrower";
        }
        return null;
    };

    const syncRentalEvidenceIntoReport = async () => {
        await load();
        if (!issueRental) return;
        const u = auth.currentUser;
        if (!u) return;
        const res = await authenticatedFetch(
            `${API}/api/diy/rental-requests/renter/${encodeURIComponent(u.uid)}`,
            { cache: "no-store" }
        );
        const data = await res.json().catch(() => ({}));
        const fresh = (Array.isArray(data.results) ? data.results : []).find(
            (item: Rental) => item.id === issueRental.id
        );
        if (fresh) {
            setIssueRental(fresh);
            const evUrls = [
                ...(fresh.pickup_borrower_evidence?.photo_urls || []),
                fresh.pickup_borrower_evidence?.photo_url,
                ...(fresh.return_borrower_evidence?.photo_urls || []),
                fresh.return_borrower_evidence?.photo_url,
            ].filter((x): x is string => Boolean(x));
            setUploadedPhotos((prev) => [...new Set([...prev, ...evUrls])]);
        }
    };

    const submitToolIssue = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!issueRental || issueBusy) return;
        const u = auth.currentUser;
        if (!u) {
            setIssueError("Please sign in to report an issue.");
            return;
        }
        if (issueSubject.trim().length < 3) {
            setIssueError("Please enter a short summary of the issue.");
            return;
        }
        if (issueDescription.trim().length < 10) {
            setIssueError("Please provide at least 10 characters describing what happened.");
            return;
        }

        const evidenceUrls = [
            ...uploadedPhotos,
            issueRental.pickup_owner_evidence?.photo_url,
            issueRental.pickup_borrower_evidence?.photo_url,
            ...(issueRental.pickup_borrower_evidence?.photo_urls || []),
            issueRental.return_borrower_evidence?.photo_url,
            ...(issueRental.return_borrower_evidence?.photo_urls || []),
            issueRental.return_owner_evidence?.photo_url,
        ].filter((url): url is string => Boolean(url));

        setIssueBusy(true);
        setIssueError("");
        try {
            const res = await authenticatedFetch(`${API}/api/admin/tickets`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    source: "tool_rental",
                    category: issueCategory,
                    subject: issueSubject.trim(),
                    description: issueDescription.trim(),
                    rental_id: issueRental.id,
                    tool_id: issueRental.listing_id,
                    tool_name: issueRental.tool_name,
                    other_party_uid: issueRental.owner_id,
                    evidence_urls: [...new Set(evidenceUrls)],
                    context: {
                        rental_status: issueRental.status,
                        start_date: issueRental.start_date,
                        end_date: issueRental.end_date,
                        renter_name: issueRental.renter_name,
                        seller_name: issueRental.seller_name,
                        deposit: issueRental.deposit,
                        deposit_status: issueRental.deposit_status,
                        handoff_issue: issueRental.handoff_issue || null,
                        pickup_owner_notes: issueRental.pickup_owner_evidence?.notes || null,
                        pickup_borrower_notes: issueRental.pickup_borrower_evidence?.notes || null,
                        return_borrower_notes: issueRental.return_borrower_evidence?.notes || null,
                        return_owner_notes: issueRental.return_owner_evidence?.notes || null,
                    },
                }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(
                    typeof data.detail === "string"
                        ? data.detail
                        : "Could not submit issue report."
                );
            }
            setIssueRental(null);
            setUploadedPhotos([]);
            setSuccess(
                `Issue reported for ${issueRental.tool_name}. An admin and the involved party will be notified.`
            );
            await load();
        } catch (err) {
            setIssueError(
                err instanceof Error ? err.message : "Failed to submit issue report."
            );
        } finally {
            setIssueBusy(false);
        }
    };

    const groups = useMemo(
        () => ({
            pending: rentals.filter((r) => r.status === "pending"),
            upcoming: rentals.filter(
                (r) => r.status === "approved" && r.start_date > now
            ),
            current: rentals.filter(
                (r) =>
                    ["pickup_pending", "active", "return_pending"].includes(r.status) ||
                    (r.status === "approved" && r.start_date <= now)
            ),
            history: rentals.filter((r) =>
                ["completed", "cancelled", "rejected"].includes(r.status)
            ),
        }),
        [rentals, now]
    );

    const card = (r: Rental) => {
        const overdue =
            ["active", "pickup_pending"].includes(r.status) && r.end_date < now;
        const badge = rentalStatusStyles(r.status, overdue);
        const StatusIcon = badge.icon;
        const payBadge = getPaymentBadge(r);
        const isConcluded = ["completed", "cancelled", "rejected"].includes(
            r.status
        );

        return (
            <article
                key={r.id}
                className="overflow-hidden rounded-2xl border bg-white shadow-sm"
            >
                <div className="flex flex-col md:flex-row">
                    <div className="flex h-48 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gray-100 md:h-52 md:w-52 md:self-start">
                        {r.photo_urls?.[0] ? (
                            <img
                                src={r.photo_urls[0]}
                                alt={r.tool_name}
                                className="h-full w-full object-contain"
                            />
                        ) : (
                            <Package size={48} className="text-gray-300" />
                        )}
                    </div>
                    <div className="min-w-0 flex-1 p-5">
                        <div className="flex flex-wrap items-start justify-between gap-4">
                            <div>
                                <p className="text-xs font-bold uppercase tracking-wide text-blue-600">
                                    ToolDrop Rental
                                </p>
                                <h3 className="mt-1 text-xl font-bold text-[#001F3F]">
                                    {r.tool_name}
                                </h3>
                                <p className="mt-1 text-sm text-gray-600">
                                    Owner: <strong>{r.seller_name}</strong>
                                </p>
                                {r.location && (
                                    <p className="text-sm text-gray-500">{r.location}</p>
                                )}
                            </div>

                            <div className="flex flex-col items-end gap-2">
                                <span
                                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${badge.className}`}
                                >
                                    <StatusIcon size={13} />
                                    {overdue
                                        ? "Overdue — Tool Not Yet Confirmed Returned"
                                        : statusLabel[r.status]}
                                </span>

                                <span
                                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${payBadge.className}`}
                                >
                                    <ShieldCheck size={13} />
                                    {payBadge.label}
                                </span>
                            </div>
                        </div>

                        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            {[
                                ["Start", fmt(r.start_date)],
                                ["Return by", fmt(r.end_date)],
                                ["Rental total", usd(r.rental_price)],
                                ["Deposit", usd(r.deposit)],
                            ].map(([key, val]) => (
                                <div key={key} className="rounded-xl bg-gray-50 p-3">
                                    <p className="text-xs font-semibold uppercase text-gray-400">
                                        {key}
                                    </p>
                                    <p className="mt-1 text-sm font-semibold text-gray-800">
                                        {val}
                                    </p>
                                </div>
                            ))}
                        </div>

                        {/* Authorization / Billing Reference Strip */}
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600">
                            <div className="flex flex-wrap items-center gap-3">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                                    <CreditCard size={14} className="text-[#001F3F]" />
                                    {r.card_brand || "Card"} •••• {r.card_last4 || "4242"}
                                </span>
                                {r.authorization_ref && (
                                    <span className="font-mono text-slate-500">
                                        Ref: {r.authorization_ref}
                                    </span>
                                )}
                            </div>

                            {isConcluded && (
                                <Link
                                    href={`/payments?tab=receipts&rental=${encodeURIComponent(r.id)}`}
                                    className="inline-flex items-center gap-1 font-semibold text-[#001F3F] hover:underline"
                                >
                                    <Receipt size={13} />
                                    View Receipt
                                </Link>
                            )}
                        </div>

                        {r.status === "approved" && (
                            <p className="mt-4 rounded-xl bg-blue-50 p-3 text-sm text-blue-800">
                                Pickup is not confirmed. You may cancel until the owner starts
                                the physical handoff.
                            </p>
                        )}
                        {r.status === "active" && (
                            <p className="mt-4 rounded-xl bg-green-50 p-3 text-sm text-green-800">
                                You have this tool. Only report its return after physically
                                giving it back to the owner.
                            </p>
                        )}
                        {r.status === "pending" && (
                            <p className="mt-4 text-sm text-gray-500">
                                Waiting for the tool owner to approve or reject your request.
                            </p>
                        )}

                        <RentalMessages
                            rentalId={r.id}
                            actorId={auth.currentUser?.uid || ""}
                            role="borrower"
                            counterpartName={r.seller_name}
                            rentalStatus={r.status}
                            open={openThreadId === r.id}
                            onToggle={() =>
                                setOpenThreadId((prev) => (prev === r.id ? null : r.id))
                            }
                        />

                        <RentalHandoffInstructions rentalId={r.id} status={r.status} />
                        <RentalHandoffControls
                            rental={r}
                            role="borrower"
                            onUpdated={load}
                        />
                        <RentalExtensionControls rental={r} onUpdated={load} />
                        <RentalConditionReport
                            rental={r}
                            actorId={auth.currentUser?.uid || ""}
                            role="borrower"
                            onUpdate={load}
                        />

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                            <button
                                type="button"
                                onClick={() => openIssueModal(r)}
                                className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-800 transition hover:bg-amber-100"
                            >
                                <Flag size={15} />
                                Report an issue with the tool
                            </button>

                            {eligible(r) && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setError("");
                                        setToCancel(r);
                                    }}
                                    className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700"
                                >
                                    <XCircle size={16} />
                                    {r.status === "pending"
                                        ? "Cancel Request"
                                        : "Cancel Reservation"}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </article>
        );
    };

    const section = (name: string, caption: string, items: Rental[]) => (
        <section>
            <div className="mb-5 flex items-end justify-between gap-3">
                <div>
                    <h2 className="text-xl font-bold text-[#001F3F]">{name}</h2>
                    <p className="mt-1 text-sm text-gray-500">{caption}</p>
                </div>
                <span className="rounded-full bg-gray-100 px-3 py-1 text-sm font-semibold">
                    {items.length}
                </span>
            </div>
            {items.length ? (
                <div className="space-y-4">{items.map(card)}</div>
            ) : (
                <div className="rounded-2xl border border-dashed bg-white p-8 text-center text-sm text-gray-500">
                    No rentals in this section.
                </div>
            )}
        </section>
    );

    const summaries = [
        { name: "Pending", count: groups.pending.length, Icon: Clock },
        { name: "Upcoming", count: groups.upcoming.length, Icon: CalendarDays },
        { name: "In progress", count: groups.current.length, Icon: Package },
        { name: "History", count: groups.history.length, Icon: CheckCircle2 },
    ];

    const activeQrStage = issueRental ? qrStageForRental(issueRental) : null;

    return (
        <div className="mx-auto max-w-7xl p-4 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <p className="text-sm font-semibold uppercase tracking-wider text-blue-600">
                        ToolDrop
                    </p>
                    <h1 className="mt-1 text-3xl font-bold text-[#001F3F]">My Rentals</h1>
                    <p className="mt-2 max-w-2xl text-gray-500">
                        Manage requests, confirm physically receiving tools, and report when
                        you actually return them.
                    </p>
                </div>

                <Link
                    href="/payments?tab=receipts"
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-[#001F3F] shadow-xs transition hover:bg-slate-50"
                >
                    <Receipt size={16} />
                    Payment &amp; Receipts
                </Link>
            </div>

            {error && (
                <div
                    role="alert"
                    className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700"
                >
                    {error}
                </div>
            )}
            {success && (
                <div
                    role="status"
                    className="mt-6 rounded-xl border border-green-200 bg-green-50 p-4 text-green-700"
                >
                    {success}
                </div>
            )}

            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {summaries.map(({ name, count, Icon }) => (
                    <div key={name} className="rounded-2xl border bg-white p-5 shadow-sm">
                        <Icon className="text-[#001F3F]" size={22} />
                        <p className="mt-4 text-sm text-gray-500">{name}</p>
                        <p className="mt-1 text-2xl font-bold text-[#001F3F]">{count}</p>
                    </div>
                ))}
            </div>

            {loading ? (
                <div className="mt-8 flex justify-center rounded-2xl border bg-white p-12 text-gray-500">
                    <Loader2 className="mr-3 animate-spin" />
                    Loading your rentals...
                </div>
            ) : rentals.length === 0 ? (
                <div className="mt-8 rounded-2xl border bg-white p-12 text-center">
                    <h2 className="text-xl font-bold">No rentals yet</h2>
                    <Link
                        href="/tooldrop"
                        className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#001F3F] px-5 py-3 text-white"
                    >
                        <Search size={17} /> Browse ToolDrop
                    </Link>
                </div>
            ) : (
                <div className="mt-10 space-y-10">
                    {section(
                        "Pickup & Drop-off — In Progress",
                        "Pickup and return confirmations remain visible even after the scheduled dates.",
                        groups.current
                    )}
                    {section(
                        "Upcoming Rentals",
                        "Approved reservations that have not started yet.",
                        groups.upcoming
                    )}
                    {section("Pending Requests", "Waiting for approval.", groups.pending)}
                    {section(
                        "Rental History",
                        "Completed, rejected, and cancelled rentals.",
                        groups.history
                    )}
                </div>
            )}

            {myTickets.length > 0 && (
                <section className="mt-12">
                    <h2 className="text-xl font-bold text-[#001F3F]">
                        Reported Rental Issues &amp; Disputes
                    </h2>
                    <p className="mt-1 text-sm text-gray-500">
                        Track admin review updates, follow-up notes, and resolutions.
                    </p>
                    <div className="mt-4 space-y-3">
                        {myTickets.map((t) => (
                            <div
                                key={t.id}
                                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h3 className="font-bold text-slate-900">{t.subject}</h3>
                                    <span className="rounded-full bg-blue-50 px-3 py-0.5 text-xs font-semibold capitalize text-[#001F3F]">
                                        {t.status.replace("_", " ")}
                                    </span>
                                </div>
                                <p className="mt-1 text-xs text-slate-500">
                                    {t.category} {t.tool_name ? `· ${t.tool_name}` : ""}
                                </p>
                                {t.resolution_summary && (
                                    <p className="mt-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900">
                                        <strong>Resolution:</strong> {t.resolution_summary}
                                    </p>
                                )}
                                {t.follow_ups && t.follow_ups.length > 0 && (
                                    <div className="mt-2 space-y-1.5">
                                        {t.follow_ups.map((fu, i) => (
                                            <p
                                                key={i}
                                                className="rounded-xl bg-slate-50 p-2.5 text-xs text-slate-700"
                                            >
                                                <strong>Admin follow-up:</strong> {fu.message}
                                            </p>
                                        ))}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                </section>
            )}

            {toCancel && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="cancel-title"
                        className="viewport-panel w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
                    >
                        <div className="flex items-center gap-2 text-red-700">
                            <AlertTriangle />
                            <h2 id="cancel-title" className="text-xl font-bold">
                                Cancel Reservation?
                            </h2>
                        </div>
                        <p className="mt-4 font-semibold">{toCancel.tool_name}</p>
                        <p className="mt-2 text-sm text-gray-600">
                            {fmt(toCancel.start_date)} – {fmt(toCancel.end_date)}
                        </p>
                        <p className="mt-3 text-sm text-gray-600">
                            This will void your simulated authorization hold, notify the
                            owner, and move the rental to history.
                        </p>
                        <div className="mt-6 flex justify-end gap-3">
                            <button
                                disabled={busy}
                                onClick={() => setToCancel(null)}
                                className="rounded-xl border px-4 py-2.5 font-semibold"
                            >
                                Keep
                            </button>
                            <button
                                disabled={busy}
                                onClick={cancel}
                                className="rounded-xl bg-red-600 px-4 py-2.5 font-semibold text-white disabled:opacity-50"
                            >
                                {busy ? "Cancelling..." : "Confirm Cancellation"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {issueRental && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <form
                        onSubmit={submitToolIssue}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="issue-modal-title"
                        className="viewport-panel relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
                    >
                        <button
                            type="button"
                            onClick={() => setIssueRental(null)}
                            className="absolute right-4 top-4 rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            aria-label="Close"
                        >
                            <X size={18} />
                        </button>

                        <div className="flex items-center gap-2 text-amber-700">
                            <Flag size={20} />
                            <h2 id="issue-modal-title" className="text-xl font-bold text-[#001F3F]">
                                Report an Issue with the Tool
                            </h2>
                        </div>

                        <p className="mt-2 text-xs text-slate-500">
                            Rental: <strong>{issueRental.tool_name}</strong> · Owner:{" "}
                            <strong>{issueRental.seller_name}</strong> ({fmt(issueRental.start_date)} –{" "}
                            {fmt(issueRental.end_date)})
                        </p>

                        <div className="mt-4 space-y-4">
                            <div>
                                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                                    Issue Category
                                </label>
                                <select
                                    value={issueCategory}
                                    onChange={(e) => setIssueCategory(e.target.value)}
                                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#001F3F]"
                                >
                                    <option value="Tool Condition / Malfunction">
                                        Tool Condition / Malfunction
                                    </option>
                                    <option value="Missing Parts or Accessories">
                                        Missing Parts or Accessories
                                    </option>
                                    <option value="Pickup / Drop-off Handoff Dispute">
                                        Pickup / Drop-off Handoff Dispute
                                    </option>
                                    <option value="Deposit / Late Fee Dispute">
                                        Deposit / Late Fee Dispute
                                    </option>
                                    <option value="Safety Concern">Safety Concern</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                                    Summary
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={issueSubject}
                                    onChange={(e) => setIssueSubject(e.target.value)}
                                    placeholder="Brief summary of the tool or rental issue"
                                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#001F3F]"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                                    Details for Admin Review
                                </label>
                                <textarea
                                    rows={3}
                                    required
                                    value={issueDescription}
                                    onChange={(e) => setIssueDescription(e.target.value)}
                                    placeholder="Describe what happened, when you noticed it, and any communication with the owner."
                                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#001F3F]"
                                />
                            </div>

                            {/* Upload Image + QR Code Photo Option */}
                            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                                <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                                    Attach Photo Evidence
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500">
                                    Upload a photo from this device or scan a QR code with your phone.
                                </p>

                                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100">
                                        {uploadingPhoto ? (
                                            <Loader2 size={14} className="animate-spin" />
                                        ) : (
                                            <ImagePlus size={14} />
                                        )}
                                        {uploadingPhoto ? "Uploading..." : "Upload Image"}
                                        <input
                                            type="file"
                                            accept="image/*"
                                            onChange={handleAttachImageFile}
                                            className="hidden"
                                        />
                                    </label>

                                    {activeQrStage && auth.currentUser && (
                                        <div className="[&>button]:mt-0">
                                            <QRHandoffButton
                                                rentalId={issueRental.id}
                                                actorId={auth.currentUser.uid}
                                                stage={activeQrStage}
                                                label="Upload via QR"
                                                onUploaded={() => void syncRentalEvidenceIntoReport()}
                                            />
                                        </div>
                                    )}
                                </div>

                                {uploadedPhotos.length > 0 && (
                                    <div className="mt-3 flex flex-wrap gap-2">
                                        {uploadedPhotos.map((url, idx) => (
                                            <div key={`${url}-${idx}`} className="relative h-16 w-16 overflow-hidden rounded-lg border bg-white">
                                                <img
                                                    src={url}
                                                    alt={`Attachment ${idx + 1}`}
                                                    className="h-full w-full object-cover"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setUploadedPhotos((prev) =>
                                                            prev.filter((_, i) => i !== idx)
                                                        )
                                                    }
                                                    aria-label="Remove photo"
                                                    className="absolute right-0.5 top-0.5 rounded-full bg-black/70 p-0.5 text-white"
                                                >
                                                    <X size={11} />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>

                        {issueError && (
                            <p role="alert" className="mt-3 text-sm font-medium text-red-600">
                                {issueError}
                            </p>
                        )}

                        <div className="mt-6 flex justify-end gap-3">
                            <button
                                type="button"
                                disabled={issueBusy}
                                onClick={() => setIssueRental(null)}
                                className="rounded-xl border px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={issueBusy || uploadingPhoto}
                                className="inline-flex items-center gap-2 rounded-xl bg-[#001F3F] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#003366] disabled:opacity-50"
                            >
                                {issueBusy && <Loader2 size={15} className="animate-spin" />}
                                {issueBusy ? "Submitting..." : "Submit Report"}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
