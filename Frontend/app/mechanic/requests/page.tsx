"use client";

import { authenticatedFetch } from "@/lib/authenticatedFetch";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import {
  Ban,
  CalendarDays,
  Car,
  CheckCircle2,
  ClipboardList,
  Clock,
  ClipboardCheck,
  DollarSign,
  FileText,
  Gauge,
  History,
  Loader2,
  RefreshCw,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  UserRound,
  Wrench,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";

import CancelServiceRequestDialog from "@/components/CancelServiceRequestDialog";
import ServiceRequestMessages from "@/components/ServiceRequestMessages";
import StatCard from "@/components/StatCard";
import { auth } from "@/lib/firebase";
import { isServiceRequestId } from "@/lib/messages";
import { useUnreadMessageCounts } from "@/lib/useUnreadMessageCounts";
import {
  describeEstimate,
  hasEstimateValues,
  type ServiceEstimate,
} from "@/lib/serviceEstimates";

const apiUrl =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

type RequestStatus = "pending" | "accepted" | "declined" | "completed" | "cancelled";
type RequestFilter = "all" | RequestStatus;

type VehicleSummary = {
  year?: string | number | null;
  make?: string | null;
  model?: string | null;
  vin?: string | null;
  current_mileage?: string | number | null;
};

type ServiceRequest = {
  id: string;
  customer_name: string;
  mechanic_id: string;
  shop_name?: string;
  shop_address?: string;
  vehicle_summary?: VehicleSummary;
  share_service_history?: boolean;
  appointment_date: string;
  appointment_start_time: string;
  appointment_end_time: string;
  appointment_duration_minutes?: number;
  service_estimate?: Pick<ServiceEstimate, "estimated_price" | "estimated_duration_minutes">;
  service_requested: string;
  problem_description?: string;
  status: RequestStatus;
  status_reason?: string;
  created_at?: string;
  responded_at?: string;
  completed_at?: string;
  completed_mileage?: number;
  completed_cost?: number;
  completion_notes?: string;
  cancelled_by?: "customer" | "mechanic";
  cancelled_at?: string;
  cancel_reason?: string;
};

type RequestsResponse = {
  count?: number;
  results?: ServiceRequest[];
};

type SharedHistoryRecord = {
  record_type?: "maintenance" | "part_replacement";
  title: string;
  service_date: string;
  mileage?: number | null;
  cost?: number | null;
  provider?: string | null;
  part_name?: string | null;
  notes?: string | null;
};

async function fetchSharedHistory(
  requestId: string,
  mechanicId: string
): Promise<SharedHistoryRecord[]> {
  const params = new URLSearchParams({ mechanic_id: mechanicId });
  const response = await authenticatedFetch(
    `${apiUrl}/api/service-requests/${encodeURIComponent(requestId)}/shared-history?${params.toString()}`
  );
  const data = (await response.json().catch(() => ({}))) as {
    records?: SharedHistoryRecord[];
    detail?: string;
  };

  if (!response.ok) {
    throw new Error(data.detail || "Failed to load service history.");
  }

  return Array.isArray(data.records) ? data.records : [];
}

const FILTERS: Array<{ value: RequestFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "accepted", label: "Accepted" },
  { value: "declined", label: "Declined" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

async function fetchMechanicRequests(
  mechanicId: string
): Promise<ServiceRequest[]> {
  const response = await authenticatedFetch(
    `${apiUrl}/api/service-requests/mechanic/${encodeURIComponent(mechanicId)}`
  );
  const data = (await response.json().catch(() => ({}))) as RequestsResponse & {
    detail?: string;
  };

  if (!response.ok) {
    throw new Error(data.detail || "Failed to load repair requests.");
  }

  return Array.isArray(data.results) ? data.results : [];
}

function formatDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);

  if (!year || !month || !day) return value;

  return new Date(year, month - 1, day).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatTime(value: string) {
  const [hourText, minute = "00"] = value.split(":");
  const hour = Number(hourText);

  if (Number.isNaN(hour)) return value;

  const period = hour >= 12 ? "PM" : "AM";
  const displayHour = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;

  return `${displayHour}:${minute} ${period}`;
}

function formatVehicle(summary?: VehicleSummary) {
  if (!summary) return "Vehicle details unavailable";

  const name = [summary.year, summary.make, summary.model]
    .filter(Boolean)
    .join(" ");

  return name || "Vehicle details unavailable";
}

function mileageLabel(summary?: VehicleSummary) {
  const rawMileage = summary?.current_mileage;

  if (rawMileage === undefined || rawMileage === null || rawMileage === "") {
    return "Mileage not listed";
  }

  const mileage = Number(rawMileage);
  return Number.isFinite(mileage) && mileage >= 0
    ? `${mileage.toLocaleString()} mi`
    : "Mileage not listed";
}

function describeCancellation(request: ServiceRequest) {
  const who = request.cancelled_by === "mechanic" ? "You cancelled" : "The customer cancelled";
  const when = request.cancelled_at
    ? ` on ${new Date(request.cancelled_at).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      })}`
    : "";
  return `${who} this request${when}.`;
}

function statusStyles(status: RequestStatus) {
  if (status === "cancelled") {
    return {
      label: "Cancelled",
      className: "bg-slate-100 text-slate-600 ring-slate-200",
      icon: Ban,
    };
  }

  if (status === "completed") {
    return {
      label: "Completed",
      className: "bg-blue-50 text-blue-700 ring-blue-100",
      icon: ClipboardCheck,
    };
  }

  if (status === "accepted") {
    return {
      label: "Accepted",
      className: "bg-emerald-50 text-emerald-700 ring-emerald-100",
      icon: CheckCircle2,
    };
  }

  if (status === "declined") {
    return {
      label: "Declined",
      className: "bg-red-50 text-red-700 ring-red-100",
      icon: XCircle,
    };
  }

  return {
    label: "Pending",
    className: "bg-amber-50 text-amber-700 ring-amber-100",
    icon: Clock,
  };
}

function requestCardId(requestId: string) {
  return `request-${requestId}`;
}

export default function MechanicRequestsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[60vh] items-center justify-center">
          <Loader2 size={32} className="animate-spin text-[#001F3F]" />
        </div>
      }
    >
      <MechanicRequestsContent />
    </Suspense>
  );
}

