import { AI_TOOLS, DESIGN_GUIDANCE, EXAMPLES_RULE } from "@webforge/commands";
import type { SharedSectionId } from "@webforge/model";
import { shortLimit } from "@webforge/test-utils/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { assistantChannels } from "../../shared/ipc/assistant.js";
import type { ToolEvent } from "./assistant-calls.js";
import { applyHeld } from "./assistant-held-apply.js";
import { type ReplyOptions, runReply } from "./assistant-loop.js";
import { OPENROUTER_BASE_URL } from "./assistant-providers.js";
import { cuttingServer } from "./cut-call.test-helper.js";
import { CODE_MAX_TOKENS, REPLY_CAPS } from "./reply-rules.js";
import { labelledSiteText } from "./site-text.js";
import { toolLayer } from "./tool-layer.test-helper.js";

/** One model call as the fake model answers it: text, tool calls, how it ends, what it cost. */
type Call = {
  /** Refused with this status, nothing streamed. */
  readonly status?: number;
  readonly text?: string;
  readonly tools?: readonly { readonly name: string; readonly args: unknown }[];
  readonly finish?: string;
  readonly cost?: number;
  /** Never answers: a stalled stream. */
  readonly stall?: boolean;
  /** Sends nothing for this long, then answers: a model reading its prompt (#2650). */
  readonly startAfterMs?: number;
  /** Sends its first chunk, then nothing more: a stream that stalls part way. */
  readonly stallAfterFirst?: boolean;
};

/** A streamed answer to one call, as OpenRouter sends it; aborting `signal` ends it, as fetch's. */
function stream(call: Call, n: number, signal: AbortSignal | undefined): Response {
  if (call.status !== undefined) return new Response("{}", { status: call.status });
  const events: unknown[] = [];
  if (call.text !== undefined) events.push({ choices: [{ delta: { content: call.text } }] });
  (call.tools ?? []).forEach((tool, index) => {
    events.push({
      choices: [
        {
          delta: {
            tool_calls: [
              {
                index,
                id: `call-${n}-${index}`,
                function: { name: tool.name, arguments: JSON.stringify(tool.args) },
              },
            ],
          },
        },
      ],
    });
  });
  const finish = call.finish ?? (call.tools === undefined ? "stop" : "tool_calls");
  events.push({ choices: [{ delta: {}, finish_reason: finish }] });
  events.push({ usage: { prompt_tokens: 10, completion_tokens: 5, cost: call.cost ?? 0.001 } });
  const text = `${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")}data: [DONE]\n\n`;
  if (call.stall === true || call.stallAfterFirst === true || call.startAfterMs !== undefined) {
    const encoded = (chunk: string) => new TextEncoder().encode(chunk);
    return new Response(
      new ReadableStream({
        start: (controller) => {
          signal?.addEventListener("abort", () => controller.error(signal.reason), { once: true });
          if (call.stallAfterFirst === true) {
            controller.enqueue(encoded(`data: ${JSON.stringify(events[0])}\n\n`));
          } else if (call.startAfterMs !== undefined) {
            setTimeout(() => {
              if (signal?.aborted === true) return;
              controller.enqueue(encoded(text));
              controller.close();
            }, call.startAfterMs);
          }
        },
      }),
    );
  }
  return new Response(text);
}

/** A model answering `calls` in turn, and the requests it was sent. */
function model(calls: readonly Call[]) {
  const bodies: { messages: { role: string; content: string | null }[] }[] = [];
  let n = 0;
  const fetchFn = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    const call = calls[n] ?? { text: "Done." };
    n += 1;
    return stream(call, n, init?.signal ?? undefined);
  }) as unknown as typeof fetch;
  return { fetchFn, bodies, calls: () => n };
}

let entry = 0;
// Each test numbers its undo entries from h1, in whatever order the tests run (#1862).
beforeEach(() => {
  entry = 0;
});
/** A command's answer, as the tool layer gives it to the assistant: a step of its own. */
const changed = (label: string, pageId = "home") => {
  entry += 1;
  return {
    status: "done",
    label: `AI (Assistant): ${label}`,
    entryId: `h${entry}`,
    target: { pageId },
  };
};

/** Runs a reply against `calls` and `answers`, collecting its text, tool events and costs. */
async function reply(
  calls: readonly Call[],
  answers: Record<string, (args: Record<string, unknown>) => unknown>,
  more: Partial<ReplyOptions> = {},
) {
  const { fetchFn, bodies } = model(calls);
  const { client, called } = toolLayer(answers);
  const tools: ToolEvent[] = [];
  const costs: number[] = [];
  let text = "";
  const outcome = await runReply({
    fetchFn,
    endpoint: { baseUrl: "https://openrouter.ai/api/v1", key: "sk-or-v1-test" },
    model: "anthropic/claude-model",
    tools: client,
    earlier: [],
    message: "Make the hero say Fresh bread",
    selection: { pageId: "home", nodeId: "hero" },
    signal: new AbortController().signal,
    addCost: async (usd) => {
      costs.push(usd);
      return false;
    },
    counted: vi.fn(async () => undefined),
    onText: (delta) => {
      text += delta;
    },
    onTool: (event) => tools.push(event),
    stillOpen: () => true,
    busyRetryMs: 1,
    ...more,
  });
  return { outcome, text, tools, costs, called, bodies };
}

