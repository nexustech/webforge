import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loggedLines } from "../log-capture.test-helper.js";
import type { ComponentView, DrawJob, DrawOutcome, ViewEnd } from "./component-view.js";
import { createSharedView, type SharedDraw } from "./shared-view.js";

const descriptor: SharedDraw["descriptor"] = {
  label: "Card",
  place: "section",
  fields: {},
  defaults: {},
};

const lost = (end: ViewEnd): DrawOutcome => ({ status: "lost", end });
const threw: DrawOutcome = { status: "failed", reason: "threw" };
const drawn = (html: string): DrawOutcome => ({ status: "drawn", html, descriptor });

/** What a draw comes to in a view that has held `held`, its own component included. */
type Page = (
  job: { readonly name: string; readonly title: unknown },
  held: ReadonlySet<string>,
) => DrawOutcome | Promise<DrawOutcome>;

/** Views whose page does as `page` says; every component draws its name and title otherwise. */
function setUp(page?: Page, mayStart: () => boolean = () => true) {
  const views: { readonly held: Set<string>; readonly lose: (end: ViewEnd) => void }[] = [];
  /** Each draw: the component, the number of its view, and the time it was given. */
  const draws: string[] = [];
  let open = 0;
  let most = 0;
  const onSpoiled = vi.fn();
  const shared = createSharedView({
    mayStart,
    onSpoiled,
    makeView: () => {
      const held = new Set<string>();
      const number = views.length + 1;
      let ended: ViewEnd | undefined;
      let settle: (outcome: DrawOutcome) => void = () => undefined;
      open += 1;
      most = Math.max(most, open);
      const lose = (end: ViewEnd) => {
        if (ended !== undefined) return;
        ended = end;
        open -= 1;
        settle(lost(end));
      };
      views.push({ held, lose });
      return {
        draw: ({ module: name, values }: DrawJob, withinMs) =>
          new Promise((resolve) => {
            settle = resolve;
            held.add(name);
            draws.push(`${name}@${number} ${withinMs}`);
            const outcome = page?.({ name, title: values.title }, held);
            void Promise.resolve(outcome ?? drawn(`${name}: ${values.title}`)).then((given) => {
              if (given.status === "lost") lose(given.end);
              else resolve(given);
            });
          }),
        end: () => lose("ended"),
        ended: () => ended,
      } satisfies Omit<ComponentView, "read" | "tryOut">;
    },
  });
  const draw = (name: string, title: unknown = "", afresh = false) =>
    shared.draw({ module: name, code: name, values: { title }, descriptor, afresh });
  /** What each draw came to: its HTML, or why there's none. */
  const said = async (name: string, title?: unknown) => {
    const answer = await draw(name, title);
    return answer.status === "drawn" ? "drawn" : answer.reason;
  };
  return { shared, views, draws, draw, said, onSpoiled, most: () => most };
}

beforeEach(() => {
  vi.useFakeTimers();
  loggedLines();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("createSharedView (6.23)", () => {
  it("draws every component in one view, with longer for one alone in it", async () => {
    const { said, draws } = setUp();
    for (const name of ["x", "x", "y", "x"]) expect(await said(name)).toBe("drawn");
    expect(draws).toEqual(["x@1 10000", "x@1 10000", "y@1 3000", "x@1 3000"]);
  });

  it.each<ViewEnd>(["timeout", "crash", "memory", "broken"])(
    "marks a component only once it's lost a view of its own to %s, and the rest share again",
    async (end) => {
      const { said, draws, shared, most } = setUp(({ name }) =>
        name === "x" ? lost(end) : drawn(name),
      );
      await said("y");
      expect(await said("x")).toBe("failing");
      expect(shared.marked("x")).toBe(true);
      expect(await said("y", 2)).toBe("drawn");
      expect(await said("z")).toBe("drawn");
      expect(await said("x", 2)).toBe("failing");
      expect(draws).toEqual(["y@1 10000", "x@1 3000", "x@2 10000", "y@3 10000", "z@3 3000"]);
      expect(most()).toBe(1);
    },
  );

  it("draws a marked one again afresh, alone in a new view, and says so once it draws", async () => {
    let busy = true;
    const { said, draw, draws, shared, onSpoiled } = setUp(({ name }) =>
      name === "x" && busy ? lost("timeout") : drawn(name),
    );
    await said("x");
    await said("y");
    expect((await draw("x", "", true)).status).toBe("failed");
    expect(shared.marked("x")).toBe(true);
    expect(onSpoiled).not.toHaveBeenCalled();

    busy = false;
    await said("y");
    draws.length = 0;
    expect((await draw("x", "", true)).status).toBe("drawn");
    expect(shared.marked("x")).toBe(false);
    expect(onSpoiled).toHaveBeenCalledOnce();
    // Others share its view from there.
    await said("y");
    expect(draws).toEqual(["x@5 10000", "y@5 3000"]);
  });

  it("says one is no longer marked, whatever its draw afresh came to instead (#2163)", async () => {
    let busy = true;
    const { said, draw, shared, onSpoiled } = setUp(() =>
      busy ? lost("timeout") : { status: "failed", reason: "threw" },
    );
    await said("x");
    busy = false;
    expect(await draw("x", "", true)).toMatchObject({ status: "failed", reason: "threw" });
    expect(shared.marked("x")).toBe(false);
    expect(onSpoiled).toHaveBeenCalledOnce();
  });

  // Main's own work grows it too: an import of pictures, or a day's editing beside a long-lived view.
  it("marks nobody as main grows, not even in a view of its own, and goes on sharing", async () => {
    const { said, draws, views, shared } = setUp(({ name, title }, held) =>
      name === "x" && (title !== "once" || held.size > 1) ? lost("main-memory") : drawn(name),
    );
    await said("y");
    expect(await said("x")).toBe("stopped");
    expect(await said("x")).toBe("stopped");
    await said("y");
    await said("z");
    views.at(-1)?.lose("main-memory");
    expect(["x", "y", "z"].map(shared.marked)).toEqual([false, false, false]);
    draws.length = 0;
    await said("y");
    await said("z");
    // In a draw too, that main had room for in the next view.
    expect(await said("x", "once")).toBe("drawn");
    await said("y");
    expect(draws).toEqual(["y@5 10000", "z@5 3000", "x@5 3000", "x@6 10000", "y@6 3000"]);
  });

  it.each<ViewEnd>(["crash", "broken"])(
    "marks one lost to %s soon after its draws at the third time main hears of it late",
    async (end) => {
      // It draws once in each view, whose next draw finds the view gone.
      const drew = new Set<unknown>();
      const { said, shared, views } = setUp(({ name }, held) => {
        if (drew.has(held)) return lost(end);
        drew.add(held);
        return drawn(name);
      });
      for (const title of [1, 2, 3]) expect(await said("x", title)).toBe("drawn");
      expect(views).toHaveLength(3);
      expect(shared.marked("x")).toBe(false);
      // The window closing forgets neither the marks nor this.
      shared.stop();
      expect(await said("x", 4)).toBe("drawn");
      expect(await said("x", 5)).toBe("failing");
      expect(shared.marked("x")).toBe(true);
      expect(views).toHaveLength(4);
    },
  );

  it("marks nobody for a view that closes with nothing to draw, or as Webforge quits", async () => {
    let quitting = false;
    const { said, shared, views } = setUp(
      ({ name }) => {
        if (name !== "x") return drawn(name);
        quitting = true;
        return lost("broken");
      },
      () => !quitting,
    );
    await said("y");
    views[0]?.lose("broken");
    expect(shared.marked("y")).toBe(false);
    expect(await said("y")).toBe("drawn");
    shared.stop();
    expect(await said("x")).toBe("closed");
    expect(shared.marked("x")).toBe(false);
  });

  it("starts no more views for one that breaks its view in every draw, and keeps the others'", async () => {
    const { said, draw, views } = setUp(({ name }) =>
      name === "x" ? lost("broken") : drawn(name),
    );
    await said("y");
    expect(await said("x")).toBe("failing");
    const kept = await draw("y");
    for (let round = 0; round < 5; round += 1) {
      expect(await said("x", round)).toBe("failing");
      expect(await said("y", round)).toBe("drawn");
    }
    expect(kept.holds()).toBe(true);
    expect(views).toHaveLength(3);
  });

  const wrong: DrawOutcome = {
    status: "drawn",
    html: "x",
    descriptor: { ...descriptor, label: "Another" },
  };
  it.each<[string, DrawOutcome]>([
    ["hung", lost("timeout")],
    ["stopped asking", lost("broken")],
    ["threw", threw],
    ["load", { status: "failed", reason: "load" }],
    ["isn't a component", { status: "failed", reason: "not-a-component" }],
    ["is too large", { status: "failed", reason: "too-large" }],
    ["says another thing of itself", wrong],
  ])("marks neither when x breaks the page they share and y %s", async (_, outcome) => {
    const { said, draw, draws, shared, onSpoiled } = setUp(({ name }, held) =>
      name === "y" && held.has("x") ? outcome : drawn(name),
    );
    const before = await draw("x");
    expect(before.holds()).toBe(true);
    // y's own answer alone is the one that counts, and x's drawing beside it no longer does.
    expect(await said("y")).toBe("drawn");
    expect(before.holds()).toBe(false);
    expect(onSpoiled).toHaveBeenCalledOnce();
    expect(["x", "y"].map(shared.marked)).toEqual([false, false]);
    // They no longer share, so y isn't broken again.
    expect([await said("x"), await said("y"), await said("y")]).toEqual([
      "drawn",
      "drawn",
      "drawn",
    ]);
    expect(draws).toEqual([
      "x@1 10000",
      "y@1 3000",
      "y@2 10000",
      "x@3 10000",
      "y@4 10000",
      "y@4 10000",
    ]);
  });

  it("finds one that fills the memory after its draw, in ordinary use", async () => {
    const { said, draw, views, shared, onSpoiled } = setUp();
    const kept = [await draw("x"), await draw("y"), await draw("z")];
    views[0]?.lose("memory");
    expect(["x", "y", "z"].map(shared.marked)).toEqual([false, false, false]);
    expect(kept.map(({ holds }) => holds())).toEqual([false, false, false]);

    await said("z", 2);
    expect(onSpoiled).toHaveBeenCalled();
    await said("y", 2);
    await said("x", 2);
    expect(views).toHaveLength(4);
    views[3]?.lose("memory");
    expect(["x", "y", "z"].map(shared.marked)).toEqual([true, false, false]);
    await said("y", 3);
    await said("z", 3);
    expect(views.at(-1)?.held).toEqual(new Set(["y", "z"]));
  });

  it("marks nobody for a crash with nothing to draw, which the system may have caused", async () => {
    const { said, views, shared } = setUp();
    await said("x");
    views[0]?.lose("crash");
    expect(shared.marked("x")).toBe(false);
    expect(await said("x")).toBe("drawn");
  });

  it("marks one for a crash only in a view started for the draw, as main may hear of one late", async () => {
    const { said, draws, shared } = setUp(({ name, title }, held) => {
      // Its view had crashed at rest, which main hears of once it's asked to draw.
      const late = title === "late" && draws.length === 2;
      return late || (name === "x" && held.size === 1) ? lost("crash") : drawn(name);
    });
    await said("y");
    expect(await said("y", "late")).toBe("drawn");
    expect(shared.marked("y")).toBe(false);
    expect(draws).toEqual(["y@1 10000", "y@1 10000", "y@2 10000"]);
    expect(await said("x")).toBe("drawn");
    shared.stop();
    expect(await said("x", 2)).toBe("failing");
    expect(draws.slice(3)).toEqual(["x@2 3000", "x@3 10000"]);
  });

  it("believes a component that fails alone too, and goes on sharing", async () => {
    const { said, draw, draws, shared, onSpoiled } = setUp(({ name }) =>
      name === "x" ? threw : drawn(name),
    );
    const before = await draw("y");
    expect(await said("x", "a")).toBe("threw");
    // The first view was right about x, so what it drew still holds.
    expect(before.holds()).toBe(true);
    expect(onSpoiled).not.toHaveBeenCalled();
    // Typing: its answers are now its own, until another component is drawn.
    await said("x", "ab");
    await said("y", 2);
    expect(shared.marked("x")).toBe(false);
    expect(draws).toEqual(["y@1 10000", "x@1 3000", "x@2 10000", "x@2 10000", "y@2 3000"]);
  });

  it("shares again after two minutes without a draw", async () => {
    let slow = true;
    const { said, draws } = setUp(({ name }, held) =>
      slow && name === "y" && held.size > 1 ? lost("timeout") : drawn(name),
    );
    await said("x");
    await said("y");
    slow = false;
    await vi.advanceTimersByTimeAsync(119_999);
    await said("x", 2);
    expect(draws.at(-1)).toBe("x@3 10000");
    await vi.advanceTimersByTimeAsync(120_000);
    expect(vi.getTimerCount()).toBe(0);
    await said("x", 3);
    await said("y", 3);
    expect(draws.slice(-2)).toEqual(["x@4 10000", "y@4 3000"]);
  });

  it("gives components turns, each one's draws in order", async () => {
    const { draw, draws } = setUp();
    await Promise.all(["x", "x", "x", "y", "z", "y"].map((name) => draw(name)));
    expect(draws.map((each) => each[0]).join("")).toBe("xyxzyx");
  });

  it("draws a few of one component's in a row while a change of component starts a view", async () => {
    const { said, draw, draws, views } = setUp(({ name }, held) =>
      name === "y" && held.has("x") ? lost("timeout") : drawn(name),
    );
    await said("x");
    await said("y");
    draws.length = 0;
    const many = Array.from({ length: 12 }, () => "x");
    await Promise.all([...many, "y", "y"].map((name) => draw(name)));
    expect(draws.map((each) => each[0]).join("")).toBe(`${"x".repeat(10)}yyxx`);
    expect(views).toHaveLength(5);
  });

  it("answers all it was asked for as it stops, the second try too, and starts no view", async () => {
    let alone = 0;
    const { shared, said, draws, views } = setUp(({ name }, held) => {
      if (name !== "x") return drawn(name);
      if (held.size > 1) return lost("timeout");
      alone += 1;
      return new Promise<never>(() => undefined);
    });
    await said("y");
    const asked = [said("x"), said("x", 2), said("y", 2)];
    await vi.advanceTimersByTimeAsync(0);
    expect(alone).toBe(1);
    shared.stop();
    expect(await Promise.all(asked)).toEqual(["closed", "closed", "closed"]);
    expect(shared.marked("x")).toBe(false);
    expect(views).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
    expect(await said("y", 3)).toBe("drawn");
    expect(draws.at(-1)).toBe("y@3 10000");
  });

  it("goes on to the next draw after one that couldn't be tried", async () => {
    let asked = 0;
    const { said } = setUp(undefined, () => {
      asked += 1;
      if (asked === 1) throw new Error("No windows");
      return true;
    });
    expect(await Promise.all([said("x"), said("y")])).toEqual(["unknown", "drawn"]);
  });

  it("starts no second view once Webforge is quitting", async () => {
    let quitting = false;
    const { said, views, shared } = setUp(
      ({ name }) => {
        if (name === "y") return drawn(name);
        quitting = true;
        return lost("timeout");
      },
      () => !quitting,
    );
    await said("y");
    expect(await said("x")).toBe("closed");
    expect(views).toHaveLength(1);
    expect(shared.marked("x")).toBe(false);
  });
});