function MechanicRequestsContent() {
  const searchParams = useSearchParams();
  const linkedRequestId = searchParams.get("request");
  const [handledLinkId, setHandledLinkId] = useState<string | null>(null);
  const [scrollTargetId, setScrollTargetId] = useState<string | null>(null);
  const [openThreadId, setOpenThreadId] = useState<string | null>(null);
  const [mechanicId, setMechanicId] = useState("");
  const { unreadCounts, refreshUnreadCounts } = useUnreadMessageCounts(mechanicId, "mechanic");
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [activeFilter, setActiveFilter] = useState<RequestFilter>("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingAction, setUpdatingAction] = useState<{
    requestId: string;
    status: "accepted" | "declined" | "completed";
  } | null>(null);
  const [completionRequest, setCompletionRequest] = useState<ServiceRequest | null>(null);
  const [completionMileage, setCompletionMileage] = useState("");
  const [completionCost, setCompletionCost] = useState("");
  const [completionNotes, setCompletionNotes] = useState("");
  const [completionError, setCompletionError] = useState("");
  const [removingRequestId, setRemovingRequestId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<ServiceRequest | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user) {
        if (!cancelled) {
          setMechanicId("");
          setRequests([]);
          setError("Sign in as a mechanic to view repair requests.");
          setLoading(false);
        }
        return;
      }

      const currentMechanicId = user.uid;

      if (!cancelled) {
        setMechanicId(currentMechanicId);
        setError("");
        setLoading(true);
      }

      void fetchMechanicRequests(currentMechanicId)
        .then((nextRequests) => {
          if (!cancelled) {
            setRequests(nextRequests);
          }
        })
        .catch((loadError) => {
          if (!cancelled) {
            setRequests([]);
            setError(
              loadError instanceof Error
                ? loadError.message
                : "Failed to load repair requests."
            );
          }
        })
        .finally(() => {
          if (!cancelled) {
            setLoading(false);
          }
        });
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const counts = useMemo(
    () => ({
      all: requests.length,
      pending: requests.filter((request) => request.status === "pending").length,
      accepted: requests.filter((request) => request.status === "accepted").length,
      declined: requests.filter((request) => request.status === "declined").length,
      completed: requests.filter((request) => request.status === "completed").length,
      cancelled: requests.filter((request) => request.status === "cancelled").length,
    }),
    [requests]
  );

  const visibleRequests = useMemo(() => {
    const statusOrder: Record<RequestStatus, number> = {
      pending: 0,
      accepted: 1,
      declined: 2,
      completed: 3,
      cancelled: 4,
    };

    const filtered =
      activeFilter === "all"
        ? requests
        : requests.filter((request) => request.status === activeFilter);

    return [...filtered].sort((a, b) => {
      const statusDifference = statusOrder[a.status] - statusOrder[b.status];
      if (statusDifference !== 0) return statusDifference;

      if (a.status === "completed") {
        return (b.completed_at || "").localeCompare(a.completed_at || "");
      }

      return `${a.appointment_date}T${a.appointment_start_time}`.localeCompare(
        `${b.appointment_date}T${b.appointment_start_time}`
      );
    });
  }, [activeFilter, requests]);

  // Notification deep links: /mechanic/requests?request=<id> opens that
  // request's messages once the mechanic's own requests have loaded. Each
  // link is handled once, adjusting state during render rather than in an effect.
  if (
    !loading &&
    isServiceRequestId(linkedRequestId) &&
    handledLinkId !== linkedRequestId
  ) {
    setHandledLinkId(linkedRequestId);
    const linked = requests.find((request) => request.id === linkedRequestId);

    if (linked) {
      if (activeFilter !== "all" && activeFilter !== linked.status) {
        setActiveFilter("all");
      }
      setOpenThreadId(linked.id);
      setScrollTargetId(linked.id);
    } else if (mechanicId) {
      setNotice("That repair request is no longer in your list.");
    }
  }

  useEffect(() => {
    if (!scrollTargetId) return;
    document
      .getElementById(requestCardId(scrollTargetId))
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [scrollTargetId]);

  const refreshRequests = async () => {
    if (!mechanicId) return;

    try {
      setRefreshing(true);
      setError("");
      setNotice("");
      refreshUnreadCounts();

      const nextRequests = await fetchMechanicRequests(mechanicId);
      setRequests(nextRequests);
    } catch (refreshError) {
      setError(
        refreshError instanceof Error
          ? refreshError.message
          : "Failed to refresh repair requests."
      );
    } finally {
      setRefreshing(false);
    }
  };

  const handleStatusChange = async (
    requestId: string,
    status: "accepted" | "declined" | "completed",
    completedMileage?: number,
    completedCost?: number,
    completionNotes?: string
  ) => {
    if (!mechanicId || updatingAction) return;

    try {
      setUpdatingAction({ requestId, status });
      setError("");
      setNotice("");

      const response = await authenticatedFetch(
        `${apiUrl}/api/service-requests/${encodeURIComponent(requestId)}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            mechanic_id: mechanicId,
            status,
            ...(completedMileage !== undefined
              ? { completed_mileage: completedMileage }
              : {}),
            ...(completedCost !== undefined
              ? { completed_cost: completedCost }
              : {}),
            ...(completionNotes?.trim()
              ? { completion_notes: completionNotes.trim() }
              : {}),
          }),
        }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.detail || "Failed to update repair request.");
      }

      const nextRequests = await fetchMechanicRequests(mechanicId);
      setRequests(nextRequests);
      setNotice(
        status === "accepted"
          ? "Appointment accepted. That time is now reserved."
          : status === "completed"
            ? completedMileage !== undefined
              ? `Service completed. Vehicle mileage updated to ${completedMileage.toLocaleString()} mi.`
              : "Service marked completed."
            : "Repair request declined."
      );

      if (status === "completed") {
        setCompletionRequest(null);
        setCompletionMileage("");
        setCompletionCost("");
        setCompletionNotes("");
        setCompletionError("");
      }
    } catch (updateError) {
      const message =
        updateError instanceof Error
          ? updateError.message
          : "Failed to update repair request.";

      if (status === "completed") {
        setCompletionError(message);
      } else {
        setError(message);
      }
    } finally {
      setUpdatingAction(null);
    }
  };

  const openCompletion = (request: ServiceRequest) => {
    setCompletionRequest(request);
    setCompletionMileage("");
    setCompletionCost("");
    setCompletionNotes("");
    setCompletionError("");
  };

  const closeCompletion = () => {
    if (updatingAction?.status === "completed") return;
    setCompletionRequest(null);
    setCompletionMileage("");
    setCompletionCost("");
    setCompletionNotes("");
    setCompletionError("");
  };

  const completeRequest = async () => {
    if (!completionRequest) return;

    const trimmedMileage = completionMileage.trim();
    let finalMileage: number | undefined;

    if (trimmedMileage) {
      finalMileage = Number(trimmedMileage);
      if (!Number.isInteger(finalMileage) || finalMileage < 0) {
        setCompletionError("Enter a valid whole-number mileage or leave it blank.");
        return;
      }

      const currentMileage = Number(completionRequest.vehicle_summary?.current_mileage);
      if (Number.isFinite(currentMileage) && finalMileage < currentMileage) {
        setCompletionError(
          `Mileage cannot be lower than the current ${currentMileage.toLocaleString()} mi.`
        );
        return;
      }
    }

    const trimmedCost = completionCost.trim();
    let finalCost: number | undefined;

    if (trimmedCost) {
      finalCost = Number(trimmedCost);
      if (!Number.isFinite(finalCost) || finalCost < 0) {
        setCompletionError("Enter a valid service price or leave it blank.");
        return;
      }
    }

    setCompletionError("");
    await handleStatusChange(
      completionRequest.id,
      "completed",
      finalMileage,
      finalCost,
      completionNotes
    );
  };

  const removeCompletedRequest = async (request: ServiceRequest) => {
    if (!mechanicId || request.status !== "completed" || removingRequestId) return;

    const confirmed = window.confirm(
      "Remove this completed appointment from your Repair Requests list? The customer's Garage service history will be kept."
    );
    if (!confirmed) return;

    try {
      setRemovingRequestId(request.id);
      setError("");
      setNotice("");

      const params = new URLSearchParams({
        actor_id: mechanicId,
        view: "mechanic",
      });
      const response = await authenticatedFetch(
        `${apiUrl}/api/service-requests/${encodeURIComponent(request.id)}?${params.toString()}`,
        { method: "DELETE" }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "Failed to remove completed request.");
      }

      setRequests((previous) => previous.filter((item) => item.id !== request.id));
      setNotice("Completed appointment removed from your list. Garage service history was kept.");
    } catch (removeError) {
      setError(
        removeError instanceof Error
          ? removeError.message
          : "Failed to remove completed request."
      );
    } finally {
      setRemovingRequestId(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-5 py-7 sm:px-8 sm:py-9">
      <section className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-blue-600">
            Repair Requests
          </p>

          <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">
            Manage appointment requests.
          </h1>

          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500 sm:text-base">
            Review customer repair requests and decide which appointments your
            shop can take.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refreshRequests()}
          disabled={!mechanicId || loading || refreshing || Boolean(updatingAction)}
          className="inline-flex items-center justify-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 sm:self-auto"
        >
          <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} />
          {refreshing ? "Refreshing..." : "Refresh"}
        </button>
      </section>

      <section className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Pending"
          value={counts.pending}
          icon={Clock}
          helper="Waiting for your response"
          tone="amber"
        />
        <StatCard
          title="Accepted"
          value={counts.accepted}
          icon={CheckCircle2}
          helper="Confirmed appointments"
          tone="green"
        />
        <StatCard
          title="Declined"
          value={counts.declined}
          icon={XCircle}
          helper="Requests you could not take"
          tone="slate"
        />
        <StatCard
          title="Completed"
          value={counts.completed}
          icon={ClipboardCheck}
          helper="Finished service appointments"
          tone="blue"
        />
      </section>

      {(error || notice) && (
        <section className="mt-6 space-y-3">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}

          {notice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
              {notice}
            </div>
          )}
        </section>
      )}

      <section className="mt-7 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
        <div className="flex flex-col gap-4 border-b border-slate-100 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <h2 className="text-base font-semibold text-slate-950">
              Appointment Requests
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Pending requests can share a time until one is accepted.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {FILTERS.map((filter) => {
              const active = activeFilter === filter.value;

              return (
                <button
                  key={filter.value}
                  type="button"
                  onClick={() => setActiveFilter(filter.value)}
                  className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${
                    active
                      ? "bg-[#001F3F] text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {filter.label}
                  <span
                    className={`ml-2 rounded-full px-2 py-0.5 text-xs ${
                      active
                        ? "bg-white/15 text-white"
                        : "bg-white text-slate-500"
                    }`}
                  >
                    {counts[filter.value]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-5 sm:p-6">
          {loading ? (
            <div className="flex min-h-72 items-center justify-center text-sm text-slate-500">
              <Loader2 size={20} className="mr-3 animate-spin" />
              Loading repair requests...
            </div>
          ) : visibleRequests.length === 0 ? (
            <EmptyState filter={activeFilter} />
          ) : (
            <div className="space-y-4">
              {visibleRequests.map((request) => (
                <RequestCard
                  key={request.id}
                  request={request}
                  mechanicId={mechanicId}
                  updatingStatus={
                    updatingAction?.requestId === request.id
                      ? updatingAction.status
                      : null
                  }
                  actionsDisabled={Boolean(updatingAction) || Boolean(removingRequestId)}
                  removing={removingRequestId === request.id}
                  onAccept={() =>
                    void handleStatusChange(request.id, "accepted")
                  }
                  onDecline={() =>
                    void handleStatusChange(request.id, "declined")
                  }
                  onComplete={() => openCompletion(request)}
                  onRemove={() => void removeCompletedRequest(request)}
                  onCancel={() => {
                    setError("");
                    setNotice("");
                    setCancelTarget(request);
                  }}
                  messagesOpen={openThreadId === request.id}
                  unreadMessageCount={
                    openThreadId === request.id ? 0 : unreadCounts[request.id] ?? 0
                  }
                  onToggleMessages={() =>
                    setOpenThreadId((current) =>
                      current === request.id ? null : request.id
                    )
                  }
                />
              ))}
            </div>
          )}
        </div>
      </section>

      {cancelTarget && (
        <CancelServiceRequestDialog<ServiceRequest>
          requestId={cancelTarget.id}
          actorId={mechanicId}
          view="mechanic"
          isAppointment
          summary={`${cancelTarget.service_requested} · ${formatDate(
            cancelTarget.appointment_date
          )} at ${formatTime(cancelTarget.appointment_start_time)}`}
          otherPartyName={cancelTarget.customer_name || "The customer"}
          onClose={() => setCancelTarget(null)}
          onCancelled={(cancelled) => {
            setRequests((previous) =>
              previous.map((item) => (item.id === cancelled.id ? cancelled : item))
            );
            setCancelTarget(null);
            setNotice("Appointment cancelled. That time is available for new requests again.");
          }}
        />
      )}

      {completionRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm">
          <div className="viewport-panel w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold uppercase tracking-wider text-blue-600">
                  Complete Service
                </p>
                <h2 className="mt-1 text-xl font-bold text-slate-950">
                  Mark appointment completed
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-500">
                  Add any final mileage, price, or mechanic notes you want saved with this service.
                  MotorMate will also add the completed job to the owner&apos;s Garage service history.
                </p>
              </div>

              <button
                type="button"
                onClick={closeCompletion}
                disabled={updatingAction?.status === "completed"}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
                aria-label="Close completion dialog"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-5 rounded-xl border border-slate-100 bg-slate-50/70 p-4">
              <p className="text-sm font-semibold text-slate-900">
                {completionRequest.service_requested}
              </p>
              <p className="mt-1 text-sm text-slate-500">
                {formatVehicle(completionRequest.vehicle_summary)} · Current recorded mileage: {mileageLabel(completionRequest.vehicle_summary)}
              </p>
            </div>

            <label className="mt-5 block text-sm font-semibold text-slate-700">
              Updated mileage <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <div className="relative mt-2">
              <Gauge
                size={17}
                className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={completionMileage}
                onChange={(event) => {
                  setCompletionMileage(event.target.value);
                  setCompletionError("");
                }}
                placeholder="Leave blank to keep current mileage"
                className="w-full rounded-xl border border-slate-300 py-3 pl-11 pr-4 text-sm outline-none focus:border-[#001F3F] focus:ring-1 focus:ring-[#001F3F]"
              />
            </div>

            <label className="mt-5 block text-sm font-semibold text-slate-700">
              Final service price <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <div className="relative mt-2">
              <DollarSign
                size={17}
                className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={completionCost}
                onChange={(event) => {
                  setCompletionCost(event.target.value);
                  setCompletionError("");
                }}
                placeholder="Leave blank if price is not available"
                className="w-full rounded-xl border border-slate-300 py-3 pl-11 pr-4 text-sm outline-none focus:border-[#001F3F] focus:ring-1 focus:ring-[#001F3F]"
              />
            </div>

            <label className="mt-5 block text-sm font-semibold text-slate-700">
              Mechanic notes <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <div className="relative mt-2">
              <FileText size={17} className="absolute left-4 top-3.5 text-slate-400" />
              <textarea
                value={completionNotes}
                maxLength={1000}
                rows={4}
                onChange={(event) => setCompletionNotes(event.target.value)}
                placeholder="Work performed, parts used, recommendations, or anything the owner should know"
                className="w-full resize-none rounded-xl border border-slate-300 py-3 pl-11 pr-4 text-sm outline-none focus:border-[#001F3F] focus:ring-1 focus:ring-[#001F3F]"
              />
              <p className="mt-1 text-right text-xs text-slate-400">
                {completionNotes.length}/1000
              </p>
            </div>

            {completionError && (
              <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {completionError}
              </p>
            )}

            <div className="mt-6 flex justify-end gap-3 border-t border-slate-100 pt-5">
              <button
                type="button"
                onClick={closeCompletion}
                disabled={updatingAction?.status === "completed"}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void completeRequest()}
                disabled={Boolean(updatingAction)}
                className="inline-flex items-center gap-2 rounded-xl bg-[#001F3F] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#003366] disabled:opacity-50"
              >
                {updatingAction?.status === "completed" ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <ClipboardCheck size={15} />
                )}
                Mark Completed
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function RequestCard({
  request,
  mechanicId,
  updatingStatus,
  actionsDisabled,
  removing,
  onAccept,
  onDecline,
  onComplete,
  onRemove,
  onCancel,
  messagesOpen,
  unreadMessageCount,
  onToggleMessages,
}: {
  request: ServiceRequest;
  mechanicId: string;
  updatingStatus: "accepted" | "declined" | "completed" | null;
  actionsDisabled: boolean;
  removing: boolean;
  onAccept: () => void;
  onDecline: () => void;
  onComplete: () => void;
  onRemove: () => void;
  onCancel: () => void;
  messagesOpen: boolean;
  unreadMessageCount: number;
  onToggleMessages: () => void;
}) {
  const status = statusStyles(request.status);
  const StatusIcon = status.icon;

  return (
    <article
      id={requestCardId(request.id)}
      className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-slate-300 sm:p-6"
    >
      <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#001F3F]">
              <Wrench size={20} />
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-bold text-slate-950">
                  {request.service_requested}
                </h3>

                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${status.className}`}
                >
                  <StatusIcon size={13} />
                  {status.label}
                </span>
              </div>

              <p className="mt-1 text-sm text-slate-500">
                Requested by {request.customer_name || "MotorMate customer"}
              </p>
            </div>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <InfoTile
              icon={CalendarDays}
              label="Appointment"
              value={formatDate(request.appointment_date)}
            />
            <InfoTile
              icon={Clock}
              label="Time"
              value={`${formatTime(request.appointment_start_time)} – ${formatTime(
                request.appointment_end_time
              )}`}
            />
            <InfoTile
              icon={Car}
              label="Vehicle"
              value={formatVehicle(request.vehicle_summary)}
            />
            <InfoTile
              icon={Gauge}
              label="Mileage"
              value={mileageLabel(request.vehicle_summary)}
            />
          </div>

          {hasEstimateValues(request.service_estimate) && (
            <p className="mt-3 flex items-center gap-2 text-sm text-slate-600">
              <DollarSign size={15} className="text-slate-400" />
              <span className="font-semibold text-slate-700">Quoted estimate:</span>
              {describeEstimate(request.service_estimate)}
            </p>
          )}

          {request.problem_description?.trim() && (
            <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50/70 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                <UserRound size={14} />
                Customer Description
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                {request.problem_description}
              </p>
            </div>
          )}

          <SharedHistorySection request={request} mechanicId={mechanicId} />

          {request.status === "completed" &&
            (request.completed_cost !== undefined || request.completion_notes?.trim()) && (
              <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-blue-600">
                  Completion Details
                </p>
                {request.completed_cost !== undefined && (
                  <p className="mt-2 text-sm text-slate-700">
                    <span className="font-semibold">Final price:</span>{" "}
                    {request.completed_cost.toLocaleString(undefined, {
                      style: "currency",
                      currency: "USD",
                    })}
                  </p>
                )}
                {request.completion_notes?.trim() && (
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                    <span className="font-semibold">Mechanic notes:</span>{" "}
                    {request.completion_notes}
                  </p>
                )}
              </div>
            )}

          {request.status_reason && (
            <p className="mt-3 text-sm text-slate-500">
              <span className="font-semibold text-slate-700">Reason:</span>{" "}
              {request.status_reason}
            </p>
          )}

          {request.status === "cancelled" && (
            <p className="mt-3 text-sm text-slate-500">
              <span className="font-semibold text-slate-700">
                {describeCancellation(request)}
              </span>
              {request.cancel_reason ? ` Reason: ${request.cancel_reason}` : ""}
            </p>
          )}

          <ServiceRequestMessages
            requestId={request.id}
            actorId={mechanicId}
            view="mechanic"
            counterpartName={request.customer_name || "MotorMate customer"}
            requestStatus={request.status}
            open={messagesOpen}
            onToggle={onToggleMessages}
            unreadCount={unreadMessageCount}
          />
        </div>

        {request.status === "pending" && (
          <div className="flex shrink-0 flex-row gap-2 xl:flex-col">
            <button
              type="button"
              onClick={onAccept}
              disabled={actionsDisabled}
              className="inline-flex min-w-28 flex-1 items-center justify-center gap-2 rounded-xl bg-[#001F3F] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#003366] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {updatingStatus === "accepted" ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <ThumbsUp size={15} />
              )}
              Accept
            </button>

            <button
              type="button"
              onClick={onDecline}
              disabled={actionsDisabled}
              className="inline-flex min-w-28 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {updatingStatus === "declined" ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <ThumbsDown size={15} />
              )}
              Decline
            </button>
          </div>
        )}

        {request.status === "accepted" && (
          <div className="flex shrink-0 flex-row gap-2 xl:flex-col">
            <button
              type="button"
              onClick={onComplete}
              disabled={actionsDisabled}
              className="inline-flex min-w-36 items-center justify-center gap-2 rounded-xl bg-[#001F3F] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#003366] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ClipboardCheck size={15} />
              Mark Completed
            </button>
            <button
              type="button"
              onClick={onCancel}
              disabled={actionsDisabled}
              className="inline-flex min-w-36 items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Ban size={15} />
              Cancel Appointment
            </button>
          </div>
        )}

        {request.status === "completed" && (
          <div className="flex shrink-0 xl:flex-col">
            <button
              type="button"
              onClick={onRemove}
              disabled={actionsDisabled}
              className="inline-flex min-w-28 items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {removing ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <Trash2 size={15} />
              )}
              Remove
            </button>
          </div>
        )}
      </div>
    </article>
  );
}