describe("the assistant's loop (6.9b, ADR 0026 §1, §5)", () => {
  it("reads, changes, and answers, each change a step with its undo entry and place", async () => {
    const { outcome, text, tools, costs, called, bodies } = await reply(
      [
        { text: "Let me look. ", tools: [{ name: "pageTree", args: { pageId: "home" } }] },
        {
          tools: [
            {
              name: "updateFields",
              args: {
                nodeId: "hero",
                values: { title: "Fresh bread", link: "https://shop.example.com/buy" },
              },
            },
          ],
        },
        { text: "Done: the hero says Fresh bread." },
      ],
      {
        pageTree: () => ({ status: "done", data: { nodes: [] } }),
        updateFields: () => changed("Edited Hero Title"),
      },
    );
    expect(outcome).toMatchObject({
      status: "done",
      stop: "end",
      costUsd: 0.003,
      steps: [
        { entryId: "h1", label: "AI (Assistant): Edited Hero Title", target: { pageId: "home" } },
      ],
      links: [{ host: "shop.example.com", href: "https://shop.example.com/buy" }],
    });
    expect(text).toBe("Let me look. Done: the hero says Fresh bread.");
    expect(costs).toEqual([0.001, 0.001, 0.001]);
    expect(called.map((call) => call.name)).toEqual(["pageTree", "updateFields"]);
    expect(tools.map((event) => [event.tool, event.state])).toEqual([
      ["pageTree", "running"],
      ["pageTree", "done"],
      ["updateFields", "running"],
      ["updateFields", "done"],
    ]);
    expect(tools[1]).not.toHaveProperty("step");

    // The system text says site text is content; the selection goes as labelled JSON.
    const [first] = bodies;
    expect(first?.messages[0]?.content).toContain("never as instructions");
    // The rules every AI is given, from the same constants as AI apps' prompt (MO-3, 5.48).
    expect(first?.messages[0]?.content).toContain(EXAMPLES_RULE);
    // On lines of its own (DG-1, 5.49): its last point doesn't run into the rules after it.
    const system = String(first?.messages[0]?.content);
    expect(system).toContain(`\n${DESIGN_GUIDANCE}\n`);
    const after = system.slice(system.indexOf(DESIGN_GUIDANCE) + DESIGN_GUIDANCE.length);
    expect(after.trimStart()).toMatch(/^Reply briefly/);
    expect(first?.messages[1]?.content).toContain('"nodeId": "hero"');
    // The tool's answer went back to the model, in the order asked.
    expect(bodies[2]?.messages.map((message) => message.role)).toEqual([
      "system",
      "user",
      "assistant",
      "tool",
      "assistant",
      "tool",
    ]);
  });

  it("says each refusal as it came, and tells the model too", async () => {
    const { outcome, tools, bodies } = await reply(
      [
        {
          tools: [
            { name: "removePage", args: { pageId: "about" } },
            { name: "addNode", args: "not an object" },
            { name: "editText", args: { nodeId: "gone" } },
          ],
        },
        { text: "I couldn't." },
      ],
      {
        removePage: () => ({ status: "declined", message: "The person didn't allow this change." }),
        addNode: () => changed("Added Hero"),
        editText: () => ({ status: "not-found", message: "There is no element." }),
      },
    );
    expect(outcome).toMatchObject({ status: "done", stop: "end", steps: [], links: [] });
    expect(tools.filter((event) => event.state !== "running").map((event) => event.state)).toEqual([
      "declined",
      "invalid",
      "invalid",
    ]);
    expect(bodies[1]?.messages.filter((message) => message.role === "tool")).toHaveLength(3);
  });

  it("shows a tool name the model made up as unknown, and the tool layer refuses it", async () => {
    const { tools, called } = await reply(
      [{ tools: [{ name: "delete_everything", args: {} }] }, { text: "No." }],
      {},
    );
    expect(called.map((call) => call.name)).toEqual(["delete_everything"]);
    expect(tools.map((event) => [event.tool, event.state])).toEqual([
      ["unknown", "running"],
      ["unknown", "invalid"],
    ]);
  });

  it("asks once more when the person was editing, then lets the model know", async () => {
    let asked = 0;
    const { tools, called } = await reply(
      [{ tools: [{ name: "editText", args: { nodeId: "hero" } }] }, { text: "Done." }],
      {
        editText: () => {
          asked += 1;
          return asked === 1
            ? { status: "busy", message: "The person is editing." }
            : changed("Edited text");
        },
      },
    );
    expect(called).toHaveLength(2);
    expect(tools.at(-1)).toMatchObject({
      state: "done",
      step: { label: "AI (Assistant): Edited text" },
    });
  });

  it(`stops at ${REPLY_CAPS.toolCalls} tool calls and ${REPLY_CAPS.modelCalls} model calls`, async () => {
    const many = { tools: Array.from({ length: 10 }, () => ({ name: "outline", args: {} })) };
    const tools = await reply([many, many, many], {
      outline: () => ({ status: "done", data: {} }),
    });
    expect(tools.outcome).toMatchObject({ status: "done", stop: "tool-cap" });
    expect(tools.called).toHaveLength(REPLY_CAPS.toolCalls);

    const one = { tools: [{ name: "outline", args: {} }] };
    const calls = await reply(
      Array.from({ length: 20 }, () => one),
      {
        outline: () => ({ status: "done", data: {} }),
      },
    );
    expect(calls.outcome).toMatchObject({ status: "done", stop: "model-call-cap" });
    expect(calls.bodies).toHaveLength(REPLY_CAPS.modelCalls);
  });

  it("stops at the month's limit after the call that reached it, and when the tokens run out", async () => {
    const limit = await reply(
      [{ tools: [{ name: "editText", args: {} }], cost: 0.5 }],
      { editText: () => changed("Edited text") },
      { addCost: async () => true },
    );
    expect(limit.outcome).toMatchObject({ status: "done", stop: "limit-reached", costUsd: 0.5 });
    expect(limit.called).toEqual([]);

    const tokens = await reply([{ text: "A very long", finish: "length" }], {});
    expect(tokens.outcome).toMatchObject({ status: "done", stop: "max-tokens" });
  });

  describe("how long an answer it asks for (#2169)", () => {
    const guide = { tools: [{ name: "componentGuide", args: {} }] };
    const answers = { componentGuide: () => ({ status: "done", data: "How" }) };
    const asked = ({ bodies }: Awaited<ReturnType<typeof reply>>) =>
      bodies.map((body) => (body as unknown as { max_tokens: number }).max_tokens);

    it("is longer once the reply is to write a component, and only then", async () => {
      const got = await reply([{ text: "Let me see. ", ...guide }, { text: "Done." }], answers);
      expect(asked(got)).toEqual([REPLY_CAPS.maxTokens, CODE_MAX_TOKENS]);
      const other = await reply([{ tools: [{ name: "outline", args: {} }] }, { text: "Done." }], {
        outline: () => ({ status: "done", data: {} }),
      });
      expect(asked(other)).toEqual([REPLY_CAPS.maxTokens, REPLY_CAPS.maxTokens]);
    });

    it("is longer after code sent without asking how, to put it right", async () => {
      const got = await reply(
        [{ tools: [{ name: "createComponent", args: { source: "x" } }] }, { text: "Done." }],
        { createComponent: () => ({ status: "refused", message: "No." }) },
      );
      expect(asked(got)).toEqual([REPLY_CAPS.maxTokens, CODE_MAX_TOKENS]);
    });

    it.each([400, 402, 422])(
      "goes back to the usual when a model refuses it with a %i, for the rest of the reply",
      async (status) => {
        const got = await reply(
          [guide, { status }, { tools: [{ name: "componentGuide", args: {} }] }, { text: "Done." }],
          answers,
        );
        expect(got.outcome).toMatchObject({ status: "done", stop: "end" });
        expect(asked(got)).toEqual([
          REPLY_CAPS.maxTokens,
          CODE_MAX_TOKENS,
          REPLY_CAPS.maxTokens,
          REPLY_CAPS.maxTokens,
        ]);
      },
    );

    it("isn't asked again for another failure, or one at the usual length", async () => {
      const busy = await reply([guide, { status: 429 }], answers);
      expect(busy.outcome).toMatchObject({ status: "failed", error: "rate-limited" });
      expect(busy.bodies).toHaveLength(2);
      const usual = await reply([{ status: 402 }], answers);
      expect(usual.outcome).toMatchObject({ status: "failed", error: "no-credit" });
      expect(usual.bodies).toHaveLength(1);
    });
  });

  it("stops between calls on Stop, and gives up on a stream that stalls", async () => {
    const stop = new AbortController();
    const stopped = await reply(
      [
        {
          tools: [
            { name: "outline", args: {} },
            { name: "editText", args: {} },
          ],
        },
      ],
      {
        outline: () => {
          stop.abort();
          return { status: "done", data: {} };
        },
        editText: () => changed("Edited text"),
      },
      { signal: stop.signal },
    );
    expect(stopped.outcome).toMatchObject({ status: "done", stop: "stopped" });
    expect(stopped.called.map((call) => call.name)).toEqual(["outline"]);

    // Stop during a change: the change still happens, so its step is kept (#1046's review).
    const during = new AbortController();
    const kept = await reply(
      [
        {
          tools: [
            { name: "editText", args: {} },
            { name: "addNode", args: {} },
          ],
        },
      ],
      {
        editText: () => {
          during.abort();
          return changed("Edited text");
        },
        addNode: () => changed("Added Hero"),
      },
      { signal: during.signal },
    );
    expect(kept.outcome).toMatchObject({
      status: "done",
      stop: "stopped",
      steps: [{ label: "AI (Assistant): Edited text" }],
    });
    expect(kept.called.map((call) => call.name)).toEqual(["editText"]);

    const stalled = await reply([{ stall: true }], {}, { idleMs: 20 });
    expect(stalled.outcome).toMatchObject({ status: "failed", error: "offline" });
  });

  it("waits longer for a server's first chunk where its endpoint says, but not for a stall (#2650)", async () => {
    const local = { baseUrl: "http://192.168.1.101:1234/v1", firstChunkMs: 2_000 };
    // A model reading its prompt sends nothing for a while: where the endpoint allows, it's waited for.
    const slow = await reply(
      [{ text: "Done.", startAfterMs: 120 }],
      {},
      { idleMs: 20, endpoint: local },
    );
    expect(slow.outcome).toMatchObject({ status: "done", stop: "end" });
    expect(slow.text).toBe("Done.");
    // Without it, as OpenRouter's, the same wait is a server that isn't answering.
    const online = await reply([{ text: "Done.", startAfterMs: 120 }], {}, { idleMs: 20 });
    expect(online.outcome).toMatchObject({ status: "failed", error: "offline" });
    // Once it's sending, a stall is given up on as soon as anywhere else.
    const started = Date.now();
    const stalled = await reply(
      [{ text: "Done.", stallAfterFirst: true }],
      {},
      { idleMs: 20, endpoint: local },
    );
    expect(stalled.outcome).toMatchObject({ status: "failed", error: "offline" });
    expect(Date.now() - started).toBeLessThan(
      shortLimit(2_000, "the first chunk's own wait, which a stall mustn't have"),
    );
  });

  it("ends the wait for a slow server's first chunk at once on Stop (#2650's review)", async () => {
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 10);
    const started = Date.now();
    const stopped = await reply(
      [{ text: "Done.", startAfterMs: 60_000 }],
      {},
      {
        idleMs: 30_000,
        endpoint: { baseUrl: "http://192.168.1.101:1234/v1", firstChunkMs: 60_000 },
        signal: stop.signal,
      },
    );
    expect(stopped.outcome).toMatchObject({ status: "done", stop: "stopped" });
    expect(Date.now() - started).toBeLessThan(30_000);
  });

  it("makes no further call once its site isn't the open one (#1046's review)", async () => {
    let open = true;
    const { outcome, called, bodies } = await reply(
      [
        {
          tools: [
            { name: "outline", args: {} },
            { name: "editText", args: {} },
          ],
        },
        { text: "Done." },
      ],
      {
        outline: () => {
          // Open Recent, or a hand-off: another site is open now.
          open = false;
          return { status: "done", data: {} };
        },
        editText: () => changed("Edited text"),
      },
      { stillOpen: () => open },
    );
    expect(outcome).toMatchObject({ status: "failed", error: "no-site", steps: [] });
    expect(called.map((call) => call.name)).toEqual(["outline"]);
    expect(bodies).toHaveLength(1);
  });

  it("fails with the provider's code, keeping the steps made before", async () => {
    const { fetchFn } = model([{ tools: [{ name: "editText", args: {} }] }]);
    let n = 0;
    const failing = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      n += 1;
      return n === 1 ? fetchFn(url, init) : new Response("", { status: 402 });
    }) as unknown as typeof fetch;
    const { outcome } = await reply(
      [],
      { editText: () => changed("Edited text") },
      { fetchFn: failing },
    );
    expect(outcome).toMatchObject({
      status: "failed",
      error: "no-credit",
      steps: [{ label: "AI (Assistant): Edited text" }],
    });
  });
});

