"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { createPortal } from "react-dom";
import {
    AlertTriangle,
    CheckCircle2,
    CreditCard,
    FileText,
    Loader2,
    MapPin,
    Plus,
    Printer,
    Receipt,
    ShieldCheck,
    Trash2,
    X,
} from "lucide-react";

import { auth, db } from "@/lib/firebase";
import { authenticatedFetch } from "@/lib/authenticatedFetch";

const API = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

export type SavedPaymentMethod = {
    id: string;
    cardholderName: string;
    brand: string;
    last4: string;
    expiry: string;
    billingStreet: string;
    billingCity: string;
    billingState: string;
    billingZip: string;
    isDefault?: boolean;
};

type ConcludedRental = {
    id: string;
    listing_id: string;
    tool_name: string;
    seller_name: string;
    location?: string;
    start_date: string;
    end_date: string;
    daily_rate?: number;
    rental_days?: number;
    base_rental_price?: number;
    extension_charges?: number;
    rental_price: number;
    deposit: number;
    late_fee?: number;
    late_days?: number;
    total_with_deposit?: number;
    authorized_total?: number;
    authorization_ref?: string;
    card_last4?: string;
    card_brand?: string;
    billing_address?: string;
    payment_status?: string;
    deposit_status?: string;
    status: "completed" | "cancelled" | "rejected" | string;
    cancellation_reason?: string;
    created_at?: string;
    return_owner_confirmed_at?: string;
};

function detectCardBrand(digits: string) {
    if (digits.startsWith("4")) return "Visa";
    if (/^5[1-5]/.test(digits) || /^2[2-7]/.test(digits)) return "Mastercard";
    if (/^3[47]/.test(digits)) return "Amex";
    if (/^6(?:011|5)/.test(digits)) return "Discover";
    return "Card";
}

function formatCardNumber(raw: string) {
    const digits = raw.replace(/\D/g, "").slice(0, 16);
    return digits.replace(/(\d{4})(?=\d)/g, "$1 ");
}

function formatExpiry(raw: string) {
    const digits = raw.replace(/\D/g, "").slice(0, 4);
    if (digits.length <= 2) return digits;
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

function fmtDate(iso?: string) {
    if (!iso) return "—";
    const datePart = iso.slice(0, 10);
    const [y, m, d] = datePart.split("-").map(Number);
    if (!y || !m || !d) return iso;
    return new Date(y, m - 1, d).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
    });
}

function usd(value?: number) {
    return `$${Number(value || 0).toFixed(2)}`;
}

