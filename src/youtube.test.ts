import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeHtml, playlistId, videoId } from "./youtube.js";

test("videoId accepts ids and every link shape", () => {
  for (const input of [
    "dQw4w9WgXcQ",
    " dQw4w9WgXcQ ",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42",
    "https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123",
    "https://youtu.be/dQw4w9WgXcQ?si=abc",
  ]) {
    assert.equal(videoId(input), "dQw4w9WgXcQ");
  }
  assert.throws(() => videoId("never gonna give you up"));
  assert.throws(() => videoId("https://www.youtube.com/watch?v=short"));
});

test("playlistId accepts ids and links", () => {
  assert.equal(playlistId("PLabc_123-x"), "PLabc_123-x");
  assert.equal(playlistId("https://music.youtube.com/playlist?list=PLabc_123-x"), "PLabc_123-x");
  assert.equal(playlistId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabc"), "PLabc");
  assert.throws(() => playlistId("not a playlist!"));
});

test("decodeHtml unescapes search titles", () => {
  assert.equal(decodeHtml("Guns N&#39; Roses &amp; &quot;Friends&quot; &lt;3&gt;"), `Guns N' Roses & "Friends" <3>`);
});
