import { request } from "node:http";
import { PREVIEW_STYLESHEET } from "@webforge/pipeline/light";
import { expect } from "vitest";
import type { PreviewBuild, PreviewServer } from "./preview-server.js";

export const text = new TextEncoder();
export const page = (body: string) =>
  text.encode(`<!doctype html><html><body>${body}</body></html>`);

/** A first build of a home page, an About page in a folder, a stylesheet and an image. */
export const FIRST: PreviewBuild = {
  type: "previewed",
  full: true,
  changed: [
    { path: "index.html", data: page("Home") },
    { path: "services/about.html", data: page("About") },
    { path: PREVIEW_STYLESHEET, data: text.encode("body{color:red}") },
    { path: "assets/img/cake-640.webp", data: new Uint8Array([1, 2, 3]) },
  ],
  removed: [],
};

/** A request to the server; resolves its status, headers and body. */
export function get(
  port: number,
  path: string,
  method = "GET",
  headers: Record<string, string> = {},
) {
  return new Promise<{ status: number; type: string; etag: string; cache: string; body: string }>(
    (resolve, reject) => {
      const sent = request({ host: "127.0.0.1", port, path, method, headers }, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            type: String(response.headers["content-type"] ?? ""),
            etag: String(response.headers.etag ?? ""),
            cache: String(response.headers["cache-control"] ?? ""),
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      });
      sent.on("error", reject);
      sent.end();
    },
  );
}

/** The server's event stream, collecting each event as it comes; `query` is what a page sends. */
export function events(port: number, base: string, query = "") {
  const received: { event: string; data: unknown }[] = [];
  let buffer = "";
  const opened = new Promise<() => void>((resolve, reject) => {
    const sent = request(
      { host: "127.0.0.1", port, path: `${base}__webforge/events${query}` },
      (response) => {
        response.on("data", (chunk: Buffer) => {
          buffer += chunk.toString("utf8");
          let end = buffer.indexOf("\n\n");
          while (end !== -1) {
            const block = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const event = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (event !== undefined && data !== undefined) {
              received.push({ event, data: JSON.parse(data) });
            }
            end = buffer.indexOf("\n\n");
          }
        });
        resolve(() => sent.destroy());
      },
    );
    sent.on("error", reject);
    sent.end();
  });
  return { received, opened };
}

/** The version a served page's live reload script says it was served at (#2521). */
export function versionIn(html: string): number {
  const stamp = /data-version="(\d+)"/.exec(html)?.[1];
  if (stamp === undefined) throw new Error("The page has no live reload version");
  return Number(stamp);
}

/** A build that changes `path` alone (`data`), or removes it (no `data`). */
export const changing = (path: string, data?: Uint8Array): PreviewBuild => ({
  type: "previewed",
  full: false,
  changed: data === undefined ? [] : [{ path, data }],
  removed: data === undefined ? [path] : [],
});

export const RELOAD = { event: "reload", data: { pages: [], all: true } };
export const CSS = { event: "css", data: { href: PREVIEW_STYLESHEET } };

/** The version `path` is served at now (#2521). */
export async function servedAt(preview: PreviewServer, port: number, path = "index.html") {
  return versionIn((await get(port, `${preview.base}${path}`)).body);
}

/**
 * All that a stream opened with `query` is sent as it connects: what it gets before a `show` sent
 * after it opened, which marks the end of it.
 */
export async function toldOnConnect(preview: PreviewServer, port: number, query: string) {
  const stream = events(port, preview.base, query);
  const stop = await stream.opened;
  preview.show("marker.html");
  await expect
    .poll(() => stream.received.at(-1), { interval: 5 })
    .toEqual({ event: "show", data: { page: "marker.html" } });
  stop();
  return stream.received.slice(0, -1);
}
