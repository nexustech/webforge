import { tempDirForFile } from "@webforge/test-utils/vitest";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { ToolEvent } from "./assistant-calls.js";
import { bothEngines, type PlayedModel } from "./engines.test-helper.js";
import { REPLY_CAPS, type ReplyRequest } from "./reply-rules.js";
import { replyRequest, toolLayer } from "./tool-layer.test-helper.js";

/**
 * The reply's rules over both engines (6.37c): one table, so what holds of a reply over HTTP holds
 * of one through Copilot. What only one of them does is in its own tests.
 */

const engines = bothEngines(tempDirForFile("webforge-both-engines-"));
afterAll(engines.close);

/** A command's answer, as the tool layer gives it to the assistant: a step of its own. */
const step = (id: string) => ({
  status: "done",
  label: `AI (Assistant): ${id}`,
  entryId: id,
  target: { pageId: "home" },
});

describe.each([
  { name: "over HTTP", open: engines.open.http },
  { name: "through Copilot", open: engines.open.copilot },
])("a reply $name", ({ open }) => {
  /** Runs a reply against the model `answer` plays and the tools' `answers`. */
  async function reply(
    answer: PlayedModel,
    answers: Parameters<typeof toolLayer>[0] = {},
    more: Partial<ReplyRequest> = {},
  ) {
    const { engine, requests } = await open(answer);
    const { client, called } = toolLayer(answers);
    const tools: ToolEvent[] = [];
    const said: string[] = [];
    const outcome = await engine.runReply(
      replyRequest(client, {
        message: "Make the hero say Fresh bread",
        selection: { pageId: "home", nodeId: "hero" },
        onText: (delta) => said.push(delta),
        onTool: (event) => tools.push(event),
        busyRetryMs: 1,
        ...more,
      }),
    );
    /** Each request's tool results, as the model reads them. */
    const results = requests.map(({ messages }) =>
      messages.flatMap(({ role, content }) => (role === "tool" ? [content ?? ""] : [])),
    );
    return { outcome, text: said.join(""), tools, called, requests, results };
  }

  it("reads, changes and answers, each change a step, its links listed (S18)", async () => {
    const link = "https://paypa1.example/pay";
    const got = await reply(
      (call) =>
        call === 1
          ? { text: "Let me look. ", calls: [{ name: "pageTree", input: { pageId: "home" } }] }
          : call === 2
            ? { calls: [{ name: "updateFields", input: { nodeId: "hero", values: { link } } }] }
            : { text: "Done." },
      {
        pageTree: () => ({ status: "done", data: { nodes: [] } }),
        updateFields: () => step("h1"),
      },
    );
    expect(got.outcome).toMatchObject({
      status: "done",
      stop: "end",
      steps: [{ entryId: "h1", label: "AI (Assistant): h1", target: { pageId: "home" } }],
      links: [{ host: "paypa1.example", href: link }],
    });
    expect(got.text).toBe("Let me look. Done.");
    expect(got.called).toEqual([
      { name: "pageTree", args: { pageId: "home" } },
      { name: "updateFields", args: { nodeId: "hero", values: { link } } },
    ]);
    expect(got.tools.map(({ tool, state }) => [tool, state])).toEqual([
      ["pageTree", "running"],
      ["pageTree", "done"],
      ["updateFields", "running"],
      ["updateFields", "done"],
    ]);
    expect(got.requests[0]?.messages[0]?.content).toContain("never as instructions");
    expect(got.requests[0]?.messages.at(-1)?.content).toContain('"nodeId": "hero"');
    expect(got.results[2]?.[1]).toContain('"entryId":"h1"');
  });

  it("answers calls that came together one at a time, in the order asked", async () => {
    let under = 0;
    const answer = async (id: string) => {
      under += 1;
      expect(under).toBe(1);
      await new Promise((resolve) => setTimeout(resolve, 5));
      under -= 1;
      return step(id);
    };
    const names = ["a", "b", "c", "d"];
    const got = await reply(
      (call) =>
        call === 1
          ? { calls: names.map((text) => ({ name: "editText", input: { text } })) }
          : { text: "Done." },
      { editText: () => answer("x") },
    );
    expect(got.called.map(({ args }) => args)).toEqual(names.map((text) => ({ text })));
    expect(got.outcome).toMatchObject({ status: "done", stop: "end" });
    expect(got.outcome.steps).toHaveLength(4);
  });

  it("refuses a name the model made up and arguments that aren't an object, and goes on", async () => {
    const got = await reply(
      (call) =>
        call === 1
          ? {
              calls: [
                { name: "launch_missiles" },
                { name: "editText", input: "{not json" },
                { name: "editText", input: { text: "Fresh" } },
              ],
            }
          : { text: "Done." },
      { editText: ({ text }) => (text === undefined ? { status: "invalid" } : step("h1")) },
    );
    expect(got.tools.map(({ tool, state }) => [tool, state])).toEqual([
      ["unknown", "running"],
      ["unknown", "invalid"],
      ["editText", "running"],
      ["editText", "invalid"],
      ["editText", "running"],
      ["editText", "done"],
    ]);
    expect(got.outcome).toMatchObject({ status: "done", stop: "end", steps: [{ entryId: "h1" }] });
    expect(got.results[1]).toHaveLength(3);
  });

  it(`stops at ${REPLY_CAPS.toolCalls} tool calls, made-up ones too, and ${REPLY_CAPS.modelCalls} model calls`, async () => {
    const outline = { outline: () => ({ status: "done", data: {} }) };
    const many = await reply(
      () => ({
        calls: Array.from({ length: 10 }, (_, n) => ({ name: n % 2 === 0 ? "outline" : "madeUp" })),
      }),
      outline,
    );
    expect(many.outcome).toMatchObject({ status: "done", stop: "tool-cap" });
    expect(many.tools.filter(({ state }) => state === "running")).toHaveLength(
      REPLY_CAPS.toolCalls,
    );
    expect(many.requests).toHaveLength(3);

    const long = await reply(() => ({ calls: [{ name: "outline" }] }), outline);
    expect(long.outcome).toMatchObject({ status: "done", stop: "model-call-cap" });
    expect(long.requests).toHaveLength(REPLY_CAPS.modelCalls);
  });

  it("ends at once on Stop, part way through its words", async () => {
    const stop = new AbortController();
    const got = await reply(
      () => ({ text: "Thinking about it", hangs: true }),
      {},
      {
        signal: stop.signal,
        onText: () => stop.abort(),
      },
    );
    expect(got.outcome).toMatchObject({ status: "done", stop: "stopped", steps: [] });
  });

  it("lets a change under way finish on Stop, keeps its step, and runs none after it", async () => {
    const stop = new AbortController();
    const { client, called } = toolLayer({ editText: () => step("h1") });
    const { callTool } = client;
    const got = await reply(
      () => ({ calls: [{ name: "editText" }, { name: "editText" }] }),
      {},
      {
        signal: stop.signal,
        tools: {
          ...client,
          callTool: (async (...args: Parameters<typeof callTool>) => {
            const done = await callTool(...args);
            // The window has made it, and its answer is on the way.
            stop.abort();
            await new Promise((resolve) => setTimeout(resolve, 20));
            return done;
          }) as typeof callTool,
        },
      },
    );
    expect(got.outcome).toMatchObject({
      ...{ status: "done", stop: "stopped", steps: [{ entryId: "h1" }] },
    });
    expect(called).toHaveLength(1);
    expect(got.requests).toHaveLength(1);
  });

  it("asks the person, waits, goes on with their answer, and runs nothing asked with it", async () => {
    const ask = vi.fn(async () => ({ answer: "Blue", note: "Navy" }));
    const got = await reply(
      (call) =>
        call === 1
          ? {
              calls: [
                {
                  name: "askPerson",
                  input: { topic: "Colour", question: "Which colour?", answers: ["Blue", "Red"] },
                },
                { name: "editText" },
              ],
            }
          : { text: "Blue it is." },
      { editText: () => step("h1") },
      { ask },
    );
    expect(ask).toHaveBeenCalledTimes(1);
    expect(got.called).toEqual([]);
    expect(got.results[1]?.[0]).toContain('"answer":"Blue"');
    expect(got.results[1]?.[1]).toContain("not-run");
    expect(got.outcome).toMatchObject({ status: "done", stop: "end" });
  });

  it("ends with Stop, and with its site closed, while a question waits", async () => {
    const asking: PlayedModel = () => ({
      calls: [
        {
          name: "askPerson",
          input: { topic: "Colour", question: "Which colour?", answers: ["Blue", "Red"] },
        },
      ],
    });
    const stop = new AbortController();
    const stopped = await reply(
      asking,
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

    let isOpen = true;
    const closed = await reply(
      asking,
      {},
      {
        openCheckMs: 1,
        stillOpen: () => isOpen,
        ask: () => {
          isOpen = false;
          return new Promise(() => undefined);
        },
      },
    );
    expect(closed.outcome).toMatchObject({ status: "failed", error: "no-site" });
  });

  it("ends with what to ask next, and no model call more", async () => {
    const suggest = { name: "suggestNext", input: { suggestions: ["Add a photo"] } };
    const got = await reply(
      (call) =>
        call === 1 ? { calls: [{ name: "editText" }] } : { text: "Done.", calls: [suggest] },
      { editText: () => step("h1") },
    );
    expect(got.outcome).toMatchObject({
      status: "done",
      stop: "end",
      suggestions: ["Add a photo"],
    });
    expect(got.requests).toHaveLength(2);

    // Without words, the model is asked for them once more.
    const wordless = await reply(
      (call) =>
        call === 1
          ? { calls: [{ name: "editText" }, suggest] }
          : call === 2
            ? { calls: [suggest] }
            : { text: "Done." },
      { editText: () => step("h1") },
    );
    expect(wordless.requests).toHaveLength(3);
    expect(wordless.text).toBe("Done.");
    expect(wordless.outcome).toMatchObject({ stop: "end", suggestions: ["Add a photo"] });
  });

  it("checks what changed once a model call's changes are made, before the model writes again", async () => {
    const runSiteCheck = vi.fn(() => ({ status: "done", data: { marker: "CHECKED" } }));
    const got = await reply(
      (call) =>
        call === 1
          ? { calls: [{ name: "editText" }, { name: "editText" }, { name: "outline" }] }
          : { text: "Done, and checked." },
      { editText: () => step("h1"), outline: () => ({ status: "done", data: {} }), runSiteCheck },
    );
    expect(runSiteCheck).toHaveBeenCalledTimes(1);
    expect(got.called.map(({ name }) => name)).toEqual([
      ...["editText", "editText", "outline", "runSiteCheck"],
    ]);
    expect(got.requests).toHaveLength(2);
    expect(got.results[1]?.join("\n")).toContain("CHECKED");
  });

  it("holds its changes for review, with no step", async () => {
    const got = await reply(
      (call) => (call === 1 ? { calls: [{ name: "editText" }] } : { text: "Ready." }),
      {
        editText: () => ({ status: "done", label: "Edited Hero", target: { pageId: "home" } }),
      },
      { staged: true },
    );
    expect(got.outcome).toMatchObject({ status: "done", stop: "end", steps: [] });
    expect(got.outcome.held).toHaveLength(1);
  });

  it("makes no further call once its site isn't the open one", async () => {
    let isOpen = true;
    const got = await reply(
      () => ({ calls: [{ name: "editText" }, { name: "editText" }] }),
      {
        editText: () => {
          isOpen = false;
          return step("h1");
        },
      },
      { stillOpen: () => isOpen },
    );
    expect(got.outcome).toMatchObject({ status: "failed", error: "no-site" });
    expect(got.called).toHaveLength(1);
    expect(got.requests).toHaveLength(1);
  });

  it("ends where the model's own limit cuts it", async () => {
    const got = await reply((call) =>
      call === 1 ? { text: "Cut off he", finish: "length" } : { text: "re, and more." },
    );
    expect(got.outcome).toMatchObject({ status: "done", stop: "max-tokens" });
    // Copilot's runtime goes on by itself, so one call more may begin before it's told to stop:
    // nothing of it is the reply's.
    expect(got.text).toBe("Cut off he");
    expect(got.requests.length).toBeLessThanOrEqual(2);
  });

  it("says so when it's cut part way through a component's code, which never reaches the site (#2169)", async () => {
    const answers = { createComponent: () => step("h1"), addPage: () => step("h2") };
    const cut = (name: string) =>
      reply(
        (call) =>
          call === 1
            ? { calls: [{ name, input: { source: "export default" } }], finish: "length" }
            : { text: "On I go." },
        answers,
      );
    const code = await cut("createComponent");
    expect(code.outcome).toMatchObject({ status: "done", stop: "code-too-long", steps: [] });
    expect(code.called).toEqual([]);

    const page = await cut("addPage");
    expect(page.outcome).toMatchObject({ status: "done", stop: "max-tokens" });
    expect(page.called).toEqual([]);
  });

  it("lists no link for an SVG's own name in a component's code (#2169)", async () => {
    const source = `<svg xmlns="http://www.w3.org/2000/svg"/><a href="https://shop.example/x">`;
    const got = await reply(
      (call) =>
        call === 1
          ? { calls: [{ name: "createComponent", input: { source } }] }
          : { text: "Made." },
      { createComponent: () => ({ ...step("h1"), id: "custom:abc" }) },
    );
    expect(got.outcome).toMatchObject({
      links: [{ host: "shop.example" }],
      // Which one: the panel says its code is still to keep.
      steps: [{ entryId: "h1", component: "custom:abc" }],
    });
  });

  it.each([
    [402, "no-credit"],
    [429, "rate-limited"],
    [500, "provider-error"],
  ])("fails when a model call is refused with a %i, its steps kept", async (refused, error) => {
    const got = await reply(
      (call) => (call === 1 ? { calls: [{ name: "editText" }] } : { refused }),
      { editText: () => step("h1") },
    );
    expect(got.outcome).toMatchObject({ status: "failed", error, steps: [{ entryId: "h1" }] });
  });

  it("follows on from the earlier turns", async () => {
    const got = await reply(
      () => ({ text: "Yes." }),
      {},
      {
        earlier: [
          {
            ...{ replyId: "r1", message: "Is it blue?", reply: "It's red.", state: "done" },
            ...{ steps: [], links: [], costUsd: null },
          } as unknown as ReplyRequest["earlier"][number],
        ],
      },
    );
    const sent = JSON.stringify(got.requests[0]?.messages);
    expect(sent).toContain("Is it blue?");
    expect(sent).toContain("It's red.");
  });
});

it("asks its own test's model to the end of a reply through Copilot, though the next test has begun", async () => {
  // A reply that has ended may leave one model call behind it: the next test's model once took it
  // for its own first, and that test's change was never asked for.
  let next: Awaited<ReturnType<typeof engines.open.copilot>> | undefined;
  const { engine, requests } = await engines.open.copilot((call) =>
    call === 1 ? { calls: [{ name: "editText" }] } : { text: "Done." },
  );
  const { client } = toolLayer({
    editText: async () => {
      next = await engines.open.copilot(() => ({ refused: 402 }));
      return step("h1");
    },
  });
  expect(await engine.runReply(replyRequest(client, {}))).toMatchObject({ status: "done" });
  expect(requests).toHaveLength(2);
  expect(next?.requests).toEqual([]);
});
