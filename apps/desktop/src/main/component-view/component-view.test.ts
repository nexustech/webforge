import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  VIEW_ANSWER_MAX,
  VIEW_ERROR_MAX,
  type ViewAnswer,
} from "../../shared/component-view-protocol.js";
import { createComponentView, type MemoryReading } from "./component-view.js";
import { type FakeView, fakeView } from "./fake-view.test-helper.js";

const MB = 1024 * 1024;

function setUp(memory: () => MemoryReading = () => ({ view: 90 * MB, main: 200 * MB })) {
  let fake: FakeView | undefined;
  const onStartCrash = vi.fn();
  const view = createComponentView({
    open: (origin, respond) => {
      fake = fakeView(origin, respond);
      return fake.window;
    },
    script: async () => "page()",
    memory,
    onStartCrash,
  });
  if (fake === undefined) throw new Error("The view opened no window");
  return { view, page: fake, onStartCrash };
}

const job = { module: "abc", code: "exports.default = 1 // end", values: { title: "Hi" } };
const drawn: ViewAnswer = { status: "drawn", html: "<p>Hi</p>", descriptor: { label: "Card" } };
const lost = (end: string) => ({ status: "lost", end });

/** Has the page answer `count` draws, and ask for the next. */
async function started({ view, page }: ReturnType<typeof setUp>) {
  const next = page.next();
  const result = view.draw(job, 3_000);
  await page.answer(await next, drawn);
  await result;
  return page.next();
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("createComponentView (6.23)", () => {
  it("gives its page each job, and the page's answer back", async () => {
    const { view, page } = setUp();
    const next = page.next();
    const result = view.draw(job, 3_000);

    const given = await next;
    expect(given).toEqual({
      id: expect.any(String),
      module: "abc",
      kind: "draw",
      values: { title: "Hi" },
    });
    expect(await (await page.get("/c/abc.js")).text()).toBe(
      "window.__webforgeComponent(function (module, exports, require) {exports.default = 1 // end\n});",
    );
    expect((await page.answer(given, drawn)).status).toBe(204);

    expect(await result).toEqual(drawn);
    expect(view.ended()).toBeUndefined();
  });

  it("reads what a component says of itself, with no values to draw (#2166)", async () => {
    const { view, page } = setUp();
    const next = page.next();
    // Not even when the job has some.
    const result = view.read(job, 10_000);
    const given = await next;
    expect(given).toEqual({ id: expect.any(String), module: "abc", kind: "read" });
    const threw = { status: "unread", reason: "threw", details: "No rows", line: 3 } as const;
    await page.answer(given, threw);
    expect(await result).toEqual(threw);
  });

  it("takes the lines that asked for the date from a try that threw, and from one that drew (#3137)", async () => {
    const answers: ViewAnswer[] = [
      { status: "untried", reason: "threw", details: "No rows", line: 3, clock: [2] },
      { status: "tried", html: "", missing: [], clock: [] },
    ];
    for (const answer of answers) {
      const { view, page } = setUp();
      const next = page.next();
      const result = view.tryOut(job, 10_000);
      await page.answer(await next, answer);
      expect(await result).toEqual(answer);
    }
  });

  it("ends a view that answers a read as a draw, or a draw with an error's text (#2166)", async () => {
    const answers = [
      ["read", drawn],
      ["tryOut", drawn],
      ["draw", { status: "tried", html: "", missing: [] }],
      ["tryOut", { status: "untried", reason: "threw", details: "x".repeat(VIEW_ERROR_MAX + 1) }],
      ["tryOut", { status: "tried", html: "", missing: [], clock: [0] }],
      ["draw", { status: "read", descriptor: {} }],
      ["draw", { status: "unread", reason: "threw", details: "secret" }],
      ["draw", { status: "failed", reason: "threw", details: "secret" } as ViewAnswer],
      ["read", { status: "unread", reason: "threw", details: "x".repeat(VIEW_ERROR_MAX + 1) }],
    ] as const satisfies readonly (readonly ["read" | "draw" | "tryOut", ViewAnswer])[];
    for (const [ask, answer] of answers) {
      const { view, page } = setUp();
      const next = page.next();
      const result = view[ask](job, 10_000);
      await page.answer(await next, answer);
      expect(await result).toEqual(lost("broken"));
      expect(page.window.destroyed).toBe(true);
    }
  });

  it("serves its page and the page's script, and nothing else", async () => {
    const { page } = setUp();
    expect(await (await page.get("/")).text()).toContain('src="/view.js"');
    expect(await (await page.get("/view.js")).text()).toBe("page()");
    for (const path of ["/c/abc.js", "/x", "/../secret", "/next?x"]) {
      expect((await page.get(path)).status, path).toBe(404);
    }
  });

  it("holds a draw asked for before the page is ready", async () => {
    const { view, page } = setUp();
    const result = view.draw(job, 3_000);
    await vi.advanceTimersByTimeAsync(5_000);
    await page.answer(await page.next(), drawn);
    expect(await result).toEqual(drawn);
  });

  it("ends a view that hasn't started in 15 s", async () => {
    const { view, page } = setUp();
    const result = view.draw(job, 3_000);
    await vi.advanceTimersByTimeAsync(14_750);
    expect(page.window.destroyed).toBe(false);
    await vi.advanceTimersByTimeAsync(250);
    expect(await result).toEqual(lost("start"));
    expect(page.window.destroyed).toBe(true);
  });

  it("ends a view whose draw runs out of time, counted from when the page takes it", async () => {
    const parts = setUp();
    void started(parts).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(10_000);
    const result = parts.view.draw(job, 3_000);
    await vi.advanceTimersByTimeAsync(2_750);
    expect(parts.view.ended()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(250);
    expect(await result).toEqual(lost("timeout"));
  });

  it("counts time in its own ticks: a computer that slept uses none of a draw's", async () => {
    const parts = setUp();
    void started(parts).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    const result = parts.view.draw(job, 3_000);
    vi.setSystemTime(Date.now() + 3_600_000);
    await vi.advanceTimersByTimeAsync(2_500);
    expect(parts.view.ended()).toBeUndefined();
    parts.view.end();
    expect(await result).toEqual(lost("ended"));
  });

  it("ends a view that hasn't asked for its next job 3 s after an answer", async () => {
    const { view, page } = setUp();
    const next = page.next();
    const result = view.draw(job, 3_000);
    await page.answer(await next, drawn);
    await result;
    await vi.advanceTimersByTimeAsync(2_750);
    expect(view.ended()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(250);
    expect(view.ended()).toBe("broken");
  });

  it("ends a view over 512 MB: every 250 ms in a draw, every second otherwise", async () => {
    let used = 512 * MB;
    const memory = vi.fn(() => ({ view: used, main: 200 * MB }));
    const parts = setUp(memory);
    void started(parts).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(memory).toHaveBeenCalledTimes(3);
    const result = parts.view.draw(job, 3_000);
    await vi.advanceTimersByTimeAsync(500);
    expect(memory).toHaveBeenCalledTimes(5);
    used += 1;
    await vi.advanceTimersByTimeAsync(250);
    expect(await result).toEqual(lost("memory"));
  });

  it("reads the memory of a view that draws all the time, however short each draw", async () => {
    let used = 90 * MB;
    const { view, page } = setUp(() => ({ view: used, main: 200 * MB }));
    used = 513 * MB;
    for (let draws = 0; draws < 10 && view.ended() === undefined; draws += 1) {
      const next = page.next();
      void view.draw(job, 3_000);
      await page.answer(await next, drawn);
      await vi.advanceTimersByTimeAsync(400);
    }
    expect(view.ended()).toBe("memory");
  });

  it("ends a view while main has grown by over 512 MB since it opened, saying it was main", async () => {
    let main = 200 * MB;
    const parts = setUp(() => ({ view: 90 * MB, main }));
    void started(parts).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    const result = parts.view.draw(job, 3_000);
    main += 512 * MB;
    await vi.advanceTimersByTimeAsync(250);
    expect(parts.view.ended()).toBeUndefined();
    main += 1;
    await vi.advanceTimersByTimeAsync(250);
    expect(await result).toEqual(lost("main-memory"));
  });

  it("tells a crash with a component's code in it from one before any", async () => {
    const early = setUp();
    const result = early.view.draw(job, 3_000);
    early.page.crash(9);
    expect(await result).toEqual(lost("start"));
    expect(early.onStartCrash).toHaveBeenCalledExactlyOnceWith(9);

    const later = setUp();
    void started(later).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    const drawing = later.view.draw(job, 3_000);
    later.page.crash();
    expect(await drawing).toEqual(lost("crash"));
    expect(later.onStartCrash).not.toHaveBeenCalled();
  });

  it("takes a window that closes for no crash, even as it starts: Webforge may be quitting", async () => {
    const early = setUp();
    const result = early.view.draw(job, 3_000);
    early.page.close();
    expect(await result).toEqual(lost("start"));
    expect(early.onStartCrash).not.toHaveBeenCalled();

    const later = setUp();
    void started(later).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    later.page.close();
    expect(later.view.ended()).toBe("broken");
  });

  describe("a page that lies", () => {
    it("counts one answer for a job, and only for the job under way", async () => {
      const { view, page } = setUp();
      const next = page.next();
      const result = view.draw(job, 3_000);
      const given = await next;
      expect((await page.answer({ ...given, id: "other" }, drawn)).status).toBe(404);
      await page.answer(given, drawn);
      const second = { ...drawn, html: "another" } as const;
      expect((await page.answer(given, second)).status).toBe(404);
      expect(await result).toEqual(drawn);
      expect(view.ended()).toBeUndefined();
    });

    it.each([
      ["no JSON", "<p>"],
      ["another status", '{"status":"kept"}'],
      ["a reason of its own", '{"status":"failed","reason":"because"}'],
      ["something added", '{"status":"drawn","html":"","descriptor":{},"trusted":true}'],
      ["HTML that isn't text", '{"status":"drawn","html":{},"descriptor":{}}'],
    ])("ends the view for an answer with %s", async (_name, body) => {
      const { view, page } = setUp();
      const next = page.next();
      const result = view.draw(job, 3_000);
      await page.post((await next).id, body);
      expect(await result).toEqual(lost("broken"));
    });

    it("stops reading an answer at 2 MB, however much more there is", async () => {
      const { view, page } = setUp();
      const next = page.next();
      const result = view.draw(job, 3_000);
      let sent = 0;
      const endless = new ReadableStream<Uint8Array>({
        pull(controller) {
          sent += 100_000;
          controller.enqueue(new Uint8Array(100_000).fill(32));
        },
      });
      await page.post((await next).id, endless);
      expect(await result).toEqual(lost("broken"));
      expect(sent).toBeLessThan(VIEW_ANSWER_MAX + 1_000_000);
    });

    it("ends the view when it asks for a second job at once, or for one in a draw", async () => {
      const waiting = setUp();
      void waiting.page.next().catch(() => undefined);
      await waiting.page.get("/next");
      expect(waiting.view.ended()).toBe("broken");

      const drawing = setUp();
      const next = drawing.page.next();
      const result = drawing.view.draw(job, 3_000);
      await next;
      await drawing.page.get("/next");
      expect(await result).toEqual(lost("broken"));
    });

    it("ends the view past 20 requests for one job", async () => {
      const { view, page } = setUp();
      const next = page.next();
      const result = view.draw(job, 3_000);
      await next;
      for (let count = 0; count < 20; count += 1) await page.get("/c/abc.js");
      expect(view.ended()).toBeUndefined();
      await page.get("/c/abc.js");
      expect(await result).toEqual(lost("broken"));
    });
  });

  it("answers at once once it has ended, and serves nothing more", async () => {
    const { view, page } = setUp();
    view.end();
    expect(await view.draw(job, 3_000)).toEqual(lost("ended"));
    expect((await page.get("/")).status).toBe(404);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("can't start with as many views open as there can be", async () => {
    const view = createComponentView({
      open: () => undefined,
      script: async () => "",
      memory: () => ({ view: undefined, main: undefined }),
      onStartCrash: vi.fn(),
    });
    expect(await view.draw(job, 3_000)).toEqual(lost("start"));
  });
});
