import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeRuntime } from "./copilot/fake-runtime.test-helper.js";
import { madeUpTokens } from "./copilot/token-source.test-helper.js";
import { type CopilotHolder, createCopilotHolder } from "./copilot-holder.js";
import { replyRequest, toolLayer } from "./tool-layer.test-helper.js";

// What the service's own tests can't show (6.37c): its token source refuses once it's signed out,
// so here the token comes all the same, as it may when Webforge quits.

/** What became of the runs' folders, in order, and how long a removal of those left takes. */
const folders = vi.hoisted(() => ({ order: [] as string[], removalMs: 0 }));
vi.mock("./copilot/run-folder.js", async (original) => {
  const real = await original<typeof import("./copilot/run-folder.js")>();
  return {
    ...real,
    makeRunFolder: (userData: string) => {
      folders.order.push("made");
      return real.makeRunFolder(userData);
    },
    sweepRunFolders: async (userData: string) => {
      await new Promise((resolve) => setTimeout(resolve, folders.removalMs));
      await real.sweepRunFolders(userData);
      folders.order.push("left ones removed");
    },
  };
});

const tempDir = tempDirFactory("webforge-copilot-holder-");
const open: CopilotHolder[] = [];
afterEach(async () => {
  folders.removalMs = 0;
  await Promise.all(open.splice(0).map((holder) => holder.stop()));
});

describe("Copilot's holder (6.37c)", () => {
  it.each<[string, (holder: CopilotHolder) => Promise<{ readonly status: string }>]>([
    ["a list", (holder) => holder.models()],
    ["a reply", (holder) => holder.engine("a").runReply(replyRequest(toolLayer({}).client))],
    [
      "a draft",
      (holder) =>
        holder
          .engine("a")
          .runDraft(
            { kind: "rewrite", how: "shorter", text: "We bake every day." },
            { signal: new AbortController().signal, countCutCost: async () => undefined },
          ),
    ],
  ])("starts nothing for %s whose token comes after a stop", async (_what, ask) => {
    const dir = tempDir();
    const userData = join(dir, "user-data");
    mkdirSync(userData);
    const runtime = fakeRuntime(join(dir, "program"));
    const asked = Promise.withResolvers<void>();
    const { promise: token, resolve } =
      Promise.withResolvers<Awaited<ReturnType<typeof madeUpTokens.token>>>();
    const holder = createCopilotHolder({
      userData,
      path: runtime.path,
      tokens: () => ({
        ...madeUpTokens,
        token: () => {
          asked.resolve();
          return token;
        },
      }),
    });
    open.push(holder);
    const answer = ask(holder);
    await asked.promise;
    await holder.stop();
    resolve(await madeUpTokens.token());
    expect((await answer).status).not.toMatch(/^(ok|done)$/);
    expect(runtime.starts()).toEqual([]);
  });

  it.each<[string, (holder: CopilotHolder, signal: AbortSignal) => Promise<unknown>]>([
    [
      "a reply",
      (holder, signal) =>
        holder.engine("a").runReply(replyRequest(toolLayer({}).client, { signal })),
    ],
    [
      "a draft",
      (holder, signal) =>
        holder
          .engine("a")
          .runDraft(
            { kind: "rewrite", how: "shorter", text: "We bake every day." },
            { signal, countCutCost: async () => undefined },
          ),
    ],
  ])("starts nothing for %s cancelled while its token was fetched", async (_what, ask) => {
    const dir = tempDir();
    const runtime = fakeRuntime(join(dir, "program"));
    const { promise: fetched, resolve } = Promise.withResolvers<void>();
    const asked = vi.fn();
    const holder = createCopilotHolder({
      userData: join(dir, "user-data"),
      path: runtime.path,
      tokens: () => ({
        ...madeUpTokens,
        token: async () => {
          asked();
          await fetched;
          return madeUpTokens.token();
        },
      }),
    });
    open.push(holder);
    folders.order.length = 0;
    const stop = new AbortController();
    const answer = ask(holder, stop.signal);
    await vi.waitFor(() => expect(asked).toHaveBeenCalled());
    stop.abort();
    await answer;
    resolve();
    // A start makes its folder first, within a turn of the token: a second list shows it's past.
    await holder.models();
    expect(folders.order.filter((each) => each === "made")).toHaveLength(1);
    expect(runtime.starts()).toHaveLength(1);
    expect(asked).toHaveBeenCalledTimes(3);
  });

  it("starts nothing for a list asked for as Webforge quits", async () => {
    const dir = tempDir();
    const runtime = fakeRuntime(join(dir, "program"));
    const holder = createCopilotHolder({
      userData: join(dir, "user-data"),
      path: runtime.path,
      tokens: () => madeUpTokens,
    });
    await holder.stop();
    expect((await holder.models()).status).not.toBe("ok");
    expect(runtime.starts()).toEqual([]);
  });

  it("answers as signed out while there's no service to have a token from", async () => {
    const dir = tempDir();
    const runtime = fakeRuntime(join(dir, "program"));
    const holder = createCopilotHolder({
      userData: join(dir, "user-data"),
      path: runtime.path,
      tokens: () => undefined,
    });
    open.push(holder);
    expect(await holder.models()).toEqual({ status: "not-signed-in" });
    expect(runtime.starts()).toEqual([]);
  });

  it("starts the next run only once a sign-out has removed every folder, and keeps its own", async () => {
    const dir = tempDir();
    const userData = join(dir, "user-data");
    const left = join(userData, "copilot-runs", "left");
    const runtime = fakeRuntime(join(dir, "program"));
    const holder = createCopilotHolder({
      userData,
      path: runtime.path,
      tokens: () => madeUpTokens,
    });
    open.push(holder);
    await holder.models();
    mkdirSync(left);
    folders.order.length = 0;
    folders.removalMs = 300;
    // Signed in again before the removal is over.
    const cleared = holder.clear();
    const list = await holder.models();
    expect(list.status).toBe("ok");
    await cleared;
    expect(folders.order).toEqual(["left ones removed", "made"]);
    expect(existsSync(left)).toBe(false);
    expect(readdirSync(join(userData, "copilot-runs"))).toHaveLength(1);
    expect(runtime.starts()).toHaveLength(2);
    expect(runtime.running()).toHaveLength(1);
  });
});
