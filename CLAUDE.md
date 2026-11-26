# youtube-music-mcp

MCP server (TypeScript, stdio) for YouTube Music playlists via the official YouTube Data API v3.

- Git identity: Mathéo <mathplayer31@gmail.com>
- Platform: GitHub (`gh`), repo `mathplayer31/youtube-music-mcp`, public
- Official API only: no cookies, no unofficial ytmusicapi (user decision, 2026-11-26)
- `src/youtube.ts`: OAuth token refresh + REST helper; `src/index.ts`: tools; `src/auth.ts`: one-time login
- Check: `npm test` (tsc + node:test)
