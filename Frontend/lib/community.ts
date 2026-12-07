import { authenticatedFetch } from "@/lib/authenticatedFetch";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

export const COMMUNITY_CATEGORIES = [
  { value: "general", label: "General" },
  { value: "engine", label: "Engine" },
  { value: "brakes", label: "Brakes" },
  { value: "electrical", label: "Electrical" },
  { value: "maintenance", label: "Maintenance" },
  { value: "tires_wheels", label: "Tires & Wheels" },
  { value: "modifications", label: "Modifications" },
] as const;

export type CommunityCategory = (typeof COMMUNITY_CATEGORIES)[number]["value"];

export const POST_TITLE_MIN = 5;
export const POST_TITLE_MAX = 150;
export const POST_BODY_MAX = 5000;
export const COMMENT_BODY_MAX = 3000;
export const COMMUNITY_PAGE_SIZE = 20;
export const COMMENTS_PAGE_SIZE = 50;
export const SEARCH_MAX = 100;

export const FEED_STATUS_OPTIONS = [
  { value: "", label: "All Posts" },
  { value: "solved", label: "Answered" },
  { value: "unsolved", label: "Unanswered" },
] as const;

export const FEED_SORT_OPTIONS = [
  { value: "new", label: "Newest" },
  { value: "top", label: "Top" },
  { value: "oldest", label: "Oldest" },
] as const;

export type CommunityFeedStatus = (typeof FEED_STATUS_OPTIONS)[number]["value"];
export type CommunityFeedSort = (typeof FEED_SORT_OPTIONS)[number]["value"];

export type CommunityFeedFilters = {
  category: CommunityCategory | "";
  status: CommunityFeedStatus;
  q: string;
  sort: CommunityFeedSort;
};

export const DEFAULT_FEED_FILTERS: CommunityFeedFilters = { category: "", status: "", q: "", sort: "new" };

export function hasActiveFilters(filters: CommunityFeedFilters) {
  return Boolean(filters.category || filters.status || filters.q.trim());
}

export function categoryLabel(category: string) {
  return COMMUNITY_CATEGORIES.find((item) => item.value === category)?.label || "General";
}

export function formatCommunityDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export type CommunityVehicleSnapshot = {
  year: number | null;
  make: string | null;
  model: string | null;
  mileage: number | null;
};

export type CommunityPost = {
  id: string;
  author_name: string;
  title: string;
  body: string;
  category: CommunityCategory;
  vehicle: CommunityVehicleSnapshot | null;
  vote_count: number;
  comment_count: number;
  solved: boolean;
  accepted_comment_id: string | null;
  created_at: string;
  updated_at: string;
  is_mine: boolean;
  can_mark_solution: boolean;
  viewer_has_voted: boolean;
};

export type CommunityComment = {
  id: string;
  author_name: string;
  body: string;
  vote_count: number;
  created_at: string;
  is_mine: boolean;
  is_solution: boolean;
  viewer_has_voted: boolean;
};

type PagedResponse<T> = {
  count: number;
  offset: number;
  limit: number;
  results: T[];
};

export type CommunityFeedResponse = PagedResponse<CommunityPost>;
export type CommunityCommentsResponse = PagedResponse<CommunityComment> & {
  solution: CommunityComment | null;
};

export type CommunityVoteResult = {
  vote_count: number;
  viewer_has_voted: boolean;
};

export type CommunityVoteTarget = "post" | "comment";

export type CreateCommunityPostPayload = {
  title: string;
  body: string;
  category: CommunityCategory;
  vehicle_id?: string;
};

export class CommunityApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

type ValidationIssue = { msg?: unknown };

function describeDetail(detail: unknown): string | null {
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    const messages = detail
      .map((issue: ValidationIssue) => (typeof issue?.msg === "string" ? issue.msg.replace(/^Value error, /, "") : ""))
      .filter(Boolean);
    if (messages.length) return messages.join(" ");
  }
  return null;
}

async function communityRequest<T>(path: string, init: RequestInit, fallback: string): Promise<T> {
  let response: Response;
  try {
    response = await authenticatedFetch(`${apiUrl}/api/community${path}`, init);
  } catch (error) {
    if (error instanceof Error && error.message === "Please sign in again.") {
      throw new CommunityApiError(error.message, 401);
    }
    throw new CommunityApiError("MotorMate is unavailable right now. Please try again shortly.", 0);
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = describeDetail((data as { detail?: unknown }).detail);
    if (response.status === 401) {
      throw new CommunityApiError("Your session has expired. Please sign in again.", 401);
    }
    if (response.status >= 500) {
      throw new CommunityApiError(detail || "MotorMate is unavailable right now. Please try again shortly.", response.status);
    }
    throw new CommunityApiError(detail || fallback, response.status);
  }
  return data as T;
}

export function fetchCommunityPosts(
  offset = 0,
  filters: CommunityFeedFilters = DEFAULT_FEED_FILTERS,
  limit = COMMUNITY_PAGE_SIZE,
) {
  const params = new URLSearchParams({ offset: String(offset), limit: String(limit), sort: filters.sort });
  if (filters.category) params.set("category", filters.category);
  if (filters.status) params.set("status", filters.status);
  const search = filters.q.trim();
  if (search) params.set("q", search.slice(0, SEARCH_MAX));
  return communityRequest<CommunityFeedResponse>(`/posts?${params.toString()}`, {}, "Unable to load community posts.");
}

export async function createCommunityPost(payload: CreateCommunityPostPayload) {
  const data = await communityRequest<{ post: CommunityPost }>(
    "/posts",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    "Unable to create your post.",
  );
  return data.post;
}

export async function fetchCommunityPost(postId: string) {
  const data = await communityRequest<{ post: CommunityPost }>(
    `/posts/${encodeURIComponent(postId)}`,
    {},
    "Unable to load this post.",
  );
  return data.post;
}

export function fetchPostComments(postId: string, offset = 0, limit = COMMENTS_PAGE_SIZE) {
  const params = new URLSearchParams({ offset: String(offset), limit: String(limit) });
  return communityRequest<CommunityCommentsResponse>(
    `/posts/${encodeURIComponent(postId)}/comments?${params.toString()}`,
    {},
    "Unable to load comments.",
  );
}

export async function createComment(postId: string, body: string) {
  const data = await communityRequest<{ comment: CommunityComment }>(
    `/posts/${encodeURIComponent(postId)}/comments`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body }),
    },
    "Unable to add your comment.",
  );
  return data.comment;
}

export async function deleteComment(commentId: string) {
  await communityRequest<{ message: string }>(
    `/comments/${encodeURIComponent(commentId)}`,
    { method: "DELETE" },
    "Unable to delete this comment.",
  );
}

export function setCommunityVote(target: CommunityVoteTarget, id: string, voted: boolean) {
  const collection = target === "post" ? "posts" : "comments";
  return communityRequest<CommunityVoteResult>(
    `/${collection}/${encodeURIComponent(id)}/vote`,
    { method: voted ? "PUT" : "DELETE" },
    "Unable to update your vote.",
  );
}

export async function setPostSolution(postId: string, commentId: string | null) {
  const data = await communityRequest<{ post: CommunityPost }>(
    `/posts/${encodeURIComponent(postId)}/solution`,
    commentId
      ? {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comment_id: commentId }),
      }
      : { method: "DELETE" },
    "Unable to update the solution.",
  );
  return data.post;
}

export const setPostVote = (postId: string, voted: boolean) => setCommunityVote("post", postId, voted);
export const setCommentVote = (commentId: string, voted: boolean) => setCommunityVote("comment", commentId, voted);
