import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { COMPONENT_CONTRACT } from "@webforge/model";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import { componentsChannels } from "../../shared/ipc/components.js";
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
    const feature = componentViewFeature({
      electron: { app: { getAppMetrics } } as unknown as AppElectron,
      session: {
        staleReason: (id) => (id === SESSION ? undefined : "stale-session"),
        projectId: () => "site",
      },
      trust: { trusted: async () => () => true },
      compiler: { compile: async (code) => ({ type: "component-compiled", code }) },
      mayStart: () => true,
      pageScript,
      reportCrash: vi.fn(),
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
      trust: { trusted: async () => () => true },
      compiler: { compile: async (code) => ({ type: "component-compiled", code }) },
      mayStart: () => true,
      pageScript,
      reportCrash: vi.fn(),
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
});
