"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Loader2, MessagesSquare } from "lucide-react";
import { onAuthStateChanged } from "firebase/auth";

import CommentForm from "@/components/community/CommentForm";
import CommentList from "@/components/community/CommentList";
import PostMeta from "@/components/community/PostMeta";
import UpvoteButton from "@/components/community/UpvoteButton";
import VehicleBadge from "@/components/community/VehicleBadge";
import { auth } from "@/lib/firebase";
import {
  CommunityApiError,
  fetchCommunityPost,
  fetchPostComments,
  setPostSolution,
  type CommunityComment,
  type CommunityPost,
} from "@/lib/community";

function mergeComments(current: CommunityComment[], next: CommunityComment[]) {
  const seen = new Set(current.map((comment) => comment.id));
  return [...current, ...next.filter((comment) => !seen.has(comment.id))];
}

function BackLink() {
  return (
    <Link
      href="/community"
      className="inline-flex items-center gap-2 text-sm font-semibold text-[#001F3F] hover:underline"
    >
      <ArrowLeft size={16} />
      Back to Community
    </Link>
  );
}

export default function CommunityPostPage() {
  const params = useParams<{ postId: string }>();
  const postId = decodeURIComponent(String(params.postId || ""));

  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [post, setPost] = useState<CommunityPost | null>(null);
  const [postLoading, setPostLoading] = useState(true);
  const [postError, setPostError] = useState("");
  const [notFound, setNotFound] = useState(false);

  const [comments, setComments] = useState<CommunityComment[]>([]);
  // The accepted comment as last returned by the server, even if it is not on a loaded page.
  const [serverSolution, setServerSolution] = useState<CommunityComment | null>(null);
  const [commentTotal, setCommentTotal] = useState(0);
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [commentsError, setCommentsError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  // Ignores responses that arrive after the signed-in user or post changed.
  const session = useRef(0);
  // New comments are appended locally but sit at the end of the server's order,
  // so they must not count toward the "load more" offset.
  const localCommentIds = useRef(new Set<string>());

  const loadPost = useCallback(async () => {
    const current = session.current;
    setPostLoading(true);
    setPostError("");
    setNotFound(false);
    try {
      const loaded = await fetchCommunityPost(postId);
      if (session.current === current) setPost(loaded);
    } catch (error) {
      if (session.current !== current) return;
      if (error instanceof CommunityApiError && (error.status === 404 || error.status === 400)) {
        setNotFound(true);
      } else {
        setPostError(error instanceof Error ? error.message : "Unable to load this post.");
      }
    } finally {
      if (session.current === current) setPostLoading(false);
    }
  }, [postId]);

  const loadComments = useCallback(async () => {
    const current = session.current;
    setCommentsLoading(true);
    setCommentsError("");
    try {
      const page = await fetchPostComments(postId, 0);
      if (session.current !== current) return;
      localCommentIds.current = new Set();
      setComments(page.results);
      setServerSolution(page.solution);
      setCommentTotal(page.count);
    } catch (error) {
      if (session.current !== current) return;
      setCommentsError(error instanceof Error ? error.message : "Unable to load comments.");
    } finally {
      if (session.current === current) setCommentsLoading(false);
    }
  }, [postId]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      session.current += 1;
      setPost(null);
      setComments([]);
      setServerSolution(null);
      setCommentTotal(0);
      if (!user) {
        setSignedIn(false);
        setPostLoading(false);
        setCommentsLoading(false);
        return;
      }
      setSignedIn(true);
      void loadPost();
      void loadComments();
    });
    return () => unsubscribe();
  }, [loadPost, loadComments]);

  const loadMoreComments = async () => {
    const current = session.current;
    setLoadingMore(true);
    setCommentsError("");
    try {
      const fetched = comments.filter((comment) => !localCommentIds.current.has(comment.id)).length;
      const page = await fetchPostComments(postId, fetched);
      if (session.current !== current) return;
      const localIds = new Set(localCommentIds.current);
      page.results.forEach((comment) => localCommentIds.current.delete(comment.id));
      setComments((existing) => {
        const local = existing.filter((comment) => localIds.has(comment.id));
        const loaded = existing.filter((comment) => !localIds.has(comment.id));
        return mergeComments(mergeComments(loaded, page.results), local);
      });
      setCommentTotal(page.count);
    } catch (error) {
      if (session.current !== current) return;
      setCommentsError(error instanceof Error ? error.message : "Unable to load more comments.");
    } finally {
      if (session.current === current) setLoadingMore(false);
    }
  };

  const handleCommentCreated = (comment: CommunityComment) => {
    localCommentIds.current.add(comment.id);
    setComments((existing) => mergeComments(existing, [comment]));
    setCommentTotal((count) => count + 1);
    setPost((current) => current && { ...current, comment_count: current.comment_count + 1 });
  };

  const handleCommentUpdated = useCallback((updated: CommunityComment) => {
    setComments((existing) => existing.map((comment) => (comment.id === updated.id ? updated : comment)));
    setServerSolution((current) => (current?.id === updated.id ? updated : current));
  }, []);

  const handleCommentDeleted = useCallback((commentId: string) => {
    setComments((existing) => existing.filter((comment) => comment.id !== commentId));
    setServerSolution((current) => (current?.id === commentId ? null : current));
    setCommentTotal((count) => Math.max(0, count - 1));
    // The backend un-solves the post when its accepted comment is deleted.
    setPost((current) => current && {
      ...current,
      comment_count: Math.max(0, current.comment_count - 1),
      ...(current.accepted_comment_id === commentId ? { solved: false, accepted_comment_id: null } : {}),
    });
  }, []);

  const handleSetSolution = useCallback(async (commentId: string | null) => {
    const updated = await setPostSolution(postId, commentId);
    setPost(updated);
  }, [postId]);

  const acceptedId = post?.accepted_comment_id ?? null;
  const pinnedSolution = acceptedId
    ? comments.find((comment) => comment.id === acceptedId)
      ?? (serverSolution?.id === acceptedId ? serverSolution : null)
    : null;

  if (signedIn === false) {
    return (
      <div className="mx-auto max-w-4xl p-8">
        <BackLink />
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-gray-500">
          Sign in to view and join community discussions.
        </div>
      </div>
    );
  }

  if (signedIn === null || postLoading) {
    return (
      <div className="mx-auto max-w-4xl p-8">
        <BackLink />
        <div className="mt-6 flex h-48 items-center justify-center rounded-2xl border border-slate-200 bg-white text-gray-500">
          <Loader2 size={22} className="mr-3 animate-spin" />
          Loading post...
        </div>
      </div>
    );
  }

  if (notFound || (!post && !postError)) {
    return (
      <div className="mx-auto max-w-4xl p-8">
        <BackLink />
        <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <MessagesSquare size={34} className="mx-auto text-gray-300" />
          <h1 className="mt-3 text-base font-semibold text-gray-800">Post not found</h1>
          <p className="mt-1 text-sm text-gray-500">This discussion was deleted or the link is incorrect.</p>
        </div>
      </div>
    );
  }

  if (!post) {
    return (
      <div className="mx-auto max-w-4xl p-8">
        <BackLink />
        <div role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {postError}
          <button type="button" onClick={() => void loadPost()} className="ml-2 font-semibold underline">
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl p-8">
      <BackLink />

      <article className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_8px_30px_rgba(15,23,42,0.04)] sm:p-8">
        <PostMeta post={post} />

        <h1 className="mt-5 whitespace-pre-wrap break-words text-2xl font-bold text-[#001F3F]">
          {post.title}
        </h1>
        <p className="mt-4 whitespace-pre-wrap break-words text-[15px] leading-7 text-slate-700">
          {post.body}
        </p>

        {post.vehicle && (
          <div className="mt-5">
            <VehicleBadge vehicle={post.vehicle} />
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-4 border-t border-slate-100 pt-4 text-sm text-slate-500">
          <UpvoteButton
            target="post"
            targetId={post.id}
            count={post.vote_count}
            voted={post.viewer_has_voted}
            onChange={(result) => setPost((current) => current && {
              ...current,
              vote_count: result.vote_count,
              viewer_has_voted: result.viewer_has_voted,
            })}
          />
          <span>
            {post.comment_count} {post.comment_count === 1 ? "comment" : "comments"}
          </span>
        </div>
      </article>

      <section className="mt-8">
        <h2 className="text-xl font-bold text-[#001F3F]">Comments</h2>
        <div className="mt-4">
          <CommentForm postId={post.id} onCreated={handleCommentCreated} />
        </div>
        <div className="mt-4 rounded-2xl border border-slate-200 bg-white px-5 sm:px-6">
          <CommentList
            comments={comments}
            solution={pinnedSolution}
            canMarkSolution={post.can_mark_solution}
            onSetSolution={handleSetSolution}
            total={commentTotal}
            loading={commentsLoading}
            error={commentsError}
            loadingMore={loadingMore}
            onRetry={() => void loadComments()}
            onLoadMore={() => void loadMoreComments()}
            onUpdated={handleCommentUpdated}
            onDeleted={handleCommentDeleted}
          />
        </div>
      </section>
    </div>
  );
}