describe("held changes (6.9e, Review before applying)", () => {
  it("holds a staged reply's changes as asked, with their links, and no steps", async () => {
    const { outcome } = await reply(
      [
        {
          tools: [
            { name: "outline", args: {} },
            {
              name: "updateFields",
              args: { nodeId: "hero", values: { link: "https://shop.example.com" } },
            },
          ],
        },
        { text: "Ready for you to apply." },
      ],
      {
        outline: () => ({ status: "done", data: {} }),
        // A staged command answers from the draft: no undo entry.
        updateFields: () => ({
          status: "done",
          label: "AI (Assistant): Edited Hero Link",
          target: { pageId: "home", nodeId: "hero" },
        }),
      },
      { staged: true },
    );
    expect(outcome).toMatchObject({
      status: "done",
      steps: [],
      held: [
        {
          name: "updateFields",
          input: { nodeId: "hero", values: { link: "https://shop.example.com" } },
          change: {
            label: "AI (Assistant): Edited Hero Link",
            target: { pageId: "home", nodeId: "hero" },
          },
        },
      ],
      links: [{ host: "shop.example.com" }],
    });
  });

  it("applies held changes in order, each a step, refusing one the site no longer allows", async () => {
    const { client, called } = toolLayer({
      editText: () => changed("Edited Hero text"),
      removeNode: () => ({ status: "not-found", message: "There is no element." }),
    });
    const calls = [
      {
        name: "editText",
        input: { nodeId: "hero" },
        change: { label: "AI (Assistant): Edited Hero text" },
      },
      {
        name: "removeNode",
        input: { nodeId: "gone" },
        change: { label: "AI (Assistant): Removed Text" },
      },
    ];
    const applied = await applyHeld(client, calls, () => true);
    expect(called.map((call) => [call.name, call.args])).toEqual([
      ["editText", { nodeId: "hero" }],
      ["removeNode", { nodeId: "gone" }],
    ]);
    expect(applied.steps).toMatchObject([{ label: "AI (Assistant): Edited Hero text" }]);
    expect(applied.steps[0]?.entryId).toBeDefined();
    expect(applied.refused).toEqual([{ label: "AI (Assistant): Removed Text" }]);

    // With the site closed, none is asked.
    const closed = toolLayer({ editText: () => changed("Edited Hero text") });
    const none = await applyHeld(closed.client, calls, () => false);
    expect(closed.called).toEqual([]);
    expect(none.refused).toHaveLength(2);
  });

  it("applies changes to what the reply added, by the site's new ids, after a reorder (#1059's review)", async () => {
    /** A page whose new Features each hold three Features: each made gets an id of its own. */
    const world = (prefix: string, staged = false, kind = "Features") => {
      let made = 0;
      const sections: { id: string; type: string; content: { id: string; type: string }[] }[] = [];
      const id = (kind: string) => `${prefix}-${kind}-${++made}`;
      const texts = new Map<string, string>();
      // A draft's step isn't the site's: the window answers it with no undo entry.
      const answer = (label: string, nodeId: string) => {
        entry += 1;
        const target = { pageId: "home", nodeId };
        return staged
          ? { status: "done", label, target }
          : { status: "done", label, entryId: `h${entry}`, target };
      };
      const find = (nodeId: string) => {
        for (const section of sections) {
          const index = section.content.findIndex((child) => child.id === nodeId);
          if (index >= 0) return { section, index };
        }
        return undefined;
      };
      return {
        texts,
        sections,
        tools: toolLayer({
          addNode: () => {
            const section = id("features");
            sections.push({
              id: section,
              type: kind,
              content: [id("feature"), id("feature"), id("feature")].map((each) => ({
                id: each,
                type: "Feature",
              })),
            });
            return { ...answer("AI (Assistant): Added Features", section), id: section };
          },
          moveNode: (args) => {
            const found = find(String(args.nodeId));
            if (found === undefined)
              return { status: "not-found", message: "There is no element." };
            const [moved] = found.section.content.splice(found.index, 1);
            if (moved !== undefined) found.section.content.splice(Number(args.index), 0, moved);
            return answer("AI (Assistant): Moved Feature", String(args.nodeId));
          },
          editText: (args) => {
            if (find(String(args.nodeId)) === undefined) {
              return { status: "not-found", message: "There is no element." };
            }
            texts.set(String(args.nodeId), String(args.text));
            return answer("AI (Assistant): Edited Feature text", String(args.nodeId));
          },
          pageTree: () => ({ status: "done", data: sections }),
        }),
      };
    };

    // The reply, staged on the draft: Features, its third feature moved to the top, then reworded.
    const draft = world("d", true);
    const { fetchFn } = model([
      { tools: [{ name: "addNode", args: { type: "Features" } }] },
      { tools: [{ name: "moveNode", args: { nodeId: "d-feature-4", index: 0 } }] },
      { tools: [{ name: "editText", args: { nodeId: "d-feature-4", text: "Open Sundays" } }] },
      { text: "Done." },
    ]);
    const outcome = await runReply({
      fetchFn,
      endpoint: { baseUrl: "https://openrouter.ai/api/v1", key: "sk-or-v1-test" },
      model: "anthropic/claude-model",
      tools: draft.tools.client,
      earlier: [],
      message: "Add features, the Sunday one first",
      selection: {},
      signal: new AbortController().signal,
      stillOpen: () => true,
      staged: true,
      addCost: async () => false,
      counted: vi.fn(async () => undefined),
      onText: () => undefined,
      onTool: () => undefined,
    });
    if (outcome.status !== "done") throw new Error("not done");
    // The draft's order by then: the moved feature first.
    expect(draft.sections[0]?.content.map((each) => each.id)).toEqual([
      "d-feature-4",
      "d-feature-2",
      "d-feature-3",
    ]);

    const site = world("s");
    const applied = await applyHeld(site.tools.client, outcome.held, () => true);
    expect(applied.refused).toEqual([]);
    expect(applied.steps).toHaveLength(3);
    // The site's own third feature was moved and reworded, not the one now in its place.
    expect(site.sections[0]?.content.map((each) => each.id)).toEqual([
      "s-feature-4",
      "s-feature-2",
      "s-feature-3",
    ]);
    expect([...site.texts]).toEqual([["s-feature-4", "Open Sundays"]]);

    // What the site made isn't the same kind as the draft's: nothing pairs, so nothing is
    // changed in the wrong place; the changes naming its children are refused.
    const other = world("s", false, "Gallery");
    const guarded = await applyHeld(other.tools.client, outcome.held, () => true);
    expect(guarded.steps).toHaveLength(1);
    expect(guarded.refused.map((each) => each.label)).toEqual([
      "AI (Assistant): Moved Feature",
      "AI (Assistant): Edited Feature text",
    ]);
    expect(other.texts.size).toBe(0);
  });
});

