"use client";

import { useEffect, useRef, useState } from "react";
import { RatingStars, ToolRating } from "@/components/ToolReviews";
import type { MechanicReview } from "@/components/MechanicReviewForm";

const API = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
const PAGE_SIZE = 10;
type ReviewData = {
  rating: number;
  count: number;
  distribution: Record<string, number>;
  results: (MechanicReview & { reviewer: string })[];
};

async function fetchReviews(ownerId: string, offset: number, signal: AbortSignal): Promise<ReviewData> {
  const res = await fetch(`${API}/api/mechanics/${encodeURIComponent(ownerId)}/reviews?offset=${offset}&limit=${PAGE_SIZE}`, { cache: "no-store", signal });
  if (!res.ok) throw new Error("Unable to load reviews.");
  return res.json();
}

export default function MechanicReviews({ ownerId }: { ownerId: string }) {
  const [data, setData] = useState<ReviewData | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const more = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchReviews(ownerId, 0, controller.signal).then((next) => {
      if (!controller.signal.aborted) { setData(next); setError(""); }
    }).catch(() => {
      if (!controller.signal.aborted) setError("Unable to load reviews.");
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => { controller.abort(); more.current?.abort(); more.current = null; };
  }, [ownerId, retry]);

  async function loadMore() {
    if (!data || busy || more.current) return;
    const controller = new AbortController();
    more.current = controller;
    setBusy(true);
    setError("");
    try {
      const next = await fetchReviews(ownerId, data.results.length, controller.signal);
      if (!controller.signal.aborted) setData({ ...next, results: [...data.results, ...next.results] });
    } catch {
      if (!controller.signal.aborted) setError("Unable to load more reviews.");
    } finally {
      if (more.current === controller) { more.current = null; setBusy(false); }
    }
  }

  return <section id="reviews" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
    <h2 className="text-xl font-bold text-[#001F3F]">Ratings &amp; Reviews</h2>
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}{!data && <button type="button" className="ml-2 min-h-11 underline" onClick={() => { setBusy(true); setError(""); setRetry((n) => n + 1); }}>Retry</button>}</p>}
    {!data && busy && <p role="status" className="mt-3 text-sm text-slate-500">Loading reviews...</p>}
    {data && <>
      <div className="mt-4 grid gap-5 sm:grid-cols-2">
        <div>
          <p className="text-3xl font-bold">{data.count ? data.rating.toFixed(1) : "—"}</p>
          <ToolRating rating={data.rating} count={data.count} />
        </div>
        {data.count > 0 && <div className="space-y-2">
          {[5, 4, 3, 2, 1].map((star) => {
            const count = data.distribution[String(star)] || 0;
            return <div key={star} className="flex items-center gap-3 text-sm" aria-label={`${star} stars: ${count} reviews`}>
              <span>{star} ★</span><div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-amber-400" style={{ width: `${100 * count / data.count}%` }} /></div><span>{count}</span>
            </div>;
          })}
        </div>}
      </div>
      <div className="mt-4 divide-y divide-slate-100">
        {data.results.map((review, index) => <article key={`${review.created_at}-${index}`} className="py-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><strong>{review.reviewer}</strong><span className="text-xs text-slate-500">{new Date(review.created_at).toLocaleDateString(undefined, { timeZone: "UTC" })}</span></div>
          <RatingStars rating={review.rating} />
          <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{review.comment || "Rating only"}</p>
        </article>)}
      </div>
      {data.results.length < data.count && <button type="button" disabled={busy} onClick={() => void loadMore()} className="mt-2 min-h-11 rounded-lg border px-4 py-2 text-sm font-semibold text-[#001F3F] disabled:opacity-50">{busy ? "Loading..." : "Load more reviews"}</button>}
    </>}
  </section>;
}