function PaymentsHubContent() {
    const searchParams = useSearchParams();
    const initialTab = searchParams.get("tab") === "receipts" ? "receipts" : "methods";
    const highlightRentalId = searchParams.get("rental") || "";

    const [activeTab, setActiveTab] = useState<"methods" | "receipts">(initialTab);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    const [methods, setMethods] = useState<SavedPaymentMethod[]>([]);
    const [showAddForm, setShowAddForm] = useState(false);

    // Always starts blank
    const [cardholderName, setCardholderName] = useState("");
    const [cardNumber, setCardNumber] = useState("");
    const [expiry, setExpiry] = useState("");
    const [cvv, setCvv] = useState("");
    const [billingStreet, setBillingStreet] = useState("");
    const [billingCity, setBillingCity] = useState("");
    const [billingState, setBillingState] = useState("");
    const [billingZip, setBillingZip] = useState("");

    // Receipts state
    const [receipts, setReceipts] = useState<ConcludedRental[]>([]);
    const [selectedReceipt, setSelectedReceipt] = useState<ConcludedRental | null>(null);

    useEffect(() => {
        setActiveTab(searchParams.get("tab") === "receipts" ? "receipts" : "methods");
    }, [searchParams]);

    useEffect(() => {
        let active = true;
        const unsub = onAuthStateChanged(auth, async (user) => {
            if (!user) {
                if (active) {
                    setMethods([]);
                    setReceipts([]);
                    setLoading(false);
                }
                return;
            }

            try {
                setLoading(true);
                setError("");

                const [userSnap, rentalsRes] = await Promise.all([
                    getDoc(doc(db, "users", user.uid)),
                    authenticatedFetch(
                        `${API}/api/diy/rental-requests/renter/${encodeURIComponent(user.uid)}`,
                        { cache: "no-store" }
                    ),
                ]);

                if (!active) return;

                if (userSnap.exists()) {
                    const saved = userSnap.data().paymentMethods;
                    setMethods(Array.isArray(saved) ? saved : []);
                } else {
                    setMethods([]);
                }

                const rentalsData = await rentalsRes.json().catch(() => ({}));
                if (rentalsRes.ok && Array.isArray(rentalsData.results)) {
                    const concluded = rentalsData.results.filter((r: ConcludedRental) =>
                        ["completed", "cancelled", "rejected"].includes(r.status)
                    );
                    setReceipts(concluded);

                    if (highlightRentalId) {
                        const match = concluded.find((r: ConcludedRental) => r.id === highlightRentalId);
                        if (match) setSelectedReceipt(match);
                    }
                }
            } catch (err) {
                console.error("Failed to load payment hub:", err);
                if (active) setError("Unable to load payment methods and receipts.");
            } finally {
                if (active) setLoading(false);
            }
        });

        return () => {
            active = false;
            unsub();
        };
    }, [highlightRentalId]);

    const resetCardForm = () => {
        setCardholderName("");
        setCardNumber("");
        setExpiry("");
        setCvv("");
        setBillingStreet("");
        setBillingCity("");
        setBillingState("");
        setBillingZip("");
    };

    const persistMethods = async (nextMethods: SavedPaymentMethod[]) => {
        const user = auth.currentUser;
        if (!user) throw new Error("You must be signed in.");
        await setDoc(
            doc(db, "users", user.uid),
            { paymentMethods: nextMethods },
            { merge: true }
        );
        setMethods(nextMethods);
    };

    const handleAddCard = async (event: FormEvent) => {
        event.preventDefault();
        setError("");
        setSuccess("");

        const digits = cardNumber.replace(/\D/g, "");
        if (digits.length < 13 || digits.length > 16) {
            setError("Enter a valid 13–16 digit card number.");
            return;
        }
        if (!/^\d{2}\/\d{2}$/.test(expiry)) {
            setError("Enter a valid expiration date (MM/YY).");
            return;
        }
        if (!/^\d{3,4}$/.test(cvv)) {
            setError("Enter a valid 3- or 4-digit security code.");
            return;
        }
        if (
            !cardholderName.trim() ||
            !billingStreet.trim() ||
            !billingCity.trim() ||
            !/^[A-Za-z]{2}$/.test(billingState.trim()) ||
            !/^\d{5}$/.test(billingZip.trim())
        ) {
            setError("Complete the cardholder name and full 5-digit ZIP billing address.");
            return;
        }

        setSaving(true);
        try {
            const newCard: SavedPaymentMethod = {
                id: `pm_${Date.now()}`,
                cardholderName: cardholderName.trim(),
                brand: detectCardBrand(digits),
                last4: digits.slice(-4),
                expiry,
                billingStreet: billingStreet.trim(),
                billingCity: billingCity.trim(),
                billingState: billingState.trim().toUpperCase(),
                billingZip: billingZip.trim(),
                isDefault: methods.length === 0,
            };

            await persistMethods([...methods, newCard]);
            resetCardForm();
            setShowAddForm(false);
            setSuccess("Payment method added.");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not save payment method.");
        } finally {
            setSaving(false);
        }
    };

    const handleSetDefault = async (id: string) => {
        setError("");
        try {
            const updated = methods.map((m) => ({ ...m, isDefault: m.id === id }));
            await persistMethods(updated);
            setSuccess("Default payment method updated.");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not update default card.");
        }
    };

    const handleRemoveCard = async (id: string) => {
        setError("");
        try {
            const remaining = methods.filter((m) => m.id !== id);
            if (remaining.length > 0 && !remaining.some((m) => m.isDefault)) {
                remaining[0].isDefault = true;
            }
            await persistMethods(remaining);
            setSuccess("Payment method removed.");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not remove payment method.");
        }
    };

    return (
        <div className="mx-auto max-w-5xl px-5 py-7 sm:px-8 sm:py-9">
            <div>
                <p className="text-sm font-semibold uppercase tracking-wider text-blue-600">
                    ToolDrop Billing
                </p>
                <h1 className="mt-1 text-3xl font-bold text-[#001F3F] sm:text-4xl">
                    Payment &amp; Receipts
                </h1>
                <p className="mt-2 max-w-2xl text-sm text-slate-500 sm:text-base">
                    Manage your payment methods for ToolDrop holds and view itemized receipts for concluded rentals.
                </p>
            </div>

            {/* TABS */}
            <div className="mt-6 flex gap-2 border-b border-slate-200">
                <button
                    type="button"
                    onClick={() => {
                        setActiveTab("methods");
                        setError("");
                        setSuccess("");
                    }}
                    className={`flex items-center gap-2 border-b-2 px-5 py-3 text-sm font-semibold transition ${
                        activeTab === "methods"
                            ? "border-[#001F3F] text-[#001F3F]"
                            : "border-transparent text-slate-500 hover:text-slate-900"
                    }`}
                >
                    <CreditCard size={17} />
                    Payment Methods
                </button>

                <button
                    type="button"
                    onClick={() => {
                        setActiveTab("receipts");
                        setError("");
                        setSuccess("");
                    }}
                    className={`flex items-center gap-2 border-b-2 px-5 py-3 text-sm font-semibold transition ${
                        activeTab === "receipts"
                            ? "border-[#001F3F] text-[#001F3F]"
                            : "border-transparent text-slate-500 hover:text-slate-900"
                    }`}
                >
                    <Receipt size={17} />
                    Receipts
                    {receipts.length > 0 && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700">
              {receipts.length}
            </span>
                    )}
                </button>
            </div>

            {error && (
                <div className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                    {error}
                </div>
            )}

            {success && (
                <div className="mt-6 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
                    <CheckCircle2 size={17} />
                    {success}
                </div>
            )}

            {loading ? (
                <div className="mt-8 flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-12 text-slate-500">
                    <Loader2 size={22} className="mr-3 animate-spin text-[#001F3F]" />
                    Loading billing details...
                </div>
            ) : activeTab === "methods" ? (
                <div className="mt-6 space-y-6">
                    <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-4 text-sm text-slate-700">
                        <span className="font-semibold text-[#001F3F]">Simulated Checkout Mode:</span>{" "}
                        Cards saved here are used to authorize ToolDrop rental holds and extensions. No real bank charges are processed.
                    </div>

                    <div className="flex items-center justify-between">
                        <h2 className="text-lg font-bold text-[#001F3F]">Saved Cards</h2>
                        {!showAddForm && (
                            <button
                                type="button"
                                onClick={() => {
                                    resetCardForm();
                                    setError("");
                                    setShowAddForm(true);
                                }}
                                className="inline-flex items-center gap-2 rounded-xl bg-[#001F3F] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#003366]"
                            >
                                <Plus size={16} />
                                Add Payment Method
                            </button>
                        )}
                    </div>

                    {showAddForm && (
                        <form
                            onSubmit={handleAddCard}
                            className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
                        >
                            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                                <h3 className="text-lg font-bold text-[#001F3F]">
                                    Add Card &amp; Billing Address
                                </h3>
                                <button
                                    type="button"
                                    onClick={() => {
                                        resetCardForm();
                                        setShowAddForm(false);
                                    }}
                                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                >
                                    <X size={19} />
                                </button>
                            </div>

                            <div className="mt-5 grid gap-4 sm:grid-cols-2">
                                <div className="sm:col-span-2">
                                    <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                                        Cardholder Name
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={cardholderName}
                                        onChange={(e) => setCardholderName(e.target.value)}
                                        placeholder="Name on card"
                                        className="mt-1.5 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-[#001F3F]"
                                    />
                                </div>

                                <div className="sm:col-span-2">
                                    <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                                        Card Number
                                    </label>
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        required
                                        value={cardNumber}
                                        onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
                                        placeholder="0000 0000 0000 0000"
                                        className="mt-1.5 w-full rounded-xl border border-slate-300 px-4 py-2.5 font-mono text-sm outline-none focus:border-[#001F3F]"
                                    />
                                </div>

                                <div>
                                    <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                                        Expiration (MM/YY)
                                    </label>
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        required
                                        value={expiry}
                                        onChange={(e) => setExpiry(formatExpiry(e.target.value))}
                                        placeholder="MM/YY"
                                        className="mt-1.5 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-[#001F3F]"
                                    />
                                </div>

                                <div>
                                    <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                                        Security Code (CVV)
                                    </label>
                                    <input
                                        type="password"
                                        inputMode="numeric"
                                        maxLength={4}
                                        required
                                        value={cvv}
                                        onChange={(e) => setCvv(e.target.value.replace(/\D/g, "").slice(0, 4))}
                                        placeholder="•••"
                                        className="mt-1.5 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-[#001F3F]"
                                    />
                                </div>

                                <div className="sm:col-span-2 border-t border-slate-100 pt-3">
                                    <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#001F3F]">
                                        <MapPin size={14} /> Billing Address
                                    </p>
                                </div>

                                <div className="sm:col-span-2">
                                    <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                                        Street Address
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={billingStreet}
                                        onChange={(e) => setBillingStreet(e.target.value)}
                                        placeholder="123 Main St"
                                        className="mt-1.5 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-[#001F3F]"
                                    />
                                </div>

                                <div>
                                    <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                                        City
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={billingCity}
                                        onChange={(e) => setBillingCity(e.target.value)}
                                        placeholder="Farmingdale"
                                        className="mt-1.5 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-[#001F3F]"
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                                            State
                                        </label>
                                        <input
                                            type="text"
                                            maxLength={2}
                                            required
                                            value={billingState}
                                            onChange={(e) =>
                                                setBillingState(
                                                    e.target.value.replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase()
                                                )
                                            }
                                            placeholder="NY"
                                            className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm uppercase outline-none focus:border-[#001F3F]"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                                            ZIP Code
                                        </label>
                                        <input
                                            type="text"
                                            inputMode="numeric"
                                            maxLength={5}
                                            required
                                            value={billingZip}
                                            onChange={(e) =>
                                                setBillingZip(e.target.value.replace(/\D/g, "").slice(0, 5))
                                            }
                                            placeholder="11735"
                                            className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#001F3F]"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="mt-6 flex justify-end gap-3 border-t border-slate-100 pt-4">
                                <button
                                    type="button"
                                    onClick={() => {
                                        resetCardForm();
                                        setShowAddForm(false);
                                    }}
                                    className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={saving}
                                    className="inline-flex items-center gap-2 rounded-xl bg-[#001F3F] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#003366] disabled:opacity-50"
                                >
                                    {saving && <Loader2 size={15} className="animate-spin" />}
                                    Save Card
                                </button>
                            </div>
                        </form>
                    )}

                    {methods.length === 0 && !showAddForm ? (
                        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
                            <CreditCard size={30} className="mx-auto text-slate-300" />
                            <h3 className="mt-3 text-lg font-bold text-slate-800">
                                No saved payment methods
                            </h3>
                            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                                Add a card and billing address here for faster ToolDrop checkout, or enter your details during rental checkout.
                            </p>
                        </div>
                    ) : (
                        <div className="grid gap-4 md:grid-cols-2">
                            {methods.map((method) => (
                                <div
                                    key={method.id}
                                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                                >
                                    <div>
                                        <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-bold text-[#001F3F]">
                        <CreditCard size={18} />
                          {method.brand} •••• {method.last4}
                      </span>
                                            {method.isDefault ? (
                                                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                          Default
                        </span>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => handleSetDefault(method.id)}
                                                    className="text-xs font-semibold text-blue-600 hover:underline"
                                                >
                                                    Set default
                                                </button>
                                            )}
                                        </div>

                                        <p className="mt-2 text-sm font-medium text-slate-700">
                                            {method.cardholderName} · Expires {method.expiry}
                                        </p>
                                        <p className="mt-1 text-xs text-slate-500">
                                            {method.billingStreet}, {method.billingCity}, {method.billingState}{" "}
                                            {method.billingZip}
                                        </p>
                                    </div>

                                    <div className="mt-4 flex justify-end border-t border-slate-100 pt-3">
                                        <button
                                            type="button"
                                            onClick={() => handleRemoveCard(method.id)}
                                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 hover:underline"
                                        >
                                            <Trash2 size={14} /> Remove
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            ) : (
                /* RECEIPTS TAB */
                <div className="mt-6 space-y-4">
                    {receipts.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
                            <FileText size={30} className="mx-auto text-slate-300" />
                            <h3 className="mt-3 text-lg font-bold text-slate-800">
                                No concluded rental receipts yet
                            </h3>
                            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                                Once a tool rental is returned and confirmed by the owner (or cancelled/declined), its full itemized receipt will appear here.
                            </p>
                            <Link
                                href="/rentals"
                                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#001F3F] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#003366]"
                            >
                                View My Rentals
                            </Link>
                        </div>
                    ) : (
                        receipts.map((rental) => {
                            const isCompleted = rental.status === "completed";
                            const depositReleased = rental.deposit_status === "released";
                            const depositReview = rental.deposit_status === "held_for_review";
                            const finalCharged = isCompleted
                                ? Number(rental.rental_price || 0) +
                                Number(rental.late_fee || 0) +
                                (depositReview ? Number(rental.deposit || 0) : 0)
                                : 0;

                            return (
                                <article
                                    key={rental.id}
                                    className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center"
                                >
                                    <div>
                                        <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-blue-600">
                        {rental.authorization_ref || `RCPT-${rental.id.slice(-6).toUpperCase()}`}
                      </span>
                                            <span
                                                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                                    isCompleted
                                                        ? depositReview
                                                            ? "bg-amber-50 text-amber-700"
                                                            : "bg-emerald-50 text-emerald-700"
                                                        : "bg-slate-100 text-slate-600"
                                                }`}
                                            >
                        {isCompleted
                            ? depositReview
                                ? "Completed · Deposit Under Review"
                                : depositReleased
                                    ? "Completed · Deposit Released"
                                    : "Completed"
                            : rental.status === "cancelled"
                                ? "Cancelled · Hold Voided"
                                : "Declined · Hold Voided"}
                      </span>
                                        </div>

                                        <h3 className="mt-1.5 text-lg font-bold text-[#001F3F]">
                                            {rental.tool_name}
                                        </h3>
                                        <p className="mt-0.5 text-sm text-slate-500">
                                            Owner: <strong className="text-slate-700">{rental.seller_name}</strong> ·{" "}
                                            {fmtDate(rental.start_date)} – {fmtDate(rental.end_date)}
                                        </p>
                                        {rental.card_last4 && (
                                            <p className="mt-1 text-xs text-slate-400">
                                                {rental.card_brand || "Card"} •••• {rental.card_last4}
                                            </p>
                                        )}
                                    </div>

                                    <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-3 sm:border-t-0 sm:pt-0">
                                        <div className="text-left sm:text-right">
                                            <p className="text-xs uppercase text-slate-400">
                                                {isCompleted ? "Final Settled" : "Authorized Hold"}
                                            </p>
                                            <p className="text-xl font-bold text-[#001F3F]">
                                                {isCompleted
                                                    ? usd(finalCharged)
                                                    : usd(rental.authorized_total ?? rental.total_with_deposit)}
                                            </p>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => setSelectedReceipt(rental)}
                                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-[#001F3F] transition hover:bg-blue-50"
                                        >
                                            <Receipt size={15} />
                                            View Receipt
                                        </button>
                                    </div>
                                </article>
                            );
                        })
                    )}
                </div>
            )}

            {/* ITEMIZED RECEIPT MODAL */}
            {selectedReceipt &&
                typeof document !== "undefined" &&
                createPortal(
                    <div
                        id="receipt-portal"
                        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
                    >
                        <div
                            id="printable-receipt"
                            className="max-h-[calc(100dvh_-_2rem)] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
                        >
                            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
                                <div>
                                    <p className="text-xs font-bold uppercase tracking-wider text-blue-600">
                                        MotorMate ToolDrop Receipt
                                    </p>
                                    <h2 className="mt-1 text-xl font-bold text-[#001F3F]">
                                        {selectedReceipt.tool_name}
                                    </h2>
                                    <p className="mt-0.5 text-xs text-slate-500">
                                        Reference:{" "}
                                        <span className="font-mono font-semibold text-slate-700">
                      {selectedReceipt.authorization_ref ||
                          `RCPT-${selectedReceipt.id.slice(-6).toUpperCase()}`}
                    </span>
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setSelectedReceipt(null)}
                                    className="no-print rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                    aria-label="Close receipt"
                                >
                                    <X size={20} />
                                </button>
                            </div>

                            <div className="mt-4 space-y-2 text-sm text-slate-600">
                                <div className="flex justify-between">
                                    <span>Tool Owner</span>
                                    <strong className="text-slate-900">
                                        {selectedReceipt.seller_name}
                                    </strong>
                                </div>
                                <div className="flex justify-between">
                                    <span>Rental Window</span>
                                    <strong className="text-slate-900">
                                        {fmtDate(selectedReceipt.start_date)} –{" "}
                                        {fmtDate(selectedReceipt.end_date)}
                                    </strong>
                                </div>
                                <div className="flex justify-between">
                                    <span>Payment Method</span>
                                    <strong className="text-slate-900">
                                        {selectedReceipt.card_brand || "Card"} ••••{" "}
                                        {selectedReceipt.card_last4 || "4242"}
                                    </strong>
                                </div>
                                {selectedReceipt.billing_address && (
                                    <div className="flex justify-between gap-4">
                                        <span>Billing Address</span>
                                        <span className="text-right font-medium text-slate-800">
                      {selectedReceipt.billing_address}
                    </span>
                                    </div>
                                )}
                            </div>

                            <div className="mt-5 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
                                <div className="flex justify-between text-slate-700">
                                    <span>Base Rental Subtotal</span>
                                    <span>
                    {usd(
                        selectedReceipt.base_rental_price ??
                        Number(selectedReceipt.rental_price || 0) -
                        Number(selectedReceipt.extension_charges || 0)
                    )}
                  </span>
                                </div>

                                {Number(selectedReceipt.extension_charges || 0) > 0 && (
                                    <div className="flex justify-between text-slate-700">
                                        <span>Approved Extension Charges</span>
                                        <span>+{usd(selectedReceipt.extension_charges)}</span>
                                    </div>
                                )}

                                {Number(selectedReceipt.late_fee || 0) > 0 && (
                                    <div className="flex justify-between text-red-600">
                                        <span>Late Return Fee ({selectedReceipt.late_days || 1}d)</span>
                                        <span>+{usd(selectedReceipt.late_fee)}</span>
                                    </div>
                                )}

                                <div className="flex justify-between text-slate-700">
                                    <span>Security Deposit</span>
                                    <span>
                    {usd(selectedReceipt.deposit)}{" "}
                                        <span className="text-xs text-slate-500">
                      (
                                            {selectedReceipt.deposit_status === "released"
                                                ? "Released"
                                                : selectedReceipt.deposit_status === "held_for_review"
                                                    ? "Held for Review"
                                                    : selectedReceipt.deposit_status === "voided"
                                                        ? "Hold Voided"
                                                        : "N/A"}
                                            )
                    </span>
                  </span>
                                </div>

                                <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-bold text-[#001F3F]">
                  <span>
                    {selectedReceipt.status === "completed"
                        ? "Total Paid"
                        : "Total Charged (Hold Voided)"}
                  </span>
                                    <span>
                    {selectedReceipt.status === "completed"
                        ? usd(
                            Number(selectedReceipt.rental_price || 0) +
                            Number(selectedReceipt.late_fee || 0) +
                            (selectedReceipt.deposit_status === "held_for_review"
                                ? Number(selectedReceipt.deposit || 0)
                                : 0)
                        )
                        : "$0.00"}
                  </span>
                                </div>
                            </div>

                            {selectedReceipt.deposit_status === "released" && (
                                <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                                    <ShieldCheck size={16} className="shrink-0" />
                                    Your refundable security deposit of{" "}
                                    {usd(selectedReceipt.deposit)} was released upon owner return
                                    confirmation.
                                </div>
                            )}

                            {selectedReceipt.deposit_status === "held_for_review" && (
                                <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-800">
                                    <AlertTriangle size={16} className="shrink-0" />
                                    Deposit retained for late fee / condition review.
                                </div>
                            )}

                            <div className="no-print mt-6 flex justify-end gap-3">
                                <button
                                    type="button"
                                    onClick={() => window.print()}
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                    <Printer size={15} /> Print
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setSelectedReceipt(null)}
                                    className="rounded-xl bg-[#001F3F] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#003366]"
                                >
                                    Done
                                </button>
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
}

export default function PaymentsPage() {
    return (
        <Suspense
            fallback={
                <div className="flex min-h-[50vh] items-center justify-center">
                    <Loader2 size={28} className="animate-spin text-[#001F3F]" />
                </div>
            }
        >
            <PaymentsHubContent />
        </Suspense>
    );
}