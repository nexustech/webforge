import { connect, createServer, type Socket } from "node:net";
import { z } from "zod";

// Listening on a port of 127.0.0.1 to say something to whoever connects, and asking one what it
// says: what the heavy-run lock (`heavy-run-lock.ts`, #2131) and its queue (`heavy-run-places.ts`,
// #2906) are both made of. The system closes a port however the process listening on it ends, so
// neither can outlive its run. What an answer means is each one's own.

/** A port number, given as text or a number. */
export const portSchema = z.coerce.number().int().min(1).max(65_535);

/**
 * What an asker sends once connected. A heavy run ignores it; a program that waits for its client
 * to speak first (a web server, say) then answers it, and is known for something else.
 */
const QUESTION = "webforge-heavy-run?\n";

/** The most a heavy run's answer can be; anything longer isn't one. */
const MOST_ANSWER = 1024;

/** How long {@link askPort} waits: to connect (10 seconds), then for the answer (2 seconds). */
export type AskTimes = {
  readonly connectMs?: number | undefined;
  readonly answerMs?: number | undefined;
};

/**
 * What asking a port found: nobody listens; the bytes it answered with; or no answer in time (or
 * the connection failed), which a heavy run on a busy machine can give.
 */
export type Asked =
  | { readonly kind: "free" }
  | { readonly kind: "answered"; readonly text: string }
  | { readonly kind: "unknown"; readonly why: string };

/** Asks a port what it says: two lines, or whatever it sent by the time it closed or was late. */
export function askPort(port: number, times: AskTimes = {}): Promise<Asked> {
  const { connectMs = 10_000, answerMs = 2_000 } = times;
  return new Promise((done) => {
    const socket = connect({ host: "127.0.0.1", port });
    let text = "";
    let finished = false;
    const finish = (asked: Asked) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      // Reset, so neither side's port is left waiting out a close: waiting runs ask for hours.
      if (socket.connecting || socket.destroyed) socket.destroy();
      else socket.resetAndDestroy();
      done(asked);
    };
    // Bytes are an answer, a heavy run's or not; none is no answer yet, never something else's.
    const settle = (why: string) =>
      finish(text === "" ? { kind: "unknown", why } : { kind: "answered", text });
    let timer = setTimeout(() => settle("it didn't accept a connection in time"), connectMs);
    socket.setEncoding("utf8");
    socket.on("connect", () => {
      clearTimeout(timer);
      timer = setTimeout(() => settle("it didn't answer in time"), answerMs);
      socket.write(QUESTION);
    });
    socket.on("data", (chunk: string) => {
      text += chunk;
      if (text.split("\n").length >= 3 || text.length > MOST_ANSWER) {
        finish({ kind: "answered", text });
      }
    });
    socket.on("close", () => settle("it closed the connection without answering"));
    socket.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ECONNREFUSED" && text === "") finish({ kind: "free" });
      else settle(`the connection failed: ${error.code ?? error.message}`);
    });
  });
}

/** A port listened on, until it's released (or its process ends). */
export type ListeningPort = { readonly release: () => Promise<void> };

/**
 * Listens on the port, sending each caller what `answer` gives then, or gives the error code that
 * stopped it.
 */
export function listenOn(port: number, answer: () => string): Promise<ListeningPort | string> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    // The asker's question is read and ignored.
    socket.resume();
    // An asker that never closes is cut off, without leaving the port anything to wait out.
    socket.setTimeout(5_000, () => socket.resetAndDestroy());
    socket.write(answer());
  });
  return new Promise((done) => {
    server.once("error", (error: NodeJS.ErrnoException) => done(error.code ?? error.message));
    server.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
      server.removeAllListeners("error");
      server.on("error", () => {});
      let released: Promise<void> | undefined;
      done({
        release: () => {
          released ??= new Promise((closed) => {
            for (const socket of sockets) socket.resetAndDestroy();
            server.close(() => closed());
          });
          return released;
        },
      });
    });
  });
}
