import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { COMPONENT_CONTRACT } from "@webforge/model";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import {
  type CheckResult,
  componentsChannels,
  componentsEvents,
  type TypesAsked,
} from "../../shared/ipc/components.js";
import type { AppElectron } from "../app-parts.js";
import { fakeIpc } from "../fake-ipc.test-helper.js";
import { componentViewFeature } from "./component-view-feature.js";
import type { FakeView } from "./fake-view.test-helper.js";
import { fakeView } from "./fake-view.test-helper.js";

const APP_URL = "webforge-app://editor/index.html";
const SESSION = "22222222-2222-4222-8222-222222222222";
const tempDir = tempDirFactory("webforge-component-view-");

const opened: FakeView[] = [];
vi.mock("./view-window.js", () => ({
  electronViews: () => (origin: string, respond: (request: Request) => Promise<Response>) => {
    const view = fakeView(origin, respond);
    opened.push(view);
    return view.window;
  },
}));

const descriptor = {
  label: "Card",
  place: "section",
  fields: { title: { kind: "text", label: "Title" } },
  defaults: { title: "Hello" },
} as const;
const card = { source: "card", contract: COMPONENT_CONTRACT, descriptor };

describe("componentViewFeature (6.23)", () => {
  it("draws for the open site's page, and ends its view with the window and the site", async () => {
    opened.length = 0;
    const pageScript = join(tempDir(), "component-view.cjs");
    writeFileSync(pageScript, "page()");
    const getAppMetrics = vi.fn(() => [
      { type: "Browser", pid: 1, memory: { workingSetSize: 1000 } },
      { type: "Tab", pid: 7, memory: { workingSetSize: 100, privateBytes: 600 * 1024 } },
    ]);
    const send = vi.fn();
    const feature = componentViewFeature({
      electron: { app: { getAppMetrics } } as unknown as AppElectron,
      session: {
        staleReason: (id) => (id === SESSION ? undefined : "stale-session"),
        projectId: () => "site",
      },
      window: () => ({ webContents: { send } }),
      trust: { trusted: async () => () => true },
      compiler: { compile: async (code) => ({ type: "component-compiled", code }) },
      mayStart: () => true,
      pageScript,
      reportCrash: vi.fn(),
      checkTried: vi.fn(),
      typeCheckProcess: { start: vi.fn(), onCrash: vi.fn() },
      chooseFile: async () => undefined,
    });
    const ipc = fakeIpc(APP_URL);
    feature.register?.(ipc.ipc, (url) => url === APP_URL);
    const draw = (title: string, session = SESSION, component = card) =>
      ipc.invoke(componentsChannels.draw, session, component, { title });

    expect(await draw("x", "33333333-3333-4333-8333-333333333333")).toEqual({
      status: "failed",
      reason: "stale-session",
    });
    expect(opened).toHaveLength(0);

    const drawing = draw("One");
    await expect.poll(() => opened.length).toBe(1);
    const [view] = opened;
    if (view === undefined) throw new Error("No view");
    expect(await (await view.get("/view.js")).text()).toBe("page()");
    await view.answer(await view.next(), { status: "drawn", html: "<p>One</p>", descriptor });
    expect(await drawing).toEqual({ status: "drawn", html: "<p>One</p>" });

    // Its process has more for itself than the limit, though less of it in use.
    const second = draw("Two", SESSION, { ...card, source: "another" });
    await view.next();
    // Then in a view of its own, where it's known to be the one that did it.
    await expect.poll(() => opened.length).toBe(2);
    await opened[1]?.next();
    expect(await second).toEqual({ status: "failed", reason: "failing" });
    expect(getAppMetrics).toHaveBeenCalled();
    // What the first drew there no longer holds, which the editor is told once.
    expect(send.mock.calls).toEqual([[componentsEvents.spoiled.channel]]);

    const third = draw("Three");
    await expect.poll(() => opened.length).toBe(3);
    feature.page?.gone?.();
    expect(await third).toEqual({ status: "failed", reason: "closed" });
    expect(opened[2]?.window.destroyed).toBe(true);

    const fourth = draw("Four");
    await expect.poll(() => opened.length).toBe(4);
    feature.site?.closed?.();
    expect(await fourth).toEqual({ status: "failed", reason: "closed" });
  });

  it("reads the page's script again for the next view, when one read failed", async () => {
    opened.length = 0;
    const pageScript = join(tempDir(), "component-view.cjs");
    const feature = componentViewFeature({
      electron: { app: { getAppMetrics: () => [] } } as unknown as AppElectron,
      session: { staleReason: () => undefined, projectId: () => "site" },
      window: () => undefined,
      trust: { trusted: async () => () => true },
      compiler: { compile: async (code) => ({ type: "component-compiled", code }) },
      mayStart: () => true,
      pageScript,
      reportCrash: vi.fn(),
      checkTried: vi.fn(),
      typeCheckProcess: { start: vi.fn(), onCrash: vi.fn() },
      chooseFile: async () => undefined,
    });
    const ipc = fakeIpc(APP_URL);
    feature.register?.(ipc.ipc, (url) => url === APP_URL);
    const drawing = ipc.invoke(componentsChannels.draw, SESSION, card, {});
    await expect.poll(() => opened.length).toBe(1);
    await expect(opened[0]?.get("/view.js")).rejects.toThrow();
    writeFileSync(pageScript, "page()");
    expect(await (await opened[0]?.get("/view.js"))?.text()).toBe("page()");
    feature.page?.gone?.();
    expect(await drawing).toEqual({ status: "failed", reason: "closed" });
  });

  /** The feature with a `load` the test settles, and what was loaded of it. */
  function setUp() {
    const check = {
      check: vi.fn(
        async (
          _source: string,
          _cancelled?: AbortSignal,
          _types?: TypesAsked,
        ): Promise<CheckResult> => ({
          status: "failed",
          reason: "start",
        }),
      ),
      stop: vi.fn(),
    };
    const drawing = {
      draw: vi.fn(async () => ({ status: "drawn", html: "x" }) as const),
      stop: vi.fn(),
      forget: vi.fn(),
    };
    const drafts = {
      draw: vi.fn(async () => ({ status: "drawn", html: "draft" }) as const),
      stop: vi.fn(),
    };
    const typeCheck = { check: vi.fn(), open: vi.fn(), close: vi.fn(), forget: vi.fn() };
    const views = { drawing, check, drafts, typeCheck };
    const loads: PromiseWithResolvers<{ drawingInViews: () => typeof views }>[] = [];
    let quitting = false;
    const trusted = vi.fn(async () => () => true);
    const feature = componentViewFeature(
      {
        electron: {} as AppElectron,
        session: { staleReason: () => undefined, projectId: () => "site" },
        window: () => undefined,
        trust: { trusted },
        compiler: { compile: async (code) => ({ type: "component-compiled", code }) },
        mayStart: () => !quitting,
        pageScript: "",
        reportCrash: vi.fn(),
        checkTried: vi.fn(),
        typeCheckProcess: { start: vi.fn(), onCrash: vi.fn() },
        chooseFile: async () => undefined,
      },
      () => {
        const next = Promise.withResolvers<{ drawingInViews: () => typeof views }>();
        loads.push(next);
        return next.promise;
      },
    );
    const ipc = fakeIpc(APP_URL);
    feature.register?.(ipc.ipc, (url) => url === APP_URL);
    return {
      feature,
      drawing,
      check,
      drafts,
      typeCheck,
      trusted,
      loads,
      drawDraft: (source: string) =>
        ipc.invoke(componentsChannels.drawDraft, SESSION, crypto.randomUUID(), source, {}),
      arrives: () => loads.at(-1)?.resolve({ drawingInViews: () => views }),
      quit: () => {
        quitting = true;
      },
      draw: () => ipc.invoke(componentsChannels.draw, SESSION, card, {}),
      ask: (operationId: string = crypto.randomUUID(), source = "source", ...types: TypesAsked[]) =>
        ipc.invoke(componentsChannels.check, SESSION, operationId, source, ...types),
      codeView: (now: "opened" | "closed") => ipc.invoke(componentsChannels.codeView, SESSION, now),
      cancel: (operationId: string) => ipc.invoke(componentsChannels.cancelCheck, operationId),
    };
  }

  it("checks a source in the open site, and ends the check as the site and the window go (C8)", async () => {
    const { feature, check, arrives, ask } = setUp();
    const asked = ask();
    arrives();
    expect(await asked).toEqual({ status: "failed", reason: "start" });
    // The source and its cancel: nothing of the site.
    expect(check.check).toHaveBeenCalledWith("source", expect.any(AbortSignal), undefined);
    feature.page?.gone?.();
    expect(check.stop).toHaveBeenCalledTimes(1);
    feature.site?.closed?.();
    expect(check.stop).toHaveBeenCalledTimes(2);
  });

  it("ends the check whose id is cancelled, and no other, however early it comes (#3157)", async () => {
    const { check, arrives, ask, cancel } = setUp();
    const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
    // In the same moment as the check, before the views have loaded.
    const asked = [ask(first), cancel(first), ask(second)];
    arrives();
    await Promise.all(asked);
    const signals = check.check.mock.calls.map((given: unknown[]) => given[1] as AbortSignal);
    expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
    // One that has ended is left, and its id can be used again.
    await cancel(second);
    expect(signals[1]?.aborted).toBe(false);
    expect(await ask(second)).toEqual({ status: "failed", reason: "start" });
  });

  const warnings = [{ code: "clock", line: 2 }] as const;
  const REFUSED = { drawing: { status: "untrusted" }, warnings: [] };

  /** What the check says of code it passes. */
  const passes = async (source: string): Promise<CheckResult> => ({
    status: "passed",
    draft: { ...card, source },
    warnings,
  });

  it("draws an AI's code that passed the check, with what the check said of it (#2170)", async () => {
    const { feature, check, drafts, trusted, arrives, ask, drawDraft } = setUp();
    check.check.mockImplementation(passes);
    feature.sent("ai");
    const asked = ask(undefined, "ai");
    arrives();
    await asked;
    expect(await drawDraft("ai")).toEqual({
      drawing: { status: "drawn", html: "draft" },
      warnings,
    });
    expect(drafts.draw).toHaveBeenCalledWith(
      { ...card, source: "ai" },
      {},
      expect.any(AbortSignal),
    );
    // Nobody trusted it, and nobody was asked.
    expect(trusted).not.toHaveBeenCalled();
  });

  it("doesn't draw, or even load for, code that came some other way (#2170)", async () => {
    const { feature, check, drafts, loads, arrives, ask, drawDraft } = setUp();
    // Nobody knows it: a site's file holds it, whatever it says of itself.
    expect(await drawDraft("a site's")).toEqual(REFUSED);
    expect(loads).toHaveLength(0);
    // An AI sent it, and the check refused it.
    check.check.mockResolvedValueOnce({ status: "refused", problems: [{ code: "syntax" }] });
    feature.sent("refused");
    const asked = ask(undefined, "refused");
    arrives();
    await asked;
    expect(await drawDraft("refused")).toEqual(REFUSED);
    // It passed the check, and came from a file.
    check.check.mockImplementation(passes);
    await ask(undefined, "a file's");
    expect(await drawDraft("a file's")).toEqual(REFUSED);
    expect(drafts.draw).not.toHaveBeenCalled();
  });

  it.each(["site closed", "page loading", "page gone"])(
    "forgets what an AI wrote, and ends its drawing: %s (#2170)",
    async (what) => {
      const { feature, check, drafts, arrives, ask, drawDraft } = setUp();
      check.check.mockImplementation(passes);
      feature.sent("ai");
      const asked = ask(undefined, "ai");
      arrives();
      await asked;
      if (what === "site closed") feature.site?.closed?.();
      else if (what === "page loading") feature.page?.loading?.();
      else feature.page?.gone?.();
      expect(drafts.stop).toHaveBeenCalledOnce();
      expect(await drawDraft("ai")).toEqual(REFUSED);
    },
  );

  it("adds nothing for a check that ends after its site closed (#2170)", async () => {
    const { feature, check, arrives, ask, drawDraft } = setUp();
    const answer = Promise.withResolvers<CheckResult>();
    check.check.mockReturnValueOnce(answer.promise);
    const asked = ask(undefined, "ai");
    arrives();
    await vi.waitFor(() => expect(check.check).toHaveBeenCalled());
    feature.site?.closed?.();
    feature.sent("ai");
    answer.resolve(await passes("ai"));
    await asked;
    expect(await drawDraft("ai")).toEqual(REFUSED);
  });

  it("starts the type check with the code view, and ends it with the view, the page and the site (#2167)", async () => {
    const { feature, typeCheck, loads, arrives, codeView } = setUp();
    // None open: nothing is loaded to end it.
    await codeView("closed");
    expect(loads).toHaveLength(0);
    const opened = codeView("opened");
    arrives();
    expect(await opened).toBeNull();
    expect(typeCheck.open).toHaveBeenCalledOnce();
    await codeView("closed");
    expect(typeCheck.close).toHaveBeenCalledTimes(1);
    feature.page?.loading?.();
    expect(typeCheck.close).toHaveBeenCalledTimes(2);
    feature.page?.gone?.();
    expect(typeCheck.close).toHaveBeenCalledTimes(3);
    feature.site?.closed?.();
    expect(typeCheck.forget).toHaveBeenCalledOnce();
  });

  it("leaves no type check behind a code view that closed as it loaded (#2167)", async () => {
    const { typeCheck, arrives, codeView } = setUp();
    const both = [codeView("opened"), codeView("closed")];
    arrives();
    await Promise.all(both);
    await vi.waitFor(() => expect(typeCheck.close).toHaveBeenCalledOnce());
    const [opened] = typeCheck.open.mock.invocationCallOrder;
    const [closed] = typeCheck.close.mock.invocationCallOrder;
    if (opened !== undefined) expect(closed).toBeGreaterThan(opened);
  });

  it("passes on what's asked of its types, and the review of an AI's has none of it (#2167)", async () => {
    const { feature, check, arrives, ask, drawDraft } = setUp();
    check.check.mockImplementation(passes);
    feature.sent("ai");
    const asked = ask(undefined, "ai", "with-check");
    arrives();
    await asked;
    expect(check.check).toHaveBeenCalledWith("ai", expect.any(AbortSignal), "with-check");
    expect(await drawDraft("ai")).toEqual(REFUSED);
  });

  it("runs an id that's under way once", async () => {
    const { check, arrives, ask } = setUp();
    const id = crypto.randomUUID();
    const asked = ask(id);
    expect(await ask(id)).toEqual({ status: "failed", reason: "unknown" });
    arrives();
    await asked;
    expect(check.check).toHaveBeenCalledOnce();
  });

  it("answers a check that was still loading as the site closed, without running it", async () => {
    const { feature, check, arrives, ask } = setUp();
    const asked = ask();
    feature.site?.closed?.();
    arrives();
    expect(await asked).toEqual({ status: "failed", reason: "closed" });
    expect(check.check).not.toHaveBeenCalled();
  });

  it("loads nothing before the first draw, not even as the site and the window go", () => {
    const { feature, loads } = setUp();
    feature.page?.gone?.();
    feature.site?.closed?.();
    expect(loads).toHaveLength(0);
  });

  it("loads once for two draws at once, and tells it from then on as the site and window go", async () => {
    const { feature, drawing, loads, arrives, draw } = setUp();
    const both = [draw(), draw()];
    arrives();
    expect(await Promise.all(both)).toEqual([
      { status: "drawn", html: "x" },
      { status: "drawn", html: "x" },
    ]);
    await draw();
    expect(loads).toHaveLength(1);
    feature.page?.gone?.();
    expect(drawing.stop).toHaveBeenCalledOnce();
    feature.site?.closed?.();
    expect(drawing.forget).toHaveBeenCalledOnce();
  });

  it.each(["site", "window", "quit"])(
    "answers closed when the %s goes as it loads",
    async (what) => {
      const { feature, drawing, arrives, quit, draw } = setUp();
      const asked = draw();
      if (what === "site") feature.site?.closed?.();
      else if (what === "window") feature.page?.gone?.();
      else quit();
      arrives();
      expect(await asked).toEqual({ status: "failed", reason: "closed" });
      expect(drawing.draw).not.toHaveBeenCalled();
    },
  );

  it("answers closed, not unknown, when the site goes and the load then fails", async () => {
    const { feature, loads, draw } = setUp();
    const asked = draw();
    feature.site?.closed?.();
    loads[0]?.reject(new Error("No file"));
    expect(await asked).toEqual({ status: "failed", reason: "closed" });
  });

  it("loads again at the next draw after a load that failed", async () => {
    const { loads, arrives, draw } = setUp();
    const both = [draw(), draw()];
    loads[0]?.reject(new Error("No file"));
    const unknown = { status: "failed", reason: "unknown" };
    expect(await Promise.all(both)).toEqual([unknown, unknown]);
    const next = draw();
    arrives();
    expect(await next).toEqual({ status: "drawn", html: "x" });
    expect(loads).toHaveLength(2);
  });

  it("reads the file the person chose, for the site it was asked for (C7, #2165)", async () => {
    const path = join(tempDir(), "card.tsx");
    writeFileSync(path, "card");
    let open = SESSION;
    const chooseFile = vi.fn(async (): Promise<string | undefined> => path);
    const load = vi.fn();
    const feature = componentViewFeature(
      {
        electron: { app: { getAppMetrics: () => [] } } as unknown as AppElectron,
        session: {
          staleReason: (id) => (id === open ? undefined : "stale-session"),
          projectId: () => "site",
        },
        window: () => undefined,
        trust: { trusted: async () => () => true },
        compiler: { compile: async (code) => ({ type: "component-compiled", code }) },
        mayStart: () => true,
        pageScript: path,
        reportCrash: vi.fn(),
        checkTried: vi.fn(),
        typeCheckProcess: { start: vi.fn(), onCrash: vi.fn() },
        chooseFile,
      },
      load,
    );
    const ipc = fakeIpc(APP_URL);
    feature.register?.(ipc.ipc, (url) => url === APP_URL);
    const choose = (session = SESSION) => ipc.invoke(componentsChannels.chooseFile, session);
    const stale = { status: "failed", reason: "stale-session" };

    expect(await choose()).toEqual({ status: "chosen", name: "card.tsx", source: "card" });
    chooseFile.mockResolvedValueOnce(undefined);
    expect(await choose()).toEqual({ status: "cancelled" });
    // Another site's page never opens the dialog.
    chooseFile.mockClear();
    expect(await choose("33333333-3333-4333-8333-333333333333")).toEqual(stale);
    expect(chooseFile).not.toHaveBeenCalled();
    // Another site opened while the dialog waited: the file isn't read for it.
    chooseFile.mockImplementationOnce(async () => {
      open = "another";
      return path;
    });
    expect(await choose()).toEqual(stale);
    open = SESSION;
    chooseFile.mockRejectedValueOnce(new Error("no dialog"));
    expect(await choose()).toEqual({ status: "failed", reason: "unknown" });
    // Choosing starts no compiler and no view.
    expect(load).not.toHaveBeenCalled();
  });
});
