import { describe, expect, it, vi } from "vitest";
import { APP_SERVICES, createWindowServices, EDITOR_AREAS, WINDOW_AREAS } from "../areas.js";
import { createWindowDialogs } from "../shell/window-dialogs.js";
import { createRecentList } from "../start/index.js";
import { START_AREAS } from "../start-areas.js";
import { registriesForTest, sessionWith } from "../testing/fixtures.js";
import { preloadApiWith } from "../testing/preload-api.js";
import { type Area, connectAreas, type EditorContext } from "./areas.js";
import {
  checkServices,
  createServices,
  defineService,
  provide,
  type ServiceUse,
} from "./services.js";
import { createSettingsRegistry } from "./settings-registry.js";
import { EDITOR_SERVICES } from "./window-services.js";

/** A context of the tests' own: a log, and the services. */
type Log = { readonly log: string[] } & ServiceUse;

/** An area of the tests' own, on their log. */
type LogArea = Area<Log, Log>;

const Year = defineService<number>("year");
const Label = defineService<string>("label");

/** Connects `areas` on `base` with services made for them alone, as the window makes its own. */
const connect = (areas: readonly LogArea[], base: Omit<Log, keyof ServiceUse>) =>
  connectAreas(areas, base, createServices(areas, base));

describe("connectAreas (2.20, B1)", () => {
  it("registers the areas in order, and removes them in the opposite order", () => {
    const log: string[] = [];
    const area = (id: string): LogArea => ({
      id,
      register: (ctx) => {
        ctx.log.push(`register ${id}`);
        return () => ctx.log.push(`remove ${id}`);
      },
    });

    const remove = connect([area("a"), area("b")], { log });
    remove();

    expect(log).toEqual(["register a", "register b", "remove b", "remove a"]);
  });
});

describe("connectAreas' services (#984)", () => {
  const provider: LogArea = {
    id: "provider",
    provides: [provide(Year, () => 2026)],
    register: () => () => undefined,
  };
  const user = (uses: LogArea["uses"] = [Year]): LogArea => ({
    id: "user",
    ...(uses === undefined ? {} : { uses }),
    register: ({ log, use }) => {
      log.push(`year ${use(Year)}`);
      return () => undefined;
    },
  });

  it("makes each service before any area registers, wherever its provider is listed", () => {
    const log: string[] = [];
    const labelled: LogArea = {
      id: "labelled",
      uses: [Year],
      provides: [provide(Label, ({ use }: Log) => `since ${use(Year)}`)],
      register: ({ log: lines, use }) => {
        lines.push(use(Label));
        return () => undefined;
      },
    };

    connect([user(), labelled, provider], { log });

    expect(log).toEqual(["year 2026", "since 2026"]);
  });

  it("fails before any area registers when no area provides a service used", () => {
    const log: string[] = [];

    expect(() => connect([user(), { ...provider, provides: [] }], { log })).toThrow(
      'user uses "year", which no area provides',
    );
    expect(log).toEqual([]);
  });

  it("fails when two areas provide the same service", () => {
    expect(() => connect([provider, { ...provider, id: "other" }], { log: [] })).toThrow(
      '"year" is provided by both provider and other',
    );
  });

  it("fails when services use each other in a cycle", () => {
    const year: LogArea = {
      id: "year",
      uses: [Label],
      provides: [provide(Year, ({ use }: Log) => use(Label).length)],
      register: () => () => undefined,
    };
    const label: LogArea = {
      id: "label",
      uses: [Year],
      provides: [provide(Label, ({ use }: Log) => String(use(Year)))],
      register: () => () => undefined,
    };

    expect(() => connect([year, label], { log: [] })).toThrow(/cycle: year → label → year/);
  });

  it("gives an area only the services it lists", () => {
    expect(() => connect([provider, user([])], { log: [] })).toThrow(
      'user uses "year" without listing it in its uses',
    );
  });
  it("makes one set for two lists, each registering with its own context (#2006)", () => {
    const window: string[] = [];
    const editor: string[] = [];
    const labelled: LogArea = {
      id: "labelled",
      uses: [Year],
      provides: [provide(Label, ({ use }: Log) => `since ${use(Year)}`)],
      register: () => () => undefined,
    };
    const reader: LogArea = {
      id: "reader",
      uses: [Label],
      register: ({ log, use }) => {
        log.push(use(Label));
        return () => undefined;
      },
    };
    const services = createServices([provider, labelled, reader], { log: [] });

    connectAreas([provider], { log: window }, services);
    connectAreas([reader, labelled], { log: editor }, services);

    expect(editor).toEqual(["since 2026"]);
    // The composition root reads what it lists, as App and Editor do.
    expect(services.forArea({ id: "root", uses: [Label] })(Label)).toBe("since 2026");
    expect(() => services.forArea({ id: "root" })(Label)).toThrow(/root uses "label"/);
  });

  it("fails before any area of a list registers on a service the set doesn't hold (#2006)", () => {
    const log: string[] = [];
    const services = createServices([provider], { log: [] });
    const first: LogArea = {
      id: "first",
      register: ({ log: lines }) => {
        lines.push("first");
        return () => undefined;
      },
    };

    expect(() => connectAreas([first, user([Label])], { log }, services)).toThrow(
      'user uses "label", which no area provides',
    );
    expect(() => connectAreas([first, { ...provider, id: "other" }], { log }, services)).toThrow(
      /other provides "year", but the services weren't made with it/,
    );
    expect(log).toEqual([]);
  });

  it("makes an editor area's service from the window's context, with no canvas engine", () => {
    // Only has to compile, or not: a service can't reach the engine, which comes and goes.
    const Engine = defineService<unknown>("engine");
    const engineMaker: Area<EditorContext> = {
      id: "engineMaker",
      provides: [
        // @ts-expect-error: a service is made from the window's context, which has no engine.
        provide(Engine, ({ engine }: EditorContext) => engine),
        // @ts-expect-error: unannotated, the window's context has no `engine` to take.
        provide(Engine, ({ engine }) => engine),
      ],
      register: () => () => undefined,
    };
    expect(engineMaker.provides).toHaveLength(2);
  });
});

