#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { api, decodeHtml, listAll, playlistId, videoId } from "./youtube.js";

const server = new McpServer({ name: "youtube-music", version: "0.1.0" });

const result = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] });
const playlistUrl = (id: string) => `https://music.youtube.com/playlist?list=${id}`;
const privacy = z.enum(["private", "unlisted", "public"]);
const playlistArg = z.string().describe("Playlist id or link");
const tracksArg = z.array(z.string()).min(1).max(50).describe("Video ids or YouTube / YouTube Music links");

server.registerTool(
  "search",
  {
    description: "Search songs on YouTube (Music category). Costs 100 of the 10,000 daily quota units, so search only what you need.",
    inputSchema: { query: z.string(), limit: z.number().int().min(1).max(25).default(10) },
    annotations: { readOnlyHint: true },
  },
  async ({ query, limit }) => {
    const r = await api("GET", "/search", { part: "snippet", type: "video", videoCategoryId: "10", q: query, maxResults: limit });
    return result(
      r.items.map((i: any) => ({ videoId: i.id.videoId, title: decodeHtml(i.snippet.title), channel: decodeHtml(i.snippet.channelTitle) })),
    );
  },
);

server.registerTool(
  "list_playlists",
  { description: "List the user's own playlists.", annotations: { readOnlyHint: true } },
  async () => {
    const items = await listAll("/playlists", { part: "snippet,contentDetails,status", mine: true });
    return result(
      items.map((p) => ({
        playlistId: p.id,
        title: p.snippet.title,
        tracks: p.contentDetails.itemCount,
        privacy: p.status.privacyStatus,
      })),
    );
  },
);

server.registerTool(
  "get_playlist",
  {
    description: "List the tracks of a playlist, in order. YouTube takes up to ~15 s to show recent changes, so a read right after an edit can be stale.",
    inputSchema: { playlist: playlistArg }, annotations: { readOnlyHint: true } },
  async ({ playlist }) => {
    const items = await listAll("/playlistItems", { part: "snippet,contentDetails", playlistId: playlistId(playlist) });
    return result(
      items.map((i) => ({
        position: i.snippet.position,
        videoId: i.contentDetails.videoId,
        title: i.snippet.title,
        channel: i.snippet.videoOwnerChannelTitle,
      })),
    );
  },
);

server.registerTool(
  "create_playlist",
  {
    description: "Create a playlist. Private unless told otherwise.",
    inputSchema: { title: z.string().min(1), description: z.string().default(""), privacy: privacy.default("private") },
  },
  async ({ title, description, privacy }) => {
    const p = await api("POST", "/playlists", { part: "snippet,status" }, { snippet: { title, description }, status: { privacyStatus: privacy } });
    return result({ playlistId: p.id, url: playlistUrl(p.id) });
  },
);

server.registerTool(
  "update_playlist",
  {
    description: "Rename a playlist or change its description or privacy. Omitted fields stay unchanged.",
    inputSchema: { playlist: playlistArg, title: z.string().min(1).optional(), description: z.string().optional(), privacy: privacy.optional() },
  },
  async ({ playlist, title, description, privacy }) => {
    const id = playlistId(playlist);
    const [current] = (await api("GET", "/playlists", { part: "snippet,status", id })).items;
    if (!current) throw new Error(`Playlist not found: ${playlist}`);
    // PUT replaces the whole snippet, so start from the current values.
    await api("PUT", "/playlists", { part: "snippet,status" }, {
      id,
      snippet: { title: title ?? current.snippet.title, description: description ?? current.snippet.description },
      status: { privacyStatus: privacy ?? current.status.privacyStatus },
    });
    return result({ updated: id, url: playlistUrl(id) });
  },
);

server.registerTool(
  "delete_playlist",
  {
    description: "Permanently delete a playlist. Cannot be undone: confirm with the user first.",
    inputSchema: { playlist: playlistArg },
    annotations: { destructiveHint: true },
  },
  async ({ playlist }) => {
    await api("DELETE", "/playlists", { id: playlistId(playlist) });
    return result({ deleted: playlistId(playlist) });
  },
);

server.registerTool(
  "add_tracks",
  {
    description: "Append tracks to the end of a playlist. Each track costs 50 quota units.",
    inputSchema: { playlist: playlistArg, tracks: tracksArg },
  },
  async ({ playlist, tracks }) => {
    const id = playlistId(playlist);
    const ids = tracks.map(videoId);
    // Sequential on purpose: the API rejects concurrent inserts into the same playlist.
    for (const [n, v] of ids.entries()) {
      try {
        await api("POST", "/playlistItems", { part: "snippet" }, { snippet: { playlistId: id, resourceId: { kind: "youtube#video", videoId: v } } });
      } catch (e) {
        throw new Error(`Added ${n} of ${ids.length} tracks, then failed on ${v}: ${(e as Error).message}`);
      }
    }
    return result({ added: ids.length, url: playlistUrl(id) });
  },
);

server.registerTool(
  "remove_tracks",
  {
    description:
      "Remove tracks from a playlist (every occurrence of each given track). Tracks added in the last ~15 s may not be found yet: YouTube's reads lag behind writes.",
    inputSchema: { playlist: playlistArg, tracks: tracksArg },
    annotations: { destructiveHint: true },
  },
  async ({ playlist, tracks }) => {
    const id = playlistId(playlist);
    const wanted = new Set(tracks.map(videoId));
    const matches = (await listAll("/playlistItems", { part: "contentDetails", playlistId: id })).filter((i) =>
      wanted.has(i.contentDetails.videoId),
    );
    for (const [n, item] of matches.entries()) {
      try {
        await api("DELETE", "/playlistItems", { id: item.id });
      } catch (e) {
        throw new Error(`Removed ${n} of ${matches.length} items, then failed: ${(e as Error).message}`);
      }
    }
    const found = new Set(matches.map((i) => i.contentDetails.videoId));
    return result({ removed: matches.length, notInPlaylist: [...wanted].filter((v) => !found.has(v)) });
  },
);

await server.connect(new StdioServerTransport());
