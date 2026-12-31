import {
  Carousel,
  CarouselButton,
  defineCustomComponent,
  Link,
  Picture,
  RichText,
  Slide,
  Tab,
  Tabs,
} from "@webforge/component";
import { type Missing, readComponent, watchedHelpers } from "@webforge/component/host";
import * as react from "react";
import * as jsxRuntime from "react/jsx-runtime";
// By name: the build is for a sandboxed page, and the package's own choice would be Node's.
import { renderToStaticMarkup } from "react-dom/server.browser";
import {
  type DrawAnswer,
  type ReadAnswer,
  type TryAnswer,
  VIEW_ANSWER_MAX,
  VIEW_CLOCK_MAX,
  VIEW_ERROR_MAX,
  VIEW_LOADER,
  VIEW_MISSING_MAX,
  VIEW_NAME_MAX,
  VIEW_PATHS,
  type ViewAnswer,
  type ViewJob,
} from "../shared/component-view-protocol.js";
import { watchClock } from "./watched-clock.js";

// The hidden view's page (6.23, ADR 0028 point 2): it asks main for a job, draws the component to
// HTML and posts that back, one after another. It runs beside code someone else may have written,
// so nothing here is a limit on that code: those are main's (`main/component-view/`), and what a
// component breaks on this page costs only drawings.

/** A component's compiled module, as main wraps it. */
type ModuleBody = (
  module: { exports: Readonly<Record<string, unknown>> },
  exports: Readonly<Record<string, unknown>>,
  require: (name: string) => unknown,
) => void;

/** What `@webforge/component` is to a component: all it offers, which its type holds this to. */
const contract = {
  Carousel,
  CarouselButton,
  defineCustomComponent,
  Link,
  Picture,
  RichText,
  Slide,
  Tab,
  Tabs,
} satisfies typeof import("@webforge/component");

/** All a component can `require`. */
const MODULES: ReadonlyMap<string, unknown> = new Map<string, unknown>([
  ["react", react],
  ["react/jsx-runtime", jsxRuntime],
  ["@webforge/component", contract],
]);

/** What a component can't use: this page's own copies are kept in {@link startView}. */
const TAKEN_OFF_THE_PAGE: readonly (readonly [owner: string, name: string])[] = [
  // Whatever sends main a body: Chromium holds all of it in main before main can refuse it.
  ["window", "fetch"],
  ["window", "fetchLater"],
  ["window", "XMLHttpRequest"],
  ["Navigator", "sendBeacon"],
  // Whatever makes a blob, which is kept in main's memory and not this page's.
  ["window", "Blob"],
  ["window", "File"],
  ["window", "MediaRecorder"],
  ["Response", "blob"],
  ["Response", "formData"],
  ["Request", "blob"],
  ["Request", "formData"],
  ["HTMLCanvasElement", "toBlob"],
  ["OffscreenCanvas", "convertToBlob"],
  // The graphics card, which no drawing to HTML needs.
  ["Navigator", "gpu"],
];

/** Takes {@link TAKEN_OFF_THE_PAGE} off `scope`, before any component's code has loaded. */
function takeOff(scope: Window): void {
  const names = scope as unknown as Record<string, { readonly prototype: object } | undefined>;
  for (const [owner, name] of TAKEN_OFF_THE_PAGE) {
    const from = owner === "window" ? scope : names[owner]?.prototype;
    if (from !== undefined) Reflect.deleteProperty(from, name);
  }
}

/**
 * Starts the page: it takes jobs until main ends the view. What it needs once a component has run
 * it takes first, so a component that replaces one breaks nothing here (S44).
 */
