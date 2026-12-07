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
export const COMMUNITY_PAGE_SIZE = 20;

export function categoryLabel(category: string) {
  return COMMUNITY_CATEGORIES.find((item) => item.value === category)?.label || "General";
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
};

export type CommunityFeedResponse = {
  count: number;
  offset: number;
  limit: number;
  results: CommunityPost[];
};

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

export function fetchCommunityPosts(offset = 0, limit = COMMUNITY_PAGE_SIZE) {
  const params = new URLSearchParams({ offset: String(offset), limit: String(limit) });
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
