"use client";

import { useState } from "react";
import { ArrowBigUp, Loader2 } from "lucide-react";
import {
  setCommunityVote,
  type CommunityVoteResult,
  type CommunityVoteTarget,
} from "@/lib/community";

type UpvoteButtonProps = {
  target: CommunityVoteTarget;
  targetId: string;
  count: number;
  voted: boolean;
  onChange: (result: CommunityVoteResult) => void;
};

export default function UpvoteButton({ target, targetId, count, voted, onChange }: UpvoteButtonProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const toggle = async () => {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      onChange(await setCommunityVote(target, targetId, !voted));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update your vote.");
    } finally {
      setPending(false);
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={pending}
        aria-pressed={voted}
        aria-label={`${voted ? "Remove upvote" : "Upvote"} (${count} ${count === 1 ? "upvote" : "upvotes"})`}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm font-semibold transition disabled:cursor-wait disabled:opacity-70 ${
          voted
            ? "border-[#001F3F] bg-[#001F3F] text-white hover:bg-[#003366]"
            : "border-slate-200 bg-white text-slate-600 hover:border-[#001F3F]/40 hover:text-[#001F3F]"
        }`}
      >
        {pending ? (
          <Loader2 size={16} className="animate-spin" />
        ) : (
          <ArrowBigUp size={18} fill={voted ? "currentColor" : "none"} />
        )}
        {count}
      </button>
      {error && (
        <span role="alert" className="text-xs text-red-600">
          {error}
        </span>
      )}
    </span>
  );
}