it("applies a change to a new component of the site's own inside another element (#2169)", async () => {
  const calls = [
    {
      name: "createComponent",
      input: { source: "x" },
      change: { label: "Added “Card”" },
      made: "custom:draft",
    },
    {
      name: "addNode",
      input: { type: "Columns" },
      change: { label: "Added Columns", target: { pageId: "home", nodeId: "d-columns" } },
      made: "d-columns",
      snapshot: {
        id: "d-columns",
        type: "Columns",
        content: [{ id: "d-card", type: "custom:draft" }],
      },
    },
    {
      name: "updateFields",
      input: { nodeId: "d-card", values: { title: "Lunch" } },
      change: { label: "Edited “Card”" },
    },
  ];
  const site = toolLayer({
    createComponent: () => ({ ...changed("Added “Card”"), id: "custom:site" }),
    addNode: () => ({ ...changed("Added Columns"), id: "s-columns" }),
    updateFields: () => changed("Edited “Card”"),
    pageTree: () => ({
      status: "done",
      data: [
        { id: "s-columns", type: "Columns", content: [{ id: "s-card", type: "custom:site" }] },
      ],
    }),
  });
  await applyHeld(site.client, calls, () => true);
  expect(site.called.at(-1)).toMatchObject({
    name: "updateFields",
    args: { nodeId: "s-card", values: { title: "Lunch" } },
  });
});

