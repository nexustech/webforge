import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { fakeRuntime } from "./copilot/fake-runtime.test-helper.js";
import { madeUpTokens } from "./copilot/token-source.test-helper.js";
import { type CopilotHolder, createCopilotHolder } from "./copilot-holder.js";
import { replyRequest, toolLayer } from "./tool-layer.test-helper.js";

// What the service's own tests can't show (6.37c): its token source refuses once it's signed out,
// so here the token comes all the same, as it may when Webforge quits.

const tempDir = tempDirFactory("webforge-copilot-holder-");
const open: CopilotHolder[] = [];
afterEach(async () => {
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
      ...madeUpTokens,
      userData,
      path: runtime.path,
      token: () => {
        asked.resolve();
        return token;
      },
    });
    open.push(holder);
    const answer = ask(holder);
    await asked.promise;
    await holder.stop();
    resolve(await madeUpTokens.token());
    expect((await answer).status).not.toMatch(/^(ok|done)$/);
    expect(runtime.starts()).toEqual([]);
  });
});
