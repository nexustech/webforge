import { COMPONENT_CONTRACT, ownDrawingKey } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawnComponent } from "../../shared/ipc/components.js";
import { loggedLines, MARKER } from "../log-capture.test-helper.js";
import { siteContent } from "../site/site-content.test-helper.js";
import { type ComponentDrawingDeps, createComponentDrawing } from "./component-drawing.js";
import type { ComponentView, DrawJob, DrawOutcome, ViewEnd } from "./component-view.js";
import { drawOwnComponents } from "./site-drawings.js";

const SITE = "11111111-1111-4111-8111-111111111111";

const descriptor: DrawnComponent["descriptor"] = {
  label: "Card",
  place: "section",
  fields: { title: { kind: "text", label: "Title" } },
  defaults: { title: "Hello" },
};
const card: DrawnComponent = { source: "card", contract: COMPONENT_CONTRACT, descriptor };
const component = (source: string): DrawnComponent => ({ ...card, source });

const html = (text: string) => ({ status: "drawn", html: text });
const failed = (reason: string) => ({ status: "failed", reason });

type Draw = (job: DrawJob, withinMs: number) => Promise<DrawOutcome> | DrawOutcome;

/** Each draw gives its source and title, unless `draw` does otherwise. */
function setUp(options: { draw?: Draw } & Partial<ComponentDrawingDeps> = {}) {
  const views: {
    end: (why: ViewEnd) => void;
    readonly view: Omit<ComponentView, "read" | "tryOut">;
  }[] = [];
  const jobs: DrawJob[] = [];
  const compile = vi.fn(async (source: string) =>
    source === "refused"
      ? ({ type: "component-refused", refusals: [] } as const)
      : ({ type: "component-compiled", code: source } as const),
  );
  const { draw, ...deps } = options;
  const drawing = createComponentDrawing({
    trust: { trusted: async () => (text, kind) => text !== "untrusted" && kind === "component" },
    compiler: { compile },
    mayStart: () => true,
    onSpoiled: () => undefined,
    makeView: () => {
      let ended: ViewEnd | undefined;
      let settle: ((outcome: DrawOutcome) => void) | undefined;
      const end = (why: ViewEnd) => {
        ended ??= why;
        settle?.({ status: "lost", end: ended });
      };
      const view: Omit<ComponentView, "read" | "tryOut"> = {
        draw: (job, withinMs) =>
          new Promise((resolve) => {
            settle = resolve;
            jobs.push(job);
            const outcome = draw?.(job, withinMs) ?? {
              status: "drawn",
              html: `${job.code}: ${job.values.title}`,
              descriptor,
            };
            void Promise.resolve(outcome).then((given) => {
              if (given.status === "lost") end(given.end);
              else resolve(given);
            });
          }),
        end: () => end("ended"),
        ended: () => ended,
      };
      views.push({ end, view });
      return view;
    },
    ...deps,
  });
  return { drawing, views, jobs, compile };
}

const never = () => new Promise<never>(() => undefined);

let logged: string[];
beforeEach(() => {
  vi.useFakeTimers();
  logged = loggedLines();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("createComponentDrawing (6.23)", () => {
  it("draws with the element's values, starting one view at the first draw", async () => {
    const { drawing, views, jobs } = setUp();
    expect(views).toHaveLength(0);
    expect(await drawing.draw(SITE, card, { title: "One" })).toEqual(html("card: One"));
    expect(await drawing.draw(SITE, component("b"), { title: 3 })).toEqual(html("b: Hello"));
    expect(views).toHaveLength(1);
    expect(jobs[0]?.module).toMatch(/^[0-9a-f]{64}$/);
  });

  it("gives what it drew with the same before, whatever else the element has", async () => {
    const { drawing, jobs } = setUp();
    await drawing.draw(SITE, card, { title: "One" });
    expect(await drawing.draw(SITE, card, { title: "One", id: "e2" })).toEqual(html("card: One"));
    expect(jobs).toHaveLength(1);
    await drawing.draw(SITE, card, { title: "Two" });
    await drawing.draw(SITE, component("card "), { title: "One" });
    expect(jobs).toHaveLength(3);
  });

  it("shares one draw between two asks at once", async () => {
    const { drawing, jobs } = setUp();
    const both = await Promise.all([drawing.draw(SITE, card, {}), drawing.draw(SITE, card, {})]);
    expect(both).toEqual([html("card: Hello"), html("card: Hello")]);
    expect(jobs).toHaveLength(1);
  });

  it("compiles and runs nothing of a component that isn't trusted here", async () => {
    const { drawing, views, compile } = setUp();
    expect(await drawing.draw(SITE, component("untrusted"), {})).toEqual({ status: "untrusted" });
    expect(compile).not.toHaveBeenCalled();
    expect(views).toHaveLength(0);
  });

  it("draws nothing when the trusted code can't be read", async () => {
    const trusted = async () => {
      throw new Error(MARKER);
    };
    const { drawing, compile } = setUp({ trust: { trusted } });
    expect(await drawing.draw(SITE, card, {})).toEqual(failed("unknown"));
    expect(compile).not.toHaveBeenCalled();
    expect(logged.join()).not.toContain(MARKER);
  });

  it("asks about trust each time: a drawing kept is no answer once it's untrusted", async () => {
    let isTrusted = true;
    const { drawing } = setUp({ trust: { trusted: async () => () => isTrusted } });
    await drawing.draw(SITE, card, {});
    isTrusted = false;
    expect(await drawing.draw(SITE, card, {})).toEqual({ status: "untrusted" });
  });

  it("draws none for a newer Webforge, with a descriptor that isn't allowed, or refused", async () => {
    const { drawing, compile, views } = setUp();
    const newer = { ...card, contract: COMPONENT_CONTRACT + 1 };
    expect(await drawing.draw(SITE, newer, {})).toEqual(failed("newer"));
    const icon = { ...descriptor, fields: { title: { kind: "icon", label: "Icon" } } } as const;
    expect(await drawing.draw(SITE, { ...card, descriptor: icon }, {})).toEqual(
      failed("definition"),
    );
    expect(compile).not.toHaveBeenCalled();
    expect(await drawing.draw(SITE, component("refused"), {})).toEqual(failed("compile"));
    expect(views).toHaveLength(0);
  });

  it.each([
    ["timeout", "failing"],
    ["memory", "failing"],
    ["start", "start"],
    ["worker", "unknown"],
  ] as const)("answers a compile that failed for %s with %s", async (reason, answer) => {
    const compile = async () => ({ type: "component-failed", reason }) as const;
    const { drawing, views } = setUp({ compiler: { compile } });
    expect(await drawing.draw(SITE, card, {})).toEqual(failed(answer));
    expect(views).toHaveLength(0);
  });

  it.each(["timeout", "memory"] as const)(
    "says a first compile that ran out of %s is worth asking again, and draws once it passes",
    async (reason) => {
      const compile = vi
        .fn<ComponentDrawingDeps["compiler"]["compile"]>()
        .mockResolvedValueOnce({ type: "component-failed", reason, again: true })
        .mockImplementation(async (code) => ({ type: "component-compiled", code }));
      const { drawing } = setUp({ compiler: { compile } });
      expect(await drawing.draw(SITE, card, {})).toEqual(failed("stopped"));
      expect((await drawing.draw(SITE, card, {})).status).toBe("drawn");
    },
  );

  it("answers closed when the site closes as its component compiles", async () => {
    let stopped: () => void = () => undefined;
    const compile = () =>
      new Promise<{ type: "component-failed"; reason: "worker" }>((resolve) => {
        stopped = () => resolve({ type: "component-failed", reason: "worker" });
      });
    const { drawing } = setUp({ compiler: { compile } });
    const result = drawing.draw(SITE, card, {});
    await vi.advanceTimersByTimeAsync(0);
    stopped();
    drawing.forget();
    expect(await result).toEqual(failed("closed"));
  });

  it("draws none that says another thing of itself than the site keeps", async () => {
    const says = { ...descriptor, label: "Other" };
    const { drawing, jobs } = setUp({
      draw: () => ({ status: "drawn", html: "x", descriptor: says }),
    });
    expect(await drawing.draw(SITE, card, {})).toEqual(failed("definition"));
    // Asked again, it's known: the component said so in a view of its own.
    expect(await drawing.draw(SITE, card, {})).toEqual(failed("definition"));
    expect(jobs).toHaveLength(1);
  });

  it("says why a component wasn't drawn, and logs that alone", async () => {
    const { drawing } = setUp({ draw: () => ({ status: "failed", reason: "threw" }) });
    expect(await drawing.draw(SITE, component(MARKER), { title: MARKER })).toEqual(failed("threw"));
    expect(logged).toEqual([
      "Webforge could not draw a site's own component (reason=threw, alone=true)",
    ]);
  });

  it.each<[ViewEnd, string, number]>([
    ["timeout", "failing", 1],
    ["crash", "failing", 1],
    ["memory", "failing", 1],
    ["broken", "failing", 1],
    // Not known to be its doing.
    ["main-memory", "stopped", 2],
  ])(
    "answers a view lost to %s with %s, and draws the next in another",
    async (end, reason, tries) => {
      const { drawing, jobs } = setUp({
        draw: ({ code }) =>
          code === "bad" ? { status: "lost", end } : { status: "drawn", html: "ok", descriptor },
      });
      const bad = component("bad");
      expect(await drawing.draw(SITE, bad, {})).toEqual(failed(reason));
      expect(await drawing.draw(SITE, card, {})).toEqual(html("ok"));
      // A failing one is answered at once, whatever its values, and one that was stopped tried again.
      expect(await drawing.draw(SITE, bad, {})).toEqual(failed(reason));
      expect(jobs.filter(({ code }) => code === "bad").length > 1).toBe(tries > 1);
    },
  );

  it("draws a failing component again once its source changes, or its site closes", async () => {
    let broken = true;
    const { drawing } = setUp({
      draw: ({ code }) =>
        broken && code === "bad"
          ? { status: "lost", end: "crash" }
          : { status: "drawn", html: code, descriptor },
    });
    expect(await drawing.draw(SITE, component("bad"), {})).toEqual(failed("failing"));
    expect(await drawing.draw(SITE, component("mended"), {})).toEqual(html("mended"));
    broken = false;
    // Not as the window closes: the site is still open.
    drawing.stop();
    expect(await drawing.draw(SITE, component("bad"), {})).toEqual(failed("failing"));
    drawing.forget();
    expect(await drawing.draw(SITE, component("bad"), {})).toEqual(html("bad"));
  });

  it("doesn't try to start a view again for a minute after one couldn't", async () => {
    const { drawing, views } = setUp({ draw: () => ({ status: "lost", end: "start" }) });
    expect(await drawing.draw(SITE, card, {})).toEqual(failed("start"));
    expect(await drawing.draw(SITE, card, {})).toEqual(failed("start"));
    await vi.advanceTimersByTimeAsync(59_000);
    await drawing.draw(SITE, card, {});
    expect(views).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    await drawing.draw(SITE, card, {});
    expect(views).toHaveLength(2);
  });

  it("tries what failed again when asked for afresh, and starts a view whatever the limit", async () => {
    let end: ViewEnd | undefined = "start";
    const { drawing, views, compile } = setUp({
      draw: () =>
        end === undefined ? { status: "drawn", html: "ok", descriptor } : { status: "lost", end },
    });
    const afresh = { afresh: true };
    expect(await drawing.draw(SITE, card, {})).toEqual(failed("start"));
    expect(await drawing.draw(SITE, card, {}, afresh)).toEqual(failed("start"));
    expect(views).toHaveLength(2);
    expect(compile).toHaveBeenLastCalledWith("card", afresh);
    end = "timeout";
    expect(await drawing.draw(SITE, card, {}, afresh)).toEqual(failed("failing"));
    end = undefined;
    expect(await drawing.draw(SITE, card, {})).toEqual(failed("failing"));
    expect(await drawing.draw(SITE, card, {}, afresh)).toEqual(html("ok"));
    // One that drew is given as it was: nothing of it failed.
    expect(await drawing.draw(SITE, card, {}, afresh)).toEqual(html("ok"));
    expect(views).toHaveLength(4);
  });

  it("says a component it called failing for its compile no longer is, once it compiles", async () => {
    const compile = vi
      .fn<ComponentDrawingDeps["compiler"]["compile"]>()
      .mockResolvedValueOnce({ type: "component-failed", reason: "timeout" })
      .mockImplementation(async (code) => ({ type: "component-compiled", code }));
    const onSpoiled = vi.fn();
    const { drawing } = setUp({ compiler: { compile }, onSpoiled });
    expect(await drawing.draw(SITE, card, {})).toEqual(failed("failing"));
    // Known still once the window has closed.
    drawing.stop();
    expect(onSpoiled).not.toHaveBeenCalled();
    expect(await drawing.draw(SITE, card, {}, { afresh: true })).toEqual(html("card: Hello"));
    await drawing.draw(SITE, card, { title: "Two" });
    expect(onSpoiled).toHaveBeenCalledOnce();
  });

  /**
   * A build of a page with "Cakes", drawn before, and "Buns", which ran out of time on the canvas and
   * does so `more` times still.
   */
  const buildAfterTimeout = async (more: number) => {
    let hangs = 1 + more;
    const { drawing, jobs } = setUp({
      draw: ({ code, values }) => {
        if (values.title !== "Buns" || hangs === 0) {
          return { status: "drawn", html: `${code}: ${values.title}`, descriptor };
        }
        hangs -= 1;
        return { status: "lost", end: "timeout" };
      },
    });
    const own = testComponent("pricecard0000000", descriptor);
    const { snapshot } = siteContent("Bakery");
    const [home] = snapshot.pages;
    if (home === undefined) throw new Error("no home page");
    const content = ["Cakes", "Buns"].map((title) => testNode(own.type, title, { title }));
    const site = {
      ...snapshot,
      components: { [own.id]: own },
      pages: [{ ...home, doc: { ...home.doc, content } }],
    };
    const placed = { source: "card", contract: own.contract, descriptor: own.descriptor };
    await drawing.draw(SITE, placed, { title: "Cakes" });
    // Its view ends for want of a draw, so what "Buns" does breaks nothing of it.
    await vi.advanceTimersByTimeAsync(120_000);
    expect(await drawing.draw(SITE, placed, { title: "Buns" })).toEqual(failed("failing"));
    const before = jobs.length;
    const result = await drawOwnComponents(
      site,
      { [own.id]: "card" },
      { draw: (component, props, how) => drawing.draw(SITE, component, props, how) },
    );
    const keyOf = (title: string) => ownDrawingKey(own, { title });
    return { result, keyOf, drew: jobs.slice(before).map(({ values }) => values.title) };
  };

  it("spends a build's one more try on what failed, not on a good drawing kept (#2163)", async () => {
    const { result, keyOf, drew } = await buildAfterTimeout(0);
    expect(result).toEqual({
      status: "drawn",
      drawings: {
        [keyOf("Cakes")]: { html: "card: Cakes" },
        [keyOf("Buns")]: { html: "card: Buns" },
      },
    });
    expect(drew).toEqual(["Buns"]);
  });

  it("keeps a good drawing in a build when its component fails its one more try (#2163)", async () => {
    const { result, keyOf, drew } = await buildAfterTimeout(9);
    expect(result).toEqual({
      status: "drawn",
      drawings: {
        [keyOf("Cakes")]: { html: "card: Cakes" },
        [keyOf("Buns")]: { problem: "code" },
      },
    });
    expect(drew).toEqual(["Buns"]);
  });

  it("ends the view after two minutes without a draw", async () => {
    const { drawing, views } = setUp();
    await drawing.draw(SITE, card, {});
    await vi.advanceTimersByTimeAsync(119_000);
    await drawing.draw(SITE, component("b"), {});
    await vi.advanceTimersByTimeAsync(119_999);
    expect(views[0]?.view.ended()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(views[0]?.view.ended()).toBe("ended");
    // What it drew is still known.
    expect(await drawing.draw(SITE, card, {})).toEqual(html("card: Hello"));
    expect(views).toHaveLength(1);
  });

  it("answers what's under way closed as the site closes, and forgets its drawings", async () => {
    let hold = false;
    const { drawing, views, jobs } = setUp({
      draw: ({ code }) => (hold ? never() : { status: "drawn", html: code, descriptor }),
    });
    await drawing.draw(SITE, card, {});
    hold = true;
    const drawingNow = drawing.draw(SITE, component("b"), {});
    const waiting = drawing.draw(SITE, component("c"), {});
    await vi.advanceTimersByTimeAsync(0);
    drawing.forget();
    expect(await Promise.all([drawingNow, waiting])).toEqual([failed("closed"), failed("closed")]);
    expect(views).toHaveLength(1);
    expect(views[0]?.view.ended()).toBe("ended");
    expect(logged).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);

    hold = false;
    await drawing.draw(SITE, card, {});
    expect(jobs.map(({ code }) => code)).toEqual(["card", "b", "card"]);
  });

  it("starts no view for a draw that waited as the window closed, while main still lists it", async () => {
    let hold = true;
    const { drawing, views } = setUp({
      draw: ({ code }) => (hold ? never() : { status: "drawn", html: code, descriptor }),
    });
    const both = [drawing.draw(SITE, card, {}), drawing.draw(SITE, component("b"), {})];
    await expect.poll(() => views.length).toBe(1);
    drawing.stop();
    expect(await Promise.all(both)).toEqual([failed("closed"), failed("closed")]);
    expect(views).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);

    // The next window's draws are its own.
    hold = false;
    expect(await drawing.draw(SITE, component("b"), {})).toEqual(html("b"));
    expect(views).toHaveLength(2);
  });

  it("draws one that was compiling as the view ended for want of a draw", async () => {
    let compiled = () => undefined as undefined;
    const compile = (code: string) =>
      code === "slow"
        ? new Promise<{ type: "component-compiled"; code: string }>((resolve) => {
            compiled = () => {
              resolve({ type: "component-compiled", code });
              return undefined;
            };
          })
        : Promise.resolve({ type: "component-compiled", code } as const);
    const { drawing, views } = setUp({ compiler: { compile } });
    await drawing.draw(SITE, card, {});
    const slow = drawing.draw(SITE, component("slow"), {});
    await vi.advanceTimersByTimeAsync(120_000);
    expect(views[0]?.view.ended()).toBe("ended");
    compiled();
    expect(await slow).toEqual(html("slow: Hello"));
    expect(views).toHaveLength(2);
  });

  it("ends the view with the editor's window, and starts none without one", async () => {
    let open = true;
    const { drawing, views } = setUp({ mayStart: () => open });
    await drawing.draw(SITE, card, {});
    open = false;
    drawing.stop();
    expect(views[0]?.view.ended()).toBe("ended");
    expect(await drawing.draw(SITE, component("b"), {})).toEqual(failed("closed"));
    expect(views).toHaveLength(1);
  });
});