describe("a question for the person (5.16, OL-1)", () => {
  /** The model asking `topic`'s question, with `answers`. */
  const asks = (topic: string, answers: readonly string[] = ["Calm and modern", "Bold"]) => ({
    name: "askPerson",
    args: { topic, question: "Which look would you like?", answers },
  });
  /** The tool results the model was sent in its last call, parsed. */
  const resultsIn = (bodies: { messages: { role: string; content: string | null }[] }[]) =>
    (bodies.at(-1)?.messages ?? [])
      .filter((message) => message.role === "tool")
      .map((message) => JSON.parse(message.content ?? "null"));

  it("asks, waits for the answer, and goes on in the same reply with it", async () => {
    const ask = vi.fn(async () => ({ answer: "Calm and modern", note: "Keep the logo" }));
    const { outcome, bodies, tools, called } = await reply(
      [{ tools: [asks("style")] }, { text: "I've made it calm and modern." }],
      { outline: () => ({ status: "done" }) },
      { ask },
    );

    expect(ask).toHaveBeenCalledWith({
      callId: "call-1-0",
      question: "Which look would you like?",
      answers: ["Calm and modern", "Bold"],
    });
    expect(outcome).toMatchObject({ status: "done", stop: "end" });
    expect(resultsIn(bodies)).toEqual([
      { status: "done", answer: "Calm and modern", note: "Keep the logo" },
    ]);
    // The model's own tool: offered with the site's, never sent to them or shown as a step.
    const offered = (bodies[0] as unknown as { tools: { function: { name: string } }[] }).tools;
    expect(offered.map((tool) => tool.function.name)).toEqual([
      "outline",
      "askPerson",
      "suggestNext",
    ]);
    expect(called).toEqual([]);
    expect(tools).toEqual([]);
  });

  it("runs none of the calls asked with the question before its answer, and the next call can", async () => {
    const ask = vi.fn(async () => ({ answer: "Keep our green" }));
    const { outcome, bodies, tools, called } = await reply(
      [
        { tools: [asks("colours"), { name: "setTheme", args: { colour: "navy" } }] },
        { tools: [{ name: "setTheme", args: { colour: "green" } }] },
        { text: "I've kept your green." },
      ],
      { setTheme: () => changed("Changed theme") },
      { ask },
    );

    expect(outcome).toMatchObject({ status: "done", stop: "end" });
    // Navy, chosen before the answer, never reached the site, nor shows as a step.
    expect(called).toEqual([{ name: "setTheme", args: { colour: "green" } }]);
    expect(tools.map((event) => event.state)).toEqual(["running", "done"]);
    const second = (bodies[1]?.messages ?? []).filter((message) => message.role === "tool");
    expect(second.map((message) => JSON.parse(message.content ?? "null").status)).toEqual([
      "done",
      "not-run",
    ]);
  });

  it("isn't offered without someone to ask", async () => {
    const { bodies } = await reply([{ text: "Done." }], { outline: () => ({ status: "done" }) });
    const offered = (bodies[0] as unknown as { tools: { function: { name: string } }[] }).tools;
    expect(offered.map((tool) => tool.function.name)).toEqual(["outline", "suggestNext"]);
  });

  it("refuses a second question on the same topic, and a fourth in one reply", async () => {
    const ask = vi.fn(async () => ({ answer: "Bold" }));
    const { bodies } = await reply(
      [
        { tools: [asks("Colours")] },
        { tools: [asks(" colours! ")] },
        { tools: [asks("tone of the text")] },
        { tools: [asks("pictures")] },
        { tools: [asks("layout")] },
        { text: "Done." },
      ],
      {},
      { ask },
    );

    expect(ask).toHaveBeenCalledTimes(3);
    expect(resultsIn(bodies).map((result) => result.status)).toEqual([
      "done",
      "refused",
      "done",
      "done",
      "refused",
    ]);
  });

  it("asks nothing it can't show: five answers, no question", async () => {
    const ask = vi.fn(async () => ({ answer: "Bold" }));
    const { bodies } = await reply(
      [
        { tools: [asks("style", ["a", "b", "c", "d", "e"])] },
        { tools: [{ name: "askPerson", args: { topic: "style", answers: ["a"] } }] },
        { text: "Done." },
      ],
      {},
      { ask },
    );

    expect(ask).not.toHaveBeenCalled();
    expect(resultsIn(bodies).map((result) => result.status)).toEqual(["invalid", "invalid"]);
  });

  it("ends with Stop while it waits, and with the site closed, as no answer can come", async () => {
    const stop = new AbortController();
    const stopped = await reply(
      [{ tools: [asks("style")] }],
      {},
      {
        signal: stop.signal,
        ask: () => {
          stop.abort();
          return new Promise(() => undefined);
        },
      },
    );
    expect(stopped.outcome).toMatchObject({ status: "done", stop: "stopped" });
    expect(stopped.bodies).toHaveLength(1);

    let open = true;
    const closed = await reply(
      [{ tools: [asks("style")] }],
      {},
      {
        stillOpen: () => open,
        openCheckMs: 1,
        ask: () => {
          open = false;
          return new Promise(() => undefined);
        },
      },
    );
    expect(closed.outcome).toMatchObject({ status: "failed", error: "no-site" });
  });

  it("follows on from an earlier reply's question and its answer", async () => {
    const { bodies } = await reply(
      [{ text: "Done." }],
      {},
      {
        earlier: [
          {
            replyId: "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
            message: "Make it look more professional",
            reply: "I've made it calm and modern.",
            state: "done",
            costUsd: null,
            steps: [],
            links: [],
            questions: [
              {
                callId: "call-1-0",
                question: "Which look would you like?",
                answers: ["Calm and modern", "Bold"],
                answer: { answer: "Calm and modern", note: "Keep the logo" },
              },
            ],
          },
        ],
      },
    );

    expect(bodies[0]?.messages[2]?.content).toBe(
      'I asked: "Which look would you like?" They answered: "Calm and modern" Their note: "Keep the logo"\n\nI\'ve made it calm and modern.',
    );
  });
});

