// One-time Google login: opens the browser, catches the redirect on localhost, saves the refresh token.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname } from "node:path";
import { clientCreds, TOKEN_PATH, TOKEN_URL } from "./youtube.js";

const { id, secret } = clientCreds();
const state = randomBytes(16).toString("hex");
let redirectUri = "";

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", redirectUri);
  if (url.pathname !== "/") return void res.writeHead(404).end();
  const finish = (msg: string, failed = false) => {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }).end(msg);
    console[failed ? "error" : "log"](msg);
    server.close();
    process.exitCode = failed ? 1 : 0;
  };
  if (url.searchParams.get("state") !== state) return finish("Login failed: state mismatch. Run npm run auth again.", true);
  const code = url.searchParams.get("code");
  if (!code) return finish(`Login failed: ${url.searchParams.get("error") ?? "no code"}.`, true);

  const tokenRes = await fetch(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
  });
  const token = await tokenRes.json();
  if (!tokenRes.ok || !token.refresh_token) return finish(`Login failed: ${token.error_description ?? token.error ?? "no refresh token"}.`, true);

  await mkdir(dirname(TOKEN_PATH), { recursive: true });
  await writeFile(TOKEN_PATH, JSON.stringify({ refresh_token: token.refresh_token }), { mode: 0o600 });
  finish(`Logged in. Token saved to ${TOKEN_PATH}. You can close this tab.`);
});

server.listen(0, "127.0.0.1", () => {
  redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.search = new URLSearchParams({
    client_id: id,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/youtube",
    access_type: "offline",
    prompt: "consent",
    state,
  }).toString();
  console.log(`Opening your browser. If it does not open, visit:\n${authUrl}`);
  // rundll32 avoids cmd.exe mangling the & characters in the URL.
  const [cmd, ...args] =
    process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler"] : [process.platform === "darwin" ? "open" : "xdg-open"];
  spawn(cmd, [...args, authUrl.toString()], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
});
