"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, CircleCheck, Loader2, MessagesSquare, Plus, Search, SearchX } from "lucide-react";
import { onAuthStateChanged } from "firebase/auth";

import CreatePostModal from "@/components/community/CreatePostModal";
import PostCard from "@/components/community/PostCard";
import { auth } from "@/lib/firebase";
import {
  COMMUNITY_CATEGORIES,
  DEFAULT_FEED_FILTERS,
  FEED_SORT_OPTIONS,
  FEED_STATUS_OPTIONS,
  SEARCH_MAX,
  fetchCommunityPosts,
  hasActiveFilters,
  type CommunityCategory,
  type CommunityFeedFilters,
  type CommunityFeedSort,
  type CommunityFeedStatus,
  type CommunityPost,
} from "@/lib/community";
import { fetchGarageVehicleOptions, type GarageVehicleOption } from "@/lib/garageVehicles";

const selectClass =
  "w-full bg-transparent py-3 text-sm text-gray-700 outline-none";

function mergePosts(current: CommunityPost[], next: CommunityPost[]) {
  const seen = new Set(current.map((post) => post.id));
  return [...current, ...next.filter((post) => !seen.has(post.id))];
}

function isDefaultFeed(filters: CommunityFeedFilters) {
  return !hasActiveFilters(filters) && filters.sort === DEFAULT_FEED_FILTERS.sort;
}

