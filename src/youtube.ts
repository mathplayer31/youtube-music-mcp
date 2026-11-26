import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Credentials live in a gitignored .env at the repo root; real env vars take precedence.
try {
  process.loadEnvFile(fileURLToPath(new URL("../.env", import.meta.url)));
} catch {}

export const TOKEN_PATH =
  process.env.YTM_TOKEN_PATH ?? join(homedir(), ".youtube-music-mcp", "token.json");
const API = "https://www.googleapis.com/youtube/v3";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";

export function clientCreds() {
  const id = process.env.YTM_CLIENT_ID;
  const secret = process.env.YTM_CLIENT_SECRET;
  if (!id || !secret) {
    throw new Error("YTM_CLIENT_ID and YTM_CLIENT_SECRET are missing. Put them in the .env file (see README).");
  }
  return { id, secret };
}

let access: { token: string; expires: number } | undefined;

async function accessToken(): Promise<string> {
  if (access && Date.now() < access.expires - 60_000) return access.token;
  let refresh: string | undefined;
  try {
    refresh = JSON.parse(await readFile(TOKEN_PATH, "utf8")).refresh_token;
  } catch {}
  if (!refresh) throw new Error('Not logged in. Run "npm run auth" in the youtube-music-mcp folder.');
  const { id, secret } = clientCreds();
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({ client_id: id, client_secret: secret, refresh_token: refresh, grant_type: "refresh_token" }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Google login expired or revoked (${body.error}). Run "npm run auth" again.`);
  access = { token: body.access_token, expires: Date.now() + body.expires_in * 1000 };
  return access.token;
}

type Params = Record<string, string | number | boolean | undefined>;

export async function api(method: string, path: string, params: Params, body?: unknown): Promise<any> {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${await accessToken()}`,
      ...(body !== undefined && { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined;
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`YouTube API ${res.status}: ${json.error?.message ?? res.statusText}`);
  return json;
}

/** Fetches every page of a list endpoint. */
export async function listAll(path: string, params: Params): Promise<any[]> {
  const items: any[] = [];
  let pageToken: string | undefined;
  do {
    const page = await api("GET", path, { ...params, maxResults: 50, pageToken });
    items.push(...page.items);
    pageToken = page.nextPageToken;
  } while (pageToken);
  return items;
}

const VIDEO_ID = /^[\w-]{11}$/;

/** Accepts a video id or any youtube.com / music.youtube.com / youtu.be link. */
export function videoId(input: string): string {
  const s = input.trim();
  if (VIDEO_ID.test(s)) return s;
  try {
    const u = new URL(s);
    const v = u.hostname === "youtu.be" ? u.pathname.slice(1) : u.searchParams.get("v");
    if (v && VIDEO_ID.test(v)) return v;
  } catch {}
  throw new Error(`Not a YouTube video id or link: ${input}`);
}

/** Accepts a playlist id or a link containing ?list=. */
export function playlistId(input: string): string {
  const s = input.trim();
  try {
    const list = new URL(s).searchParams.get("list");
    if (list) return list;
  } catch {}
  if (/^[\w-]+$/.test(s)) return s;
  throw new Error(`Not a YouTube playlist id or link: ${input}`);
}

/** The search endpoint HTML-escapes titles. */
export function decodeHtml(s: string): string {
  return s.replace(/&(amp|quot|#39|lt|gt);/g, (_, e) => ({ amp: "&", quot: '"', "#39": "'", lt: "<", gt: ">" })[e as string]!);
}
