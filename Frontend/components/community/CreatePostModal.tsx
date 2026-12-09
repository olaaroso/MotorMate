"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Loader2, SquarePen, X } from "lucide-react";
import {
  COMMUNITY_CATEGORIES,
  CommunityApiError,
  POST_BODY_MAX,
  POST_TITLE_MAX,
  POST_TITLE_MIN,
  createCommunityPost,
  type CommunityCategory,
  type CommunityPost,
} from "@/lib/community";
import type { GarageVehicleOption } from "@/lib/garageVehicles";

const fieldClass =
  "mt-1 w-full rounded-xl border border-slate-300 bg-white p-2.5 text-sm outline-none transition focus:border-[#001F3F] focus:ring-2 focus:ring-[#001F3F]/10";
const labelClass = "block text-xs font-semibold uppercase tracking-wider text-slate-600";

type CreatePostModalProps = {
  vehicles: GarageVehicleOption[];
  vehiclesLoading: boolean;
  vehicleError: string;
  onClose: () => void;
  onCreated: (post: CommunityPost) => void;
};

export default function CreatePostModal({
  vehicles,
  vehiclesLoading,
  vehicleError,
  onClose,
  onCreated,
}: CreatePostModalProps) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState<CommunityCategory | "">("");
  const [vehicleId, setVehicleId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const trimmedTitle = title.trim();
  const trimmedBody = body.trim();

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose, submitting]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");

    if (trimmedTitle.length < POST_TITLE_MIN || trimmedTitle.length > POST_TITLE_MAX) {
      setError(`Title must be between ${POST_TITLE_MIN} and ${POST_TITLE_MAX} characters.`);
      return;
    }
    if (!trimmedBody || trimmedBody.length > POST_BODY_MAX) {
      setError(`Add a description of up to ${POST_BODY_MAX.toLocaleString()} characters.`);
      return;
    }
    if (!category) {
      setError("Choose a category.");
      return;
    }

    setSubmitting(true);
    try {
      const post = await createCommunityPost({
        title: trimmedTitle,
        body: trimmedBody,
        category,
        ...(vehicleId ? { vehicle_id: vehicleId } : {}),
      });
      onCreated(post);
    } catch (err) {
      if (err instanceof CommunityApiError && err.status === 404 && vehicleId) {
        setError("That vehicle is no longer in your Garage. Choose another vehicle or post without one.");
      } else {
        setError(err instanceof Error ? err.message : "Unable to create your post.");
      }
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-post-title"
        className="max-h-[calc(100dvh_-_2rem)] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <SquarePen className="text-[#001F3F]" size={20} />
            <h3 id="create-post-title" className="text-lg font-bold text-[#001F3F]">
              Start a Discussion
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
            aria-label="Close new post"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="post-title" className={labelClass}>Title</label>
            <input
              id="post-title"
              type="text"
              value={title}
              maxLength={POST_TITLE_MAX}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g. Grinding noise when braking at low speed"
              className={fieldClass}
              required
            />
            <p className="mt-1 text-right text-xs text-slate-400">
              {trimmedTitle.length}/{POST_TITLE_MAX}
            </p>
          </div>

          <div>
            <label htmlFor="post-body" className={labelClass}>Details</label>
            <textarea
              id="post-body"
              value={body}
              maxLength={POST_BODY_MAX}
              rows={6}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Describe the symptoms, what you've tried, and any repairs so far."
              className={`${fieldClass} resize-y`}
              required
            />
            <p className="mt-1 text-right text-xs text-slate-400">
              {trimmedBody.length.toLocaleString()}/{POST_BODY_MAX.toLocaleString()}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="post-category" className={labelClass}>Category</label>
              <select
                id="post-category"
                value={category}
                onChange={(event) => setCategory(event.target.value as CommunityCategory | "")}
                className={fieldClass}
                required
              >
                <option value="">Choose a category</option>
                {COMMUNITY_CATEGORIES.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="post-vehicle" className={labelClass}>Vehicle (optional)</label>
              <select
                id="post-vehicle"
                value={vehicleId}
                onChange={(event) => setVehicleId(event.target.value)}
                disabled={vehiclesLoading || vehicles.length === 0}
                className={`${fieldClass} disabled:cursor-not-allowed disabled:text-slate-400`}
              >
                <option value="">
                  {vehiclesLoading ? "Loading your Garage..." : "No vehicle attached"}
                </option>
                {vehicles.map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>{vehicle.label}</option>
                ))}
              </select>
              {vehicleError ? (
                <p className="mt-1 text-xs text-amber-700">
                  {vehicleError} You can still post without a vehicle.
                </p>
              ) : !vehiclesLoading && vehicles.length === 0 ? (
                <p className="mt-1 text-xs text-slate-400">No vehicles saved in your Garage yet.</p>
              ) : (
                <p className="mt-1 text-xs text-slate-400">Shows year, make, model and mileage only.</p>
              )}
            </div>
          </div>

          {error && (
            <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-600">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-[#001F3F] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#003366] disabled:opacity-50"
            >
              {submitting && <Loader2 size={16} className="animate-spin" />}
              {submitting ? "Posting..." : "Post"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
