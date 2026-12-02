"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { Star } from "lucide-react";
import { authenticatedFetch } from "@/lib/authenticatedFetch";
import { RatingStars } from "@/components/ToolReviews";

const API = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
export type MechanicReview = { rating: number; comment: string; created_at: string };

type Props = {
  requestId: string;
  shopName: string;
  serviceName: string;
  review?: MechanicReview | null;
  onSubmitted: (review: MechanicReview) => void;
};

export default function MechanicReviewForm({ requestId, shopName, serviceName, review, onSubmitted }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const titleId = useId();
  const commentId = useId();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rating || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const res = await authenticatedFetch(`${API}/api/service-requests/${encodeURIComponent(requestId)}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, comment }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail = typeof data.detail === "string" ? data.detail :
          Array.isArray(data.detail) ? data.detail[0]?.msg : null;
        throw new Error(detail || "Unable to submit your review.");
      }
      dialog.current?.close();
      onSubmitted(data.review as MechanicReview);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit your review.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (review === null) return <p className="text-sm text-slate-500">Review unavailable</p>;
  if (review) return <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
    <RatingStars rating={review.rating} /> <span>Reviewed · {review.rating}/5</span>
  </div>;

  return <>
    <button type="button" onClick={() => {
      setRating(0); setComment(""); setError(""); dialog.current?.showModal();
    }} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-[#001F3F] hover:border-[#001F3F] hover:bg-blue-50">
      <Star size={16} /> Leave a Review
    </button>
    <dialog ref={dialog} aria-labelledby={titleId}
      onCancel={(event) => { if (submitting.current) event.preventDefault(); }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto rounded-2xl border bg-white p-5 text-slate-900 shadow-xl backdrop:bg-black/50 sm:p-6">
      <form onSubmit={submit}>
        <h2 id={titleId} className="text-xl font-bold text-[#001F3F]">How was your service?</h2>
        <p className="mt-2 font-semibold break-words">{shopName}</p>
        <p className="text-sm text-slate-500 break-words">{serviceName}</p>
        <fieldset disabled={busy} className="mt-5">
          <legend className="text-sm font-semibold">Your rating</legend>
          <div className="flex flex-wrap justify-center gap-1">
            {[1, 2, 3, 4, 5].map((star) => <button key={star} type="button" aria-label={`Rate ${star} out of 5 stars`} aria-pressed={rating === star}
              onClick={() => setRating(star)} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-[#001F3F]">
              <Star size={27} className={star <= rating ? "fill-amber-400 text-amber-500" : "text-slate-400"} />
            </button>)}
          </div>
          <p className="text-center text-sm text-slate-600" aria-live="polite">{rating ? `${rating} out of 5 stars` : "Select a rating"}</p>
        </fieldset>
        <label htmlFor={commentId} className="mt-5 block text-sm font-semibold">Written review (optional)</label>
        <textarea id={commentId} value={comment} onChange={(event) => setComment(event.target.value)} maxLength={2000} rows={4} disabled={busy}
          className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-base focus-visible:outline-2 focus-visible:outline-[#001F3F]" />
        <p className="mt-1 text-xs text-slate-500">Reviews are public and anonymous. Do not include personal details, vehicle identifiers or contact information. Submitted reviews cannot be edited.</p>
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => dialog.current?.close()} className="min-h-11 rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-50">Cancel</button>
          <button type="submit" disabled={!rating || busy} className="min-h-11 rounded-xl bg-[#001F3F] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Submitting..." : "Submit review"}</button>
        </div>
      </form>
    </dialog>
  </>;
}