export function startView(scope: Window & typeof globalThis): void {
  const { document } = scope;
  const ask = scope.fetch.bind(scope);
  const { parse, stringify } = scope.JSON;
  const { apply } = scope.Reflect;
  const readText = scope.Response.prototype.text;
  const encoder = new scope.TextEncoder();
  const encode = encoder.encode.bind(encoder);
  takeOff(scope);

  const loaded = new Map<string, ReturnType<typeof readComponent>>();
  let arrived: ModuleBody | undefined;
  Object.defineProperty(scope, VIEW_LOADER, {
    value: (body: ModuleBody) => {
      arrived = body;
    },
  });

  /** Who hears of a name that isn't there, while a component is tried. */
  let note: (missing: Missing) => void = () => undefined;
  const watched = new Map(MODULES).set(
    "@webforge/component",
    watchedHelpers(contract, (missing) => note(missing)),
  );

  /** The line of `module`'s own code that `error` came from, where its stack has one. */
  const lineIn = (error: { stack?: unknown }, module: string): number | undefined =>
    Number(new RegExp(`${module}\\.js:(\\d+)`).exec(String(error.stack))?.[1]) || undefined;

  /**
   * The lines each component that's checked asked for the date or the time on, as its file loaded or
   * as it was drawn, kept here as it loads only once; empty when no line is known.
   */
  const clocks = new Map<string, Set<number>>();
  let checking: string | undefined;
  const askedForNow = () => {
    if (checking === undefined) return;
    const lines = clocks.get(checking) ?? new Set();
    clocks.set(checking, lines);
    const line = lineIn(new Error(), checking);
    if (line !== undefined && lines.size < VIEW_CLOCK_MAX) lines.add(line);
  };

  /** What a try of `module` says of the clock, whether it drew or threw. */
  const clockOf = (module: string): Pick<TryAnswer, "clock"> => {
    const lines = clocks.get(module);
    return lines === undefined ? {} : { clock: [...lines] };
  };

  /**
   * Loads and runs the component's code: what it is, or undefined for something else. A check's
   * view only reads and tries, so the first job a component has says which helpers it gets.
   */
  const load = async (module: string, modules = MODULES) => {
    if (loaded.has(module)) return loaded.get(module);
    arrived = undefined;
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = `${VIEW_PATHS.module}${module}.js`;
      script.onload = () => resolve();
      script.onerror = reject;
      document.head.append(script);
    });
    const body = arrived as ModuleBody | undefined;
    if (body === undefined) throw new Error("The code didn't arrive");
    const made = { exports: {} as Readonly<Record<string, unknown>> };
    body(made, made.exports, (name) => {
      if (!modules.has(name)) throw new Error("A component can't load this");
      return modules.get(name);
    });
    const component = readComponent(made.exports.default);
    loaded.set(module, component);
    return component;
  };

  /** {@link load}, for a check: with what's worth warning of watched, before any of its code runs. */
  const loadToCheck = (module: string) => {
    if (checking === undefined) watchClock(scope, askedForNow);
    checking = module;
    return load(module, watched);
  };

  /** What an error `module`'s own code threw says, and the line it threw it on. */
  const errorOf = (error: unknown, module: string) => {
    try {
      const { message, stack } = error as { message?: unknown; stack?: unknown };
      const line = lineIn({ stack }, module);
      return {
        details: String(message ?? error).slice(0, VIEW_ERROR_MAX),
        ...(line === undefined ? {} : { line }),
      };
    } catch {
      // Something that can't even be read as an error.
      return {};
    }
  };

  /** Runs the component's code for what it says of itself, and draws nothing. */
  const read = async (module: string): Promise<ReadAnswer> => {
    try {
      const component = await loadToCheck(module);
      return component === undefined
        ? { status: "unread", reason: "not-a-component" }
        : { status: "read", descriptor: component.descriptor };
    } catch (error) {
      return arrived === undefined
        ? { status: "unread", reason: "load" }
        : { status: "unread", reason: "threw", ...errorOf(error, module) };
    }
  };

  const draw = async (
    module: string,
    values: Readonly<Record<string, unknown>>,
  ): Promise<DrawAnswer> => {
    let component: ReturnType<typeof readComponent>;
    try {
      component = await load(module);
    } catch {
      return { status: "failed", reason: "load" };
    }
    if (component === undefined) return { status: "failed", reason: "not-a-component" };
    try {
      const html = renderToStaticMarkup(component.draw(values));
      return { status: "drawn", html, descriptor: component.descriptor };
    } catch {
      // Why isn't said: an error's text may hold the site's content.
      return { status: "failed", reason: "threw" };
    }
  };

  /** Draws it for its check: as the canvas would, then once more only to watch what it reads. */
  const tryOut = async (
    module: string,
    values: Readonly<Record<string, unknown>>,
  ): Promise<TryAnswer> => {
    const untried = (reason: "load" | "not-a-component") =>
      ({ status: "untried", reason }) satisfies TryAnswer;
    let component: ReturnType<typeof readComponent>;
    try {
      component = await loadToCheck(module);
    } catch {
      return untried("load");
    }
    if (component === undefined) return untried("not-a-component");
    const missing = new Map<string, Extract<TryAnswer, { status: "tried" }>["missing"][number]>();
    note = (found) => {
      if (missing.size === VIEW_MISSING_MAX) return;
      const name = found.name.slice(0, VIEW_NAME_MAX);
      missing.set(`${found.what} ${found.of} ${name}`, { ...found, name });
    };
    try {
      const html = renderToStaticMarkup(component.draw(values));
      try {
        renderToStaticMarkup(component.drawWatched(values, note));
      } catch {
        // What it's watched with isn't quite the values: only the first draw says it fails.
      }
      return { status: "tried", html, missing: [...missing.values()], ...clockOf(module) };
    } catch (error) {
      return {
        status: "untried",
        reason: "threw",
        ...errorOf(error, module),
        ...clockOf(module),
      };
    } finally {
      note = () => undefined;
    }
  };

  /** `answer` as it's posted, or why it can't be. */
  const written = (answer: ViewAnswer) => {
    const asIts = (reason: "not-a-component" | "too-large"): ViewAnswer => {
      if (answer.status === "read" || answer.status === "unread") {
        return { status: "unread", reason: reason === "too-large" ? reason : "not-json" };
      }
      const isTry = answer.status === "tried" || answer.status === "untried";
      return { status: isTry ? "untried" : "failed", reason };
    };
    const failed = (reason: "not-a-component" | "too-large") => encode(stringify(asIts(reason)));
    try {
      const body = encode(stringify(answer));
      return body.byteLength > VIEW_ANSWER_MAX ? failed("too-large") : body;
    } catch {
      // What it says of itself has no JSON: a field that holds itself.
      return failed("not-a-component");
    }
  };

  const answer = (job: ViewJob): Promise<ViewAnswer> => {
    if (job.kind === "read") return read(job.module);
    return job.kind === "try" ? tryOut(job.module, job.values) : draw(job.module, job.values);
  };

  const work = async () => {
    for (;;) {
      const response = await ask(VIEW_PATHS.next);
      const job = parse(await apply(readText, response, [])) as ViewJob;
      await ask(`${VIEW_PATHS.result}${job.id}`, {
        method: "POST",
        body: written(await answer(job)),
      });
    }
  };
  // It ends as main ends the view, or as something broke the page: main hears nothing more from it.
  void work().catch(() => undefined);
}