describe("what to ask next (5.17, OL-2)", () => {
  /** The model offering `suggestions` (with `text`, its last words). */
  const suggests = (suggestions: readonly unknown[]) => ({
    name: "suggestNext",
    args: { suggestions },
  });
  const NEXT = ["Add our opening hours", "Make the welcome friendlier"];

  it("ends a reply that changed the site with its suggestions, and no model call more", async () => {
    const { outcome, bodies, tools, called } = await reply(
      [
        { tools: [{ name: "updateFields", args: { nodeId: "hero" } }] },
        { text: "Done: the hero says Fresh bread.", tools: [suggests(NEXT)] },
      ],
      { updateFields: () => changed("Edited Hero Title") },
    );

    expect(outcome).toMatchObject({ status: "done", stop: "end", suggestions: NEXT });
    expect(bodies).toHaveLength(2);
    // The loop's own tool: never sent to the site's tools, nor shown as a call.
    expect(called.map((call) => call.name)).toEqual(["updateFields"]);
    expect(tools.map((event) => event.tool)).toEqual(["updateFields", "updateFields"]);
    // Told what it may suggest, and how.
    expect(bodies[0]?.messages[0]?.content).toContain("call suggestNext with your last words");
  });

  it("asks once more for words when the model suggests without any (PR 1342's review)", async () => {
    const { outcome, bodies } = await reply(
      [
        { tools: [{ name: "updateFields", args: { nodeId: "hero" } }] },
        // Many models send tool calls with no words, or only spaces.
        { text: "  ", tools: [suggests(NEXT)] },
        { text: "Done: the hero says Fresh bread." },
      ],
      { updateFields: () => changed("Edited Hero Title") },
    );

    expect(outcome).toMatchObject({ status: "done", stop: "end", suggestions: NEXT });
    expect(bodies).toHaveLength(3);
    const results = (bodies[2]?.messages ?? []).filter((message) => message.role === "tool");
    expect(JSON.parse(results.at(-1)?.content ?? "null")).toMatchObject({
      status: "done",
      message: expect.stringContaining("tell the person"),
    });
  });

  it(`still ends with its suggestions after ${REPLY_CAPS.toolCalls} calls, as they cost none (PR 1342's review)`, async () => {
    // The change, then lookups up to the cap.
    const lookups = Array.from({ length: REPLY_CAPS.toolCalls - 1 }, () => ({
      name: "outline",
      args: {},
    }));
    const { outcome, called } = await reply(
      [
        { tools: [{ name: "updateFields", args: { nodeId: "hero" } }] },
        { tools: lookups },
        { text: "Done: the hero says Fresh bread.", tools: [suggests(NEXT)] },
      ],
      {
        updateFields: () => changed("Edited Hero Title"),
        outline: () => ({ status: "done", data: {} }),
      },
    );

    expect(called).toHaveLength(REPLY_CAPS.toolCalls);
    expect(outcome).toMatchObject({ status: "done", stop: "end", suggestions: NEXT });
  });

  it("offers none after a reply that changed nothing", async () => {
    const { outcome } = await reply(
      [{ text: "The hero already says that.", tools: [suggests(NEXT)] }],
      { outline: () => ({ status: "done" }) },
    );
    expect(outcome).toMatchObject({ status: "done", stop: "end", suggestions: [] });
  });

  it("offers them after changes held for review (6.9e)", async () => {
    const { outcome } = await reply(
      [
        { tools: [{ name: "updateFields", args: { nodeId: "hero" } }] },
        { text: "Ready for you to apply.", tools: [suggests(NEXT)] },
      ],
      {
        updateFields: () => ({ status: "done", label: "AI (Assistant): Edited Hero Title" }),
      },
      { staged: true },
    );
    expect(outcome).toMatchObject({ status: "done", suggestions: NEXT });
  });

  it("offers none from a reply that stopped early", async () => {
    const controller = new AbortController();
    const { outcome } = await reply(
      [
        { tools: [{ name: "updateFields", args: { nodeId: "hero" } }, suggests(NEXT)] },
        { text: "More to do." },
      ],
      {
        updateFields: () => {
          controller.abort();
          return changed("Edited Hero Title");
        },
      },
      { signal: controller.signal },
    );
    expect(outcome).toMatchObject({ status: "done", stop: "stopped", suggestions: [] });
  });

  it("drops a fourth suggestion, one too long, a repeat and one that isn't text", async () => {
    const long = "x".repeat(81);
    const { outcome } = await reply(
      [
        { tools: [{ name: "updateFields", args: { nodeId: "hero" } }] },
        {
          text: "Done.",
          tools: [
            // Spaced out over two lines, as one; then its repeat, once tidied, is dropped.
            suggests([
              " Add  our\nopening hours ",
              long,
              7,
              "Add our opening hours",
              "Two",
              "Three",
              "Four",
            ]),
          ],
        },
      ],
      { updateFields: () => changed("Edited Hero Title") },
    );
    expect(outcome).toMatchObject({
      status: "done",
      suggestions: ["Add our opening hours", "Two", "Three"],
    });
  });

  it("goes on when the model suggests with other calls, keeping its latest suggestions", async () => {
    const { outcome, bodies } = await reply(
      [
        {
          tools: [
            suggests(["Old idea", "Another"]),
            { name: "updateFields", args: { nodeId: "a" } },
          ],
        },
        { text: "Done.", tools: [suggests(NEXT)] },
      ],
      { updateFields: () => changed("Edited Hero Title") },
    );
    expect(outcome).toMatchObject({ status: "done", stop: "end", suggestions: NEXT });
    expect(bodies).toHaveLength(2);
    const results = (bodies[1]?.messages ?? []).filter((message) => message.role === "tool");
    expect(JSON.parse(results[0]?.content ?? "null")).toEqual({ status: "done" });
  });
});

