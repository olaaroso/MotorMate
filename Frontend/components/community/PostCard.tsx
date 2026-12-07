import { ArrowBigUp, CircleCheck, MessageSquare } from "lucide-react";
import VehicleBadge from "@/components/community/VehicleBadge";
import { categoryLabel, type CommunityPost } from "@/lib/community";

function formatPostedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export default function PostCard({ post }: { post: CommunityPost }) {
  const postedAt = formatPostedAt(post.created_at);
  const initials = post.author_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "MM";

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#001F3F] text-xs font-bold text-white">
            {initials}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">
              {post.author_name}
              {post.is_mine && <span className="ml-2 text-xs font-medium text-slate-400">(you)</span>}
            </p>
            {postedAt && (
              <time dateTime={post.created_at} className="text-xs text-slate-500">
                {postedAt}
              </time>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {post.solved && (
            <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-3 py-1 text-xs font-semibold text-green-700">
              <CircleCheck size={14} />
              Answered
            </span>
          )}
          <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-[#001F3F]">
            {categoryLabel(post.category)}
          </span>
        </div>
      </div>

      <h3 className="mt-4 whitespace-pre-wrap break-words text-lg font-bold text-[#001F3F]">
        {post.title}
      </h3>
      <p className="mt-2 line-clamp-4 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">
        {post.body}
      </p>

      {post.vehicle && (
        <div className="mt-4">
          <VehicleBadge vehicle={post.vehicle} />
        </div>
      )}

      <div className="mt-5 flex items-center gap-5 border-t border-slate-100 pt-4 text-sm text-slate-500">
        <span className="inline-flex items-center gap-1.5" aria-label={`${post.vote_count} upvotes`}>
          <ArrowBigUp size={18} />
          {post.vote_count}
        </span>
        <span className="inline-flex items-center gap-1.5" aria-label={`${post.comment_count} comments`}>
          <MessageSquare size={16} />
          {post.comment_count}
        </span>
      </div>
    </article>
  );
}
