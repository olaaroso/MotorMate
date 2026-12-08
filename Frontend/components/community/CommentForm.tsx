"use client";

import { useState, type FormEvent } from "react";
import { Loader2, Send } from "lucide-react";
import { COMMENT_BODY_MAX, createComment, type CommunityComment } from "@/lib/community";

type CommentFormProps = {
  postId: string;
  onCreated: (comment: CommunityComment) => void;
};

export default function CommentForm({ postId, onCreated }: CommentFormProps) {
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const trimmed = body.trim();

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setError("");
    if (!trimmed || trimmed.length > COMMENT_BODY_MAX) {
      setError(`Write a comment of up to ${COMMENT_BODY_MAX.toLocaleString()} characters.`);
      return;
    }

    setSubmitting(true);
    try {
      onCreated(await createComment(postId, trimmed));
      setBody("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add your comment.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="rounded-2xl border border-slate-200 bg-white p-5">
      <label htmlFor="comment-body" className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
        Add a comment
      </label>
      <textarea
        id="comment-body"
        value={body}
        maxLength={COMMENT_BODY_MAX}
        rows={4}
        onChange={(event) => setBody(event.target.value)}
        placeholder="Share a fix, ask a follow-up question, or describe what worked for you."
        className="mt-2 w-full resize-y rounded-xl border border-slate-300 bg-white p-3 text-sm outline-none transition focus:border-[#001F3F] focus:ring-2 focus:ring-[#001F3F]/10"
      />
      {error && (
        <div role="alert" className="mt-2 rounded-xl bg-red-50 p-3 text-sm text-red-600">
          {error}
        </div>
      )}
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-xs text-slate-400">
          {trimmed.length.toLocaleString()}/{COMMENT_BODY_MAX.toLocaleString()}
        </p>
        <button
          type="submit"
          disabled={submitting || !trimmed}
          className="inline-flex items-center gap-2 rounded-xl bg-[#001F3F] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#003366] disabled:opacity-50"
        >
          {submitting ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
          {submitting ? "Posting..." : "Comment"}
        </button>
      </div>
    </form>
  );
}