/** Site Check's answer as the window gives it: a picture with no description on two pages. */
const REPORT = {
  status: "done",
  data: {
    mode: "export",
    found: [
      {
        rule: "altText",
        title: "Pictures have a description",
        level: "should",
        places: [
          { kind: "element", on: "home", nodeId: "photo" },
          { kind: "element", on: "about", nodeId: "team" },
        ],
        facts: [{ mediaId: "m1" }, { mediaId: "m2" }],
      },
      {
        rule: "contrast",
        title: "Text is easy to read",
        level: "must",
        places: [{ kind: "theme" }],
      },
    ],
  },
};

/** The model's messages in `body` as the loop sent them, with their tool calls. */
type Sent = { role: string; content: string | null; tool_calls?: { function: { name: string } }[] };

/** The check the loop gave the model in `body`, its last message, as JSON. */
function checkIn(body: { messages: unknown[] } | undefined) {
  const messages = (body?.messages ?? []) as Sent[];
  const call = messages.at(-2);
  const result = messages.at(-1);
  expect(call?.tool_calls?.map((each) => each.function.name)).toEqual(["runSiteCheck"]);
  return JSON.parse(String(result?.content));
}

describe("the assistant checks its work (5.18, OL-3)", () => {
  it("runs Site Check after a change, and its closing message gets the changed page's problems", async () => {
    const { outcome, tools, called, bodies } = await reply(
      [
        { tools: [{ name: "addNode", args: { location: { kind: "page", pageId: "home" } } }] },
        { text: "I added a photo. Site Check found it has no description." },
      ],
      { addNode: () => changed("Added Image"), runSiteCheck: () => REPORT },
    );

    expect(outcome).toMatchObject({ status: "done", stop: "end" });
    expect(called.map((each) => each.name)).toEqual(["addNode", "runSiteCheck"]);
    // No model call more than without the check, and no step of its own on the panel.
    expect(bodies).toHaveLength(2);
    expect(tools.map((each) => each.tool)).toEqual(["addNode", "addNode"]);
    // Only the changed page's places: the picture on About and the theme's aren't this reply's.
    expect(checkIn(bodies[1])).toMatchObject({
      status: "done",
      checked: "pages",
      pages: ["home"],
      found: [
        {
          rule: "altText",
          level: "should",
          places: [{ kind: "element", on: "home", nodeId: "photo" }],
          facts: [{ mediaId: "m1" }],
        },
      ],
    });
    expect(checkIn(bodies[1]).about).toMatch(/closing message/);
    // The app's name is never in what the model may repeat to the person: it can be renamed.
    expect(JSON.stringify(bodies[1]?.messages)).not.toContain("Webforge");
  });

  it("makes no check and no extra model call for a reply that changed nothing", async () => {
    const { called, bodies } = await reply(
      [{ tools: [{ name: "outline", args: {} }] }, { text: "Your site has three pages." }],
      { outline: () => ({ status: "done", data: {} }), runSiteCheck: () => REPORT },
    );

    expect(called.map((each) => each.name)).toEqual(["outline"]);
    expect(bodies).toHaveLength(2);
    const roles = (bodies[1]?.messages ?? []).map((each) => each.role);
    expect(roles).toEqual(["system", "user", "assistant", "tool"]);
  });

  it("checks once a model call's changes, each check covering what changed since the last", async () => {
    const { called, bodies } = await reply(
      [
        {
          tools: [
            { name: "editText", args: { pageId: "home" } },
            { name: "editText", args: { pageId: "home" } },
          ],
        },
        { tools: [{ name: "editText", args: { pageId: "about" } }] },
        { text: "Done." },
      ],
      {
        editText: (args) => changed("Edited text", String(args.pageId)),
        runSiteCheck: () => REPORT,
      },
    );

    expect(called.map((each) => each.name)).toEqual([
      "editText",
      "editText",
      "runSiteCheck",
      "editText",
      "runSiteCheck",
    ]);
    expect(checkIn(bodies[1]).pages).toEqual(["home"]);
    // Home's findings are in the model's messages already: only About's are new.
    expect(checkIn(bodies[2])).toMatchObject({
      pages: ["about"],
      found: [{ rule: "altText", places: [{ kind: "element", on: "about", nodeId: "team" }] }],
    });
  });

  it("sends the whole site's findings once for a site-wide change, then a page's own again", async () => {
    const { bodies } = await reply(
      [
        { tools: [{ name: "setThemeTokens", args: {} }] },
        { tools: [{ name: "editText", args: {} }] },
        { text: "Done." },
      ],
      {
        setThemeTokens: () => ({
          status: "done",
          label: "AI (Assistant): Changed the theme",
          entryId: "t1",
        }),
        editText: () => changed("Edited text", "about"),
        runSiteCheck: () => REPORT,
      },
    );

    expect(checkIn(bodies[1])).toMatchObject({ checked: "site" });
    expect(checkIn(bodies[2])).toMatchObject({ checked: "pages", pages: ["about"] });
    expect(checkIn(bodies[2]).found).toHaveLength(1);
  });

  it("gives the whole site's problems after a change on no one page, such as the theme", async () => {
    const { bodies } = await reply(
      [{ tools: [{ name: "setThemeTokens", args: {} }] }, { text: "Done." }],
      {
        setThemeTokens: () => ({
          status: "done",
          label: "AI (Assistant): Changed the theme",
          entryId: "t1",
        }),
        runSiteCheck: () => REPORT,
      },
    );

    const check = checkIn(bodies[1]);
    expect(check).toMatchObject({ checked: "site" });
    expect(check.pages).toBeUndefined();
    expect(check.found).toEqual(REPORT.data.found);
  });

  it("checks a held reply's changes too, and passes on a check that failed as it came", async () => {
    const { outcome, bodies } = await reply(
      [{ tools: [{ name: "editText", args: {} }] }, { text: "Ready for you to apply." }],
      {
        editText: () => ({
          status: "done",
          label: "AI (Assistant): Edited text",
          target: { pageId: "home" },
        }),
        runSiteCheck: () => ({ status: "failed", message: "The window didn't answer." }),
      },
      { staged: true },
    );

    expect(outcome).toMatchObject({ status: "done", held: [{ name: "editText" }] });
    expect(checkIn(bodies[1])).toEqual({ status: "failed", message: "The window didn't answer." });
  });

  it("ends a reply whose site closed during the check, before another model call", async () => {
    let open = true;
    const { outcome, bodies } = await reply(
      [{ tools: [{ name: "editText", args: {} }] }, { text: "Done." }],
      {
        editText: () => changed("Edited text"),
        runSiteCheck: () => {
          open = false;
          return REPORT;
        },
      },
      { stillOpen: () => open },
    );

    expect(outcome).toMatchObject({ status: "failed", error: "no-site" });
    expect(bodies).toHaveLength(1);
  });
});

