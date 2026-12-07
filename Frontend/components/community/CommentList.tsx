import { Loader2, MessageSquare } from "lucide-react";
import CommentCard from "@/components/community/CommentCard";
import type { CommunityComment } from "@/lib/community";

type CommentListProps = {
  comments: CommunityComment[];
  total: number;
  loading: boolean;
  error: string;
  loadingMore: boolean;
  onRetry: () => void;
  onLoadMore: () => void;
  onUpdated: (comment: CommunityComment) => void;
  onDeleted: (commentId: string) => void;
};

export default function CommentList({
  comments,
  total,
  loading,
  error,
  loadingMore,
  onRetry,
  onLoadMore,
  onUpdated,
  onDeleted,
}: CommentListProps) {
  if (loading) {
    return (
      <div className="flex h-32 items-center justify-center text-sm text-gray-500">
        <Loader2 size={20} className="mr-3 animate-spin" />
        Loading comments...
      </div>
    );
  }

  if (error && comments.length === 0) {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {error}
        <button type="button" onClick={onRetry} className="ml-2 font-semibold underline">
          Retry
        </button>
      </div>
    );
  }

  if (comments.length === 0) {
    return (
      <div className="py-10 text-center">
        <MessageSquare size={30} className="mx-auto text-gray-300" />
        <p className="mt-3 text-sm font-semibold text-gray-800">No comments yet</p>
        <p className="mt-1 text-sm text-gray-500">Be the first to suggest a fix.</p>
      </div>
    );
  }

  return (
    <div>
      <div className="divide-y divide-slate-100">
        {comments.map((comment) => (
          <CommentCard key={comment.id} comment={comment} onUpdated={onUpdated} onDeleted={onDeleted} />
        ))}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      {comments.length < total && (
        <button
          type="button"
          onClick={onLoadMore}
          disabled={loadingMore}
          className="mt-2 inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-[#001F3F] transition hover:bg-slate-50 disabled:opacity-50"
        >
          {loadingMore && <Loader2 size={15} className="animate-spin" />}
          {loadingMore ? "Loading..." : "Load more comments"}
        </button>
      )}
    </div>
  );
}
