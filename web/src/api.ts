export type Strategy = "extractive" | "grounded" | "validated";
export type User = {
  public?: boolean;
  persistent?: boolean;
  last_ticket?: number;
  id: string;
  name: string;
  role: string;
  workspace: string;
  retrieval: string;
  generation: string;
  generator_model: string | null;
  model: string;
  dimensions: number | null;
};
export type Summary = {
  id: number;
  subject: string;
  customer: string;
  email: string;
  received: string;
  status: string | null;
  preview: string;
};
export type Source = {
  id: number;
  cited: number;
  title: string;
  url: string;
  section: string;
  page: number | null;
  article: string;
  version: number;
  active: number;
  body: string;
  score: number;
  rank: number;
};
export type Draft = {
  id: number;
  revision: number;
  answer: string;
  status: string;
  reason: string;
  generation: string;
  retrieval: string;
  stale: boolean;
  sources: Source[];
};
export type Ticket = Summary & {
  messages: { id: number; body: string; sent: string }[];
  draft: Draft | null;
  history: {
    id: number;
    status: string;
    created: string;
    author: string;
    reviewer: string | null;
    note: string;
    reviewed: string | null;
  }[];
};

let identity = "";
let guest = false;
export async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const form = data instanceof FormData;
  const headers: Record<string, string> = { "X-ResolveAI": "local" };
  if (identity) headers["X-Demo-User"] = identity;
  if (!form && data) headers["Content-Type"] = "application/json";
  const response = await fetch("/api/" + path, {
    method,
    headers,
    body: form ? data : JSON.stringify(data),
  });
  const result = await response.json();
  if (response.status === 401 && path === "session" && method === "GET") {
    if (result.detail === "Select a local demo user.")
      return login("cedar-reviewer") as Promise<T>;
    if (guest)
      throw Error(
        "Guest session unavailable. Allow secure cookies and reload.",
      );
    guest = true;
    identity = "";
    await api("guest", "POST", {});
    return api<T>("session");
  }
  if (!response.ok)
    throw Error(
      typeof result.detail === "string"
        ? result.detail
        : "Check the submitted values and try again.",
    );
  if (path === "session") {
    identity = result.id;
    guest = !!result.public;
  }
  return result;
}
export const login = (user: string): Promise<User> =>
  api<User>(
    "session",
    "POST",
    guest ? { workspace: user.split("-")[0] } : { user },
  );
