"use client";

import { useState } from "react";
import { CircleCheck, Loader2, Trash2 } from "lucide-react";
import { authorInitials } from "@/components/community/PostMeta";
import UpvoteButton from "@/components/community/UpvoteButton";
import { deleteComment, formatCommunityDate, type CommunityComment } from "@/lib/community";

type CommentCardProps = {
  comment: CommunityComment;
  isSolution: boolean;
  canMarkSolution: boolean;
  onSetSolution: (commentId: string | null) => Promise<void>;
  onUpdated: (comment: CommunityComment) => void;
  onDeleted: (commentId: string) => void;
};

export default function CommentCard({
  comment,
  isSolution,
  canMarkSolution,
  onSetSolution,
  onUpdated,
  onDeleted,
}: CommentCardProps) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [savingSolution, setSavingSolution] = useState(false);
  const [error, setError] = useState("");
  const postedAt = formatCommunityDate(comment.created_at);

  const toggleSolution = async () => {
    if (savingSolution) return;
    setSavingSolution(true);
    setError("");
    try {
      await onSetSolution(isSolution ? null : comment.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update the solution.");
    } finally {
      setSavingSolution(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    setError("");
    try {
      await deleteComment(comment.id);
      onDeleted(comment.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete this comment.");
      setDeleting(false);
    }
  };

  return (
    <article
      className={isSolution ? "my-4 rounded-xl border border-green-200 bg-green-50/60 px-4 py-4" : "py-5"}
      aria-label={isSolution ? "Accepted solution" : undefined}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[11px] font-bold text-[#001F3F]">
            {authorInitials(comment.author_name)}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">
              {comment.author_name}
              {comment.is_mine && <span className="ml-2 text-xs font-medium text-slate-400">(you)</span>}
            </p>
            {postedAt && (
              <time dateTime={comment.created_at} className="text-xs text-slate-500">
                {postedAt}
              </time>
            )}
          </div>
        </div>
        {isSolution && (
          <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-700">
            <CircleCheck size={14} />
            Solution
          </span>
        )}
      </div>

      <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">
        {comment.body}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <UpvoteButton
          target="comment"
          targetId={comment.id}
          count={comment.vote_count}
          voted={comment.viewer_has_voted}
          onChange={(result) => onUpdated({
            ...comment,
            vote_count: result.vote_count,
            viewer_has_voted: result.viewer_has_voted,
          })}
        />

        {canMarkSolution && (
          <button
            type="button"
            onClick={() => void toggleSolution()}
            disabled={savingSolution}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium transition disabled:opacity-60 ${
              isSolution
                ? "text-green-700 hover:bg-green-100"
                : "text-slate-500 hover:bg-green-50 hover:text-green-700"
            }`}
          >
            {savingSolution ? <Loader2 size={15} className="animate-spin" /> : <CircleCheck size={15} />}
            {isSolution ? "Remove solution" : "Mark as solution"}
          </button>
        )}

        {comment.is_mine && !confirming && (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-slate-500 transition hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 size={15} />
            Delete
          </button>
        )}

        {comment.is_mine && confirming && (
          <span className="inline-flex flex-wrap items-center gap-2 rounded-lg bg-red-50 px-3 py-1.5 text-sm text-red-700">
            Delete this comment permanently?
            <button
              type="button"
              onClick={() => void handleDelete()}
              disabled={deleting}
              className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
            >
              {deleting && <Loader2 size={13} className="animate-spin" />}
              {deleting ? "Deleting..." : "Delete"}
            </button>
            <button
              type="button"
              onClick={() => { setConfirming(false); setError(""); }}
              disabled={deleting}
              className="rounded-md px-2 py-1 text-xs font-semibold text-slate-600 transition hover:bg-white disabled:opacity-60"
            >
              Cancel
            </button>
          </span>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>
      )}
    </article>
  );
}