describe("the composition root (2.20, B1)", () => {
  it("provides every service an area of either list uses, once (#984, #2006)", () => {
    expect(() =>
      checkServices([...WINDOW_AREAS, ...EDITOR_AREAS, APP_SERVICES, EDITOR_SERVICES]),
    ).not.toThrow();
  });

  it("makes the window's services without calling main or subscribing to the document or the view (#2006)", () => {
    // Making one has no side effect (StrictMode makes them twice): an area does that as it registers.
    const calls: ReturnType<typeof vi.fn>[] = [];
    const api = preloadApiWith({}, () => {
      const call = vi.fn();
      calls.push(call);
      return call;
    });
    const session = sessionWith();
    const listened = [
      vi.spyOn(session.history.document, "subscribe"),
      vi.spyOn(session.ui, "subscribe"),
    ];

    createWindowServices({
      ...registriesForTest(),
      api,
      session,
      settings: createSettingsRegistry(),
      info: { name: "Webforge", version: "0.0.0" },
      siteOpen: true,
      recentSites: createRecentList(api.project, "The list couldn't be read."),
      openSite: session.history.document,
      startOver: () => undefined,
      siteUiState: undefined,
      windowDialogs: createWindowDialogs(),
    });

    expect(calls.filter((call) => call.mock.calls.length > 0)).toEqual([]);
    expect(listened.map((spy) => spy.mock.calls.length)).toEqual([0, 0]);
  });

  it("registers the start screen's areas in the editor's window's order, as the command box lists them (#2008)", () => {
    const window = WINDOW_AREAS.map((area) => area.id);
    const start = START_AREAS.map((area) => area.id);

    expect(window.filter((id) => start.includes(id))).toEqual(start);
  });

  it("names each area once", () => {
    const ids = [...EDITOR_AREAS, ...WINDOW_AREAS].map((area) => area.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it("registers the Edit menu's commands in their order: Cut first, Select similar last", () => {
    // The Edit menu lists commands as they register (1.25, 1.37, 1.29, 1.30).
    const ids = EDITOR_AREAS.map((area) => area.id);

    expect(ids.indexOf("clipboardCommands")).toBeLessThan(ids.indexOf("styleCommands"));
    expect(ids.indexOf("styleCommands")).toBeLessThan(ids.indexOf("canvasCommands"));
    expect(ids.indexOf("canvasCommands")).toBeLessThan(ids.indexOf("sharedSectionCommands"));
    expect(ids.indexOf("sharedSectionCommands")).toBeLessThan(ids.indexOf("elementCommands"));
  });
});