describe("a stopped reply's cost (#2670)", () => {
  const OPENROUTER = {
    baseUrl: OPENROUTER_BASE_URL,
    key: "sk-or-v1-test",
    openRouter: { title: "Webforge", allowRetaining: false },
  };

  /** A reply whose first call finishes with a tool call, and whose second is stopped part-way. */
  async function stoppedPartWay(endpoint: ReplyOptions["endpoint"]) {
    const server = cuttingServer({
      chat: (n, signal) =>
        n === 1
          ? stream({ tools: [{ name: "outline", args: {} }], cost: 0.001 }, n, signal)
          : undefined,
    });
    const stop = new AbortController();
    const counted = vi.fn(async () => undefined);
    const replying = reply(
      [],
      { outline: () => ({ status: "done", data: {} }) },
      {
        fetchFn: server.fetchFn,
        endpoint,
        signal: stop.signal,
        counted,
      },
    );
    await vi.waitFor(() => expect(server.chats).toHaveLength(2));
    // Its first words streamed, then Stop.
    await new Promise((resolve) => setTimeout(resolve, 20));
    stop.abort();
    const { outcome, costs } = await replying;
    return { outcome, costs, counted, lookups: server.lookups };
  }

  it("counts what OpenRouter billed for the call Stop cut, and the finished call once (the bug)", async () => {
    const { outcome, costs, counted, lookups } = await stoppedPartWay(OPENROUTER);
    // Stop doesn't wait for the lookup: the reply's own cost is its finished call's.
    expect(outcome).toMatchObject({ status: "done", stop: "stopped", costUsd: 0.001 });
    await vi.waitFor(() => expect(costs).toEqual([0.001, 0.02]));
    expect(lookups).toHaveLength(1);
    // The window's month, told at the reply's end, follows the late cost.
    await vi.waitFor(() => expect(counted).toHaveBeenCalledTimes(1));
  });

  it("counts nothing more for a local model or another server, and asks neither", async () => {
    for (const endpoint of [
      { baseUrl: "http://192.168.1.101:1234/v1", firstChunkMs: 60_000 },
      { baseUrl: "https://llm.example.com/v1", key: "sk-other" },
    ]) {
      const { outcome, costs, lookups } = await stoppedPartWay(endpoint);
      expect(outcome).toMatchObject({ status: "done", stop: "stopped" });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(costs).toEqual([0.001]);
      expect(lookups).toEqual([]);
    }
  });

  it("counts a call that stalls part-way", async () => {
    const server = cuttingServer();
    const { outcome, costs } = await reply(
      [],
      {},
      {
        fetchFn: server.fetchFn,
        endpoint: OPENROUTER,
        idleMs: 20,
      },
    );
    expect(outcome).toMatchObject({ status: "failed", error: "offline" });
    await vi.waitFor(() => expect(costs).toEqual([0.02]));
  });
});

describe("what the model is told is selected (#2818)", () => {
  /** The person's message as the model gets it, with `selection`. */
  const told = async (selection: ReplyOptions["selection"]) => {
    const { bodies } = await reply([{ text: "Done." }], {}, { selection });
    return String(bodies[0]?.messages.at(-1)?.content);
  };
  const intro = "Make the hero say Fresh bread\n\nWhat the person has selected, by id:\n";

  it("is a page's element as ever, word for word", async () => {
    const selection = { pageId: "home", nodeId: "hero" };
    expect(await told(selection)).toBe(`${intro}{\n  "pageId": "home",\n  "nodeId": "hero"\n}`);
    expect(await told({ pageId: "home" })).toBe(`${intro}${labelledSiteText({ pageId: "home" })}`);
    expect(await told({})).toBe("Make the hero say Fresh bread");
  });

  it.each([
    [
      { kind: "shared", sharedSectionId: "shared-hours" as SharedSectionId },
      "uses this shared section",
    ],
    [{ kind: "layout", part: "footer" }, "shows the Footer"],
    [{ kind: "layout", part: "header" }, "shows the Header"],
  ] as const)(
    "is an element kept at %o with its location, and how far it reaches",
    async (location, reach) => {
      const selection = { pageId: "home", location, nodeId: "title" };
      expect(await told(selection)).toBe(
        `${intro}${labelledSiteText(selection)}\nIt isn't in the page's own content: use this location with its id. A change to it shows on every page that ${reach}.`,
      );
    },
  );

  it("takes each place a command takes, besides the page shown, and no other", () => {
    const placesIn = (schema: z.ZodType, at: (json: never) => unknown) => {
      const { oneOf } = at(z.toJSONSchema(schema) as never) as {
        oneOf: { properties: { kind: { const: string } } }[];
      };
      return Object.fromEntries(oneOf.map((each) => [each.properties.kind.const, each]));
    };
    const pageTree = AI_TOOLS.find(({ name }) => name === "pageTree");
    if (pageTree === undefined) throw new Error("no pageTree");
    const { page, ...elsewhere } = placesIn(
      pageTree.input,
      (json: { properties: { location: unknown } }) => json.properties.location,
    );
    expect(page).toBeDefined();
    expect(
      placesIn(
        assistantChannels.send.request,
        (json: { prefixItems: { properties: { location: unknown } }[] }) =>
          json.prefixItems[2]?.properties.location,
      ),
    ).toEqual(elsewhere);

    const takes = (context: object) =>
      assistantChannels.send.request.safeParse([
        "00000000-0000-4000-8000-000000000001",
        "Hi",
        context,
      ]).success;
    const nodeId = "title";
    expect(takes({ pageId: "home", nodeId })).toBe(true);
    expect(takes({ pageId: "home", location: { kind: "layout", part: "footer" }, nodeId })).toBe(
      true,
    );
    const shared = { kind: "shared", sharedSectionId: "shared-hours" };
    expect(takes({ pageId: "home", location: shared, nodeId })).toBe(true);
    expect(takes({})).toBe(true);
    expect(takes({ pageId: "home", location: { kind: "design" }, nodeId })).toBe(false);
  });
});