export default function CommunityPage() {
  // undefined while Firebase restores the session, null when signed out.
  const [viewerUid, setViewerUid] = useState<string | null | undefined>(undefined);
  const signedIn = viewerUid === undefined ? null : viewerUid !== null;
  const [filters, setFilters] = useState<CommunityFeedFilters>(DEFAULT_FEED_FILTERS);
  const [searchInput, setSearchInput] = useState("");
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
  // Ignores feed responses that arrive after the filters changed.
  const feedRequest = useRef(0);

  const loadFeed = useCallback(async (active: CommunityFeedFilters) => {
    const request = ++feedRequest.current;
    setFeedLoading(true);
    setFeedError("");
    setLoadMoreError("");
    try {
      const feed = await fetchCommunityPosts(0, active);
      if (feedRequest.current !== request) return;
      setPosts(feed.results);
      setTotal(feed.count);
    } catch (error) {
      if (feedRequest.current !== request) return;
      setPosts([]);
      setTotal(0);
      setFeedError(error instanceof Error ? error.message : "Unable to load community posts.");
    } finally {
      if (feedRequest.current === request) setFeedLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      session.current += 1;
      feedRequest.current += 1;
      const current = session.current;
      setPosts([]);
      setTotal(0);
      setVehicles([]);
      setVehicleError("");

      if (!user) {
        setViewerUid(null);
        setFeedLoading(false);
        setVehiclesLoading(false);
        return;
      }

      setViewerUid(user.uid);
      setSearchInput("");
      setFilters(DEFAULT_FEED_FILTERS);
      void loadFeed(DEFAULT_FEED_FILTERS);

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

  const showFilters = (next: CommunityFeedFilters) => {
    setFilters(next);
    void loadFeed(next);
  };

  const applyFilters = (changes: Partial<CommunityFeedFilters>) => {
    showFilters({ ...filters, q: searchInput.trim(), ...changes });
  };

  const handleSearch = (event: FormEvent) => {
    event.preventDefault();
    applyFilters({});
  };

  const clearFilters = () => {
    setSearchInput("");
    showFilters(DEFAULT_FEED_FILTERS);
  };

  const loadMore = async () => {
    const request = feedRequest.current;
    setLoadingMore(true);
    setLoadMoreError("");
    try {
      const feed = await fetchCommunityPosts(posts.length, filters);
      if (feedRequest.current !== request) return;
      setPosts((existing) => mergePosts(existing, feed.results));
      setTotal(feed.count);
    } catch (error) {
      if (feedRequest.current !== request) return;
      setLoadMoreError(error instanceof Error ? error.message : "Unable to load more posts.");
    } finally {
      setLoadingMore(false);
    }
  };

  const handleCreated = (post: CommunityPost) => {
    setCreating(false);
    setSuccessMessage("Your post is live in the community.");
    if (isDefaultFeed(filters)) {
      setPosts((existing) => [post, ...existing.filter((item) => item.id !== post.id)]);
      setTotal((count) => count + 1);
      setFeedError("");
    } else {
      // The new post may not match the active filters or sort position.
      void loadFeed(filters);
    }
  };

  const closeModal = useCallback(() => setCreating(false), []);

  const handlePostUpdated = useCallback((updated: CommunityPost) => {
    setPosts((existing) => existing.map((post) => (post.id === updated.id ? updated : post)));
  }, []);

  const filtered = hasActiveFilters(filters);
  const showClear = filtered || filters.sort !== DEFAULT_FEED_FILTERS.sort || Boolean(searchInput);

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

      {signedIn && (
        <section className="mt-8 rounded-2xl bg-[#001F3F] p-4 shadow-sm">
          <div className="mb-3">
            <h2 className="text-xl font-bold text-white">Find a discussion</h2>
            <p className="mt-1 text-sm text-blue-100">
              Search titles and descriptions, or narrow by category and status.
            </p>
          </div>

          <form
            onSubmit={handleSearch}
            className="grid gap-2 md:grid-cols-[minmax(0,1fr)_170px_150px_120px_auto]"
          >
            <div className="flex items-center rounded-xl bg-white px-4">
              <Search size={18} className="mr-3 shrink-0 text-gray-400" />
              <input
                type="search"
                value={searchInput}
                maxLength={SEARCH_MAX}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search posts (e.g. squealing brakes)"
                aria-label="Search posts"
                className="w-full bg-transparent py-3 text-sm text-gray-700 outline-none"
              />
            </div>

            <div className="flex items-center rounded-xl bg-white px-4">
              <select
                value={filters.category}
                onChange={(event) => applyFilters({ category: event.target.value as CommunityCategory | "" })}
                aria-label="Category"
                className={selectClass}
              >
                <option value="">All Categories</option>
                {COMMUNITY_CATEGORIES.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center rounded-xl bg-white px-4">
              <select
                value={filters.status}
                onChange={(event) => applyFilters({ status: event.target.value as CommunityFeedStatus })}
                aria-label="Status"
                className={selectClass}
              >
                {FEED_STATUS_OPTIONS.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center rounded-xl bg-white px-4">
              <select
                value={filters.sort}
                onChange={(event) => applyFilters({ sort: event.target.value as CommunityFeedSort })}
                aria-label="Sort"
                className={selectClass}
              >
                {FEED_SORT_OPTIONS.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              className="flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 font-semibold text-[#001F3F] transition hover:bg-gray-100"
            >
              Search
              <ArrowRight size={17} />
            </button>
          </form>
        </section>
      )}

      <section className="mt-8">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-[#001F3F]">
              {filtered ? "Matching Discussions" : "Latest Discussions"}
            </h2>
            {signedIn && !feedLoading && !feedError && (
              <p className="mt-1 text-sm text-gray-500">
                {total === 1 ? "1 post" : `${total.toLocaleString()} posts`}
                {filtered ? " match your filters." : " from the MotorMate community."}
              </p>
            )}
          </div>

          {signedIn && showClear && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-sm font-semibold text-[#001F3F] hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>

        {signedIn === false ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-gray-500">
            Sign in to view and join community discussions.
          </div>
        ) : feedLoading || signedIn === null ? (
          <div className="flex h-48 items-center justify-center rounded-2xl border border-slate-200 bg-white text-gray-500">
            <Loader2 size={22} className="mr-3 animate-spin" />
            {filtered ? "Searching discussions..." : "Loading community posts..."}
          </div>
        ) : feedError && posts.length === 0 ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {feedError}
            <button
              type="button"
              onClick={() => void loadFeed(filters)}
              className="ml-2 font-semibold underline"
            >
              Retry
            </button>
          </div>
        ) : posts.length === 0 && filtered ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <SearchX size={34} className="mx-auto text-gray-300" />
            <h3 className="mt-3 text-base font-semibold text-gray-800">No discussions match your filters.</h3>
            <p className="mt-1 text-sm text-gray-500">
              Try a different search term, category, or status.
            </p>
            <button
              type="button"
              onClick={clearFilters}
              className="mt-5 inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-[#001F3F] transition hover:bg-slate-50"
            >
              Clear filters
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
