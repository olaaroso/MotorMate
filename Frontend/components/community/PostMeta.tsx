import { CircleCheck } from "lucide-react";
import { categoryLabel, formatCommunityDate, type CommunityPost } from "@/lib/community";

export function authorInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "MM";
}

export default function PostMeta({ post }: { post: CommunityPost }) {
  const postedAt = formatCommunityDate(post.created_at);

  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#001F3F] text-xs font-bold text-white">
          {authorInitials(post.author_name)}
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
  );
}
