import Link from "next/link";
import { MessageSquare } from "lucide-react";
import PostMeta from "@/components/community/PostMeta";
import UpvoteButton from "@/components/community/UpvoteButton";
import VehicleBadge from "@/components/community/VehicleBadge";
import type { CommunityPost } from "@/lib/community";

type PostCardProps = {
  post: CommunityPost;
  onPostUpdated: (post: CommunityPost) => void;
};

export default function PostCard({ post, onPostUpdated }: PostCardProps) {
  const href = `/community/${encodeURIComponent(post.id)}`;

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_8px_30px_rgba(15,23,42,0.04)] transition hover:border-slate-300">
      <PostMeta post={post} />

      <Link href={href} className="group mt-4 block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[#001F3F]/30">
        <h3 className="whitespace-pre-wrap break-words text-lg font-bold text-[#001F3F] group-hover:underline">
          {post.title}
        </h3>
        <p className="mt-2 line-clamp-4 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">
          {post.body}
        </p>
      </Link>

      {post.vehicle && (
        <div className="mt-4">
          <VehicleBadge vehicle={post.vehicle} />
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-4 border-t border-slate-100 pt-4 text-sm text-slate-500">
        <UpvoteButton
          target="post"
          targetId={post.id}
          count={post.vote_count}
          voted={post.viewer_has_voted}
          onChange={(result) => onPostUpdated({
            ...post,
            vote_count: result.vote_count,
            viewer_has_voted: result.viewer_has_voted,
          })}
        />
        <Link
          href={href}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 transition hover:bg-slate-50 hover:text-[#001F3F]"
        >
          <MessageSquare size={16} />
          {post.comment_count} {post.comment_count === 1 ? "comment" : "comments"}
        </Link>
      </div>
    </article>
  );
}
