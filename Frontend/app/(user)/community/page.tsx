"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleCheck, Loader2, MessagesSquare, Plus } from "lucide-react";
import { onAuthStateChanged } from "firebase/auth";

import CreatePostModal from "@/components/community/CreatePostModal";
import PostCard from "@/components/community/PostCard";
import { auth } from "@/lib/firebase";
import { fetchCommunityPosts, type CommunityPost } from "@/lib/community";
import { fetchGarageVehicleOptions, type GarageVehicleOption } from "@/lib/garageVehicles";

function mergePosts(current: CommunityPost[], next: CommunityPost[]) {
  const seen = new Set(current.map((post) => post.id));
  return [...current, ...next.filter((post) => !seen.has(post.id))];
}

export default function CommunityPage() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [total, setTotal] = useState(0);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState("");

  const [vehicles, setVehicles] = useState<GarageVehicleOption[]>([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(true);
  const [vehicleError, setVehicleError] = useState("");

  const [creating, setCreating] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  // Ignores responses that arrive after the signed-in user changed.
  const session = useRef(0);

  const loadFeed = useCallback(async () => {
    const current = session.current;
    setFeedLoading(true);
    setFeedError("");
    try {
      const feed = await fetchCommunityPosts(0);
      if (session.current !== current) return;
      setPosts(feed.results);
      setTotal(feed.count);
    } catch (error) {
      if (session.current !== current) return;
      setFeedError(error instanceof Error ? error.message : "Unable to load community posts.");
    } finally {
      if (session.current === current) setFeedLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      session.current += 1;
      const current = session.current;
      setPosts([]);
      setTotal(0);
      setVehicles([]);
      setVehicleError("");

      if (!user) {
        setSignedIn(false);
        setFeedLoading(false);
        setVehiclesLoading(false);
        return;
      }

      setSignedIn(true);
      void loadFeed();

      setVehiclesLoading(true);
      fetchGarageVehicleOptions(user.uid)
        .then((options) => {
          if (session.current === current) setVehicles(options);
        })
        .catch((error) => {
          if (session.current !== current) return;
          console.error("Failed to load Garage vehicles:", error);
          setVehicleError("We couldn't load your Garage vehicles.");
        })
        .finally(() => {
          if (session.current === current) setVehiclesLoading(false);
        });
    });
    return () => unsubscribe();
  }, [loadFeed]);

  useEffect(() => {
    if (!successMessage) return;
    const timer = window.setTimeout(() => setSuccessMessage(""), 4000);
    return () => window.clearTimeout(timer);
  }, [successMessage]);

  const loadMore = async () => {
    const current = session.current;
    setLoadingMore(true);
    setLoadMoreError("");
    try {
      const feed = await fetchCommunityPosts(posts.length);
      if (session.current !== current) return;
      setPosts((existing) => mergePosts(existing, feed.results));
      setTotal(feed.count);
    } catch (error) {
      if (session.current !== current) return;
      setLoadMoreError(error instanceof Error ? error.message : "Unable to load more posts.");
    } finally {
      if (session.current === current) setLoadingMore(false);
    }
  };

  const handleCreated = (post: CommunityPost) => {
    setPosts((existing) => [post, ...existing.filter((item) => item.id !== post.id)]);
    setTotal((count) => count + 1);
    setCreating(false);
    setFeedError("");
    setSuccessMessage("Your post is live in the community.");
  };

  const closeModal = useCallback(() => setCreating(false), []);

  const handlePostUpdated = useCallback((updated: CommunityPost) => {
    setPosts((existing) => existing.map((post) => (post.id === updated.id ? updated : post)));
  }, []);

  return (
    <div className="mx-auto max-w-5xl p-8">
      <section className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-1 text-sm font-semibold uppercase tracking-wider text-blue-600">
            Community
          </p>
          <h1 className="text-3xl font-bold text-[#001F3F]">
            Ask, share, and solve car problems.
          </h1>
          <p className="mt-2 max-w-2xl text-gray-500">
            Discuss repairs, maintenance, and modifications with other MotorMate drivers.
            Attach a Garage vehicle so others know exactly what you drive.
          </p>
        </div>

        {signedIn && (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#001F3F] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#003366]"
          >
            <Plus size={17} />
            New Post
          </button>
        )}
      </section>

      {successMessage && (
        <div role="status" className="mt-6 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 p-4 text-sm font-medium text-green-700">
          <CircleCheck size={18} />
          {successMessage}
        </div>
      )}

      <section className="mt-8">
        <div className="mb-5">
          <h2 className="text-xl font-bold text-[#001F3F]">Latest Discussions</h2>
          {signedIn && !feedLoading && !feedError && (
            <p className="mt-1 text-sm text-gray-500">
              {total === 1 ? "1 post" : `${total.toLocaleString()} posts`} from the MotorMate community.
            </p>
          )}
        </div>

        {signedIn === false ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-gray-500">
            Sign in to view and join community discussions.
          </div>
        ) : feedLoading || signedIn === null ? (
          <div className="flex h-48 items-center justify-center rounded-2xl border border-slate-200 bg-white text-gray-500">
            <Loader2 size={22} className="mr-3 animate-spin" />
            Loading community posts...
          </div>
        ) : feedError && posts.length === 0 ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {feedError}
            <button
              type="button"
              onClick={() => void loadFeed()}
              className="ml-2 font-semibold underline"
            >
              Retry
            </button>
          </div>
        ) : posts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <MessagesSquare size={34} className="mx-auto text-gray-300" />
            <h3 className="mt-3 text-base font-semibold text-gray-800">No discussions yet</h3>
            <p className="mt-1 text-sm text-gray-500">
              Be the first to ask a question or share a fix.
            </p>
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#001F3F] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#003366]"
            >
              <Plus size={17} />
              Start a Discussion
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {posts.map((post) => (
              <PostCard key={post.id} post={post} onPostUpdated={handlePostUpdated} />
            ))}

            {loadMoreError && (
              <p role="alert" className="text-sm text-red-700">{loadMoreError}</p>
            )}
            {posts.length < total && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => void loadMore()}
                  disabled={loadingMore}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-[#001F3F] transition hover:bg-slate-50 disabled:opacity-50"
                >
                  {loadingMore && <Loader2 size={16} className="animate-spin" />}
                  {loadingMore ? "Loading..." : "Load more"}
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {creating && (
        <CreatePostModal
          vehicles={vehicles}
          vehiclesLoading={vehiclesLoading}
          vehicleError={vehicleError}
          onClose={closeModal}
          onCreated={handleCreated}
        />
      )}
    </div>
  );
}