function SharedHistorySection({
  request,
  mechanicId,
}: {
  request: ServiceRequest;
  mechanicId: string;
}) {
  const [open, setOpen] = useState(false);
  const [records, setRecords] = useState<SharedHistoryRecord[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (!request.share_service_history) {
    return (
      <p className="mt-4 flex items-center gap-2 text-sm text-slate-500">
        <History size={15} className="text-slate-400" />
        The customer chose not to share this vehicle&apos;s service history.
      </p>
    );
  }

  if (request.status === "declined" || request.status === "cancelled") {
    return (
      <p className="mt-4 flex items-center gap-2 text-sm text-slate-500">
        <History size={15} className="text-slate-400" />
        Shared service history is not available for {request.status} requests.
      </p>
    );
  }

  const toggle = async () => {
    if (open) {
      setOpen(false);
      return;
    }

    setOpen(true);
    if (records || loading || !mechanicId) return;

    try {
      setLoading(true);
      setError("");
      setRecords(await fetchSharedHistory(request.id, mechanicId));
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : "Failed to load service history."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-700">
          <History size={15} className="text-indigo-500" />
          The customer shared this vehicle&apos;s service history.
        </p>
        <button
          type="button"
          onClick={() => void toggle()}
          className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-50"
        >
          {open ? "Hide service history" : "View service history"}
        </button>
      </div>

      {open && (
        <div className="mt-3">
          {loading ? (
            <p className="flex items-center gap-2 text-sm text-slate-500">
              <Loader2 size={15} className="animate-spin" />
              Loading service history...
            </p>
          ) : error ? (
            <p className="text-sm text-red-700">{error}</p>
          ) : !records || records.length === 0 ? (
            <p className="text-sm text-slate-500">
              No service history records have been added for this vehicle yet.
            </p>
          ) : (
            <ul className="max-h-72 divide-y divide-indigo-100 overflow-y-auto rounded-lg bg-white">
              {records.map((record, index) => (
                <li key={`${record.service_date}-${record.title}-${index}`} className="px-3 py-2.5 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold text-slate-800">
                      {record.title}
                      {record.record_type === "part_replacement" && record.part_name
                        ? ` · ${record.part_name}`
                        : ""}
                    </span>
                    <span className="text-xs text-slate-500">{formatDate(record.service_date)}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {[
                      typeof record.mileage === "number"
                        ? `${record.mileage.toLocaleString()} mi`
                        : null,
                      record.provider,
                      typeof record.cost === "number"
                        ? record.cost.toLocaleString(undefined, { style: "currency", currency: "USD" })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {record.notes?.trim() && (
                    <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-slate-600">
                      {record.notes}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function InfoTile({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3.5">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
        <Icon size={14} />
        {label}
      </div>
      <p className="mt-1.5 text-sm font-semibold leading-5 text-slate-800">
        {value}
      </p>
    </div>
  );
}

function EmptyState({ filter }: { filter: RequestFilter }) {
  const copy: Record<RequestFilter, { title: string; body: string }> = {
    all: {
      title: "No repair requests yet",
      body: "Customer appointment requests will appear here after they are submitted.",
    },
    pending: {
      title: "No pending requests",
      body: "There are no customer requests waiting for your response right now.",
    },
    accepted: {
      title: "No accepted appointments",
      body: "Appointments you accept will appear here.",
    },
    declined: {
      title: "No declined requests",
      body: "Requests you decline will appear here for reference.",
    },
    completed: {
      title: "No completed services",
      body: "Finished appointments will appear here after you mark them completed.",
    },
    cancelled: {
      title: "No cancelled appointments",
      body: "Appointments cancelled by you or the customer will appear here for reference.",
    },
  };

  return (
    <div className="flex min-h-56 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/40 p-8 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-white text-[#001F3F] shadow-sm ring-1 ring-slate-200">
        <ClipboardList size={25} />
      </div>
      <h3 className="mt-4 text-base font-semibold text-slate-900">
        {copy[filter].title}
      </h3>
      <p className="mt-1 max-w-md text-sm leading-6 text-slate-500">
        {copy[filter].body}
      </p>
    </div>
  );
}
