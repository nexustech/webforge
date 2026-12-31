import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  COMPONENT_VIEW_SCHEME,
  type DrawAnswer,
  READ_FAILURES,
  type ReadAnswer,
  type TryAnswer,
  VIEW_ANSWER_MAX,
  VIEW_CLOCK_MAX,
  VIEW_ERROR_MAX,
  VIEW_FAILURES,
  VIEW_LOADER,
  VIEW_MISSING_MAX,
  VIEW_NAME_MAX,
  VIEW_PATHS,
  type ViewAnswer,
  type ViewJob,
} from "../../shared/component-view-protocol.js";
import { bodyOf } from "../body-of.js";
import type { OpenView } from "./view-window.js";

/** How often a view is looked at. Time is counted in these, never by the clock. */
const TICK_MS = 250;

/** How long a view may take to start and ask for its first job, on a slow, busy computer. */
const START_MS = 15_000;

/** How long a view may take, after an answer, to ask for the next job. */
const QUIET_MS = 3_000;

/** How often a view's memory is read while it has nothing to draw. */
const REST_READING_MS = 1_000;

/** The most memory a view may take, and the most main may grow by while there is one. */
const MEMORY_MAX = 512 * 1024 * 1024;

/** The most a view may ask main for from one job to the next: a draw asks for three things. */
const REQUESTS_MAX = 20;

/**
 * Why a view was ended:
 * - `start`: it never asked for a job. No component's code has run in it.
 * - `timeout`, `crash`, `memory`: what its components did, the one being drawn or another.
 * - `broken`: it stopped asking for jobs, asked or answered as its page never does, or closed.
 * - `main-memory`: main grew too much while it was open. It may not be the view's doing.
 * - `ended`: main had no more use for it.
 */
export type ViewEnd = "start" | "timeout" | "crash" | "memory" | "broken" | "main-memory" | "ended";

/**
 * The ends that are its components' doing. Not `main-memory`: main's own work grows it too, a long
 * import of pictures or a day's editing.
 */
export const COMPONENTS_DOING = [
  "timeout",
  "crash",
  "memory",
  "broken",
] as const satisfies ViewEnd[];

type Lost = { readonly status: "lost"; readonly end: ViewEnd };

/** What came of a draw: the page's answer, or why its view went before there was one. */
export type DrawOutcome = DrawAnswer | Lost;

/** What came of reading what a component says of itself, as {@link DrawOutcome} is. */
export type ReadOutcome = ReadAnswer | Lost;

/** What came of trying a component for its check, as {@link DrawOutcome} is. */
export type TryOutcome = TryAnswer | Lost;

/** A component to read: its compiled code, by its source's SHA-256. */
type ReadJob = Pick<ViewJob, "module"> & { readonly code: string };

/** A component to draw, and its values. */
export type DrawJob = ReadJob & {
  readonly values: Readonly<Record<string, unknown>>;
};

/** A job with what the page is to do with it. */
type GivenJob =
  | ({ readonly kind: "read" } & ReadJob)
  | ({ readonly kind: "draw" | "try" } & DrawJob);

/** The memory of a view's process and of main, in bytes; undefined for a process not listed. */
export type MemoryReading = {
  readonly view: number | undefined;
  readonly main: number | undefined;
};

/** What a view is made with. */
export type ComponentViewDeps = {
  readonly open: OpenView;
  /** The page's script, as it's built. */
  readonly script: () => Promise<string>;
  readonly memory: (processId: number | undefined) => MemoryReading;
  /** Its process went before any component's code had run in it: a crash of Webforge's own. */
  readonly onStartCrash: (exitCode: number) => void;
};

/** One hidden view; see {@link createComponentView}. */
export type ComponentView = {
  /** Draws `job`, within `withinMs` of the page taking it. One at a time. Never rejects. */
  draw(job: DrawJob, withinMs: number): Promise<DrawOutcome>;
  /** Runs `job`'s code for what the component says of itself, as {@link draw} does, and draws nothing. */
  read(job: ReadJob, withinMs: number): Promise<ReadOutcome>;
  /** Draws `job` as {@link draw} does, for its check: it says what the code threw, or got wrong. */
  tryOut(job: DrawJob, withinMs: number): Promise<TryOutcome>;
  /** Ends it, whatever it's doing. */
  end(): void;
  /** Why it was ended, once it has been. */
  ended(): ViewEnd | undefined;
};

const clockSchema = z.array(z.int().positive()).max(VIEW_CLOCK_MAX).optional();

const answerSchema: z.ZodType<ViewAnswer> = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("drawn"), html: z.string(), descriptor: z.unknown() }),
  z.strictObject({ status: z.literal("failed"), reason: z.enum(VIEW_FAILURES) }),
  z.strictObject({ status: z.literal("read"), descriptor: z.unknown() }),
  z.strictObject({
    status: z.literal("unread"),
    reason: z.enum(READ_FAILURES),
    details: z.string().max(VIEW_ERROR_MAX).optional(),
    line: z.int().positive().optional(),
  }),
  z.strictObject({
    status: z.literal("tried"),
    html: z.string(),
    missing: z
      .array(
        z.strictObject({
          what: z.enum(["field", "option", "needed"]),
          name: z.string().max(VIEW_NAME_MAX),
          of: z.string().max(VIEW_NAME_MAX).optional(),
        }),
      )
      .max(VIEW_MISSING_MAX),
    clock: clockSchema,
  }),
  z.strictObject({
    status: z.literal("untried"),
    reason: z.enum(VIEW_FAILURES),
    details: z.string().max(VIEW_ERROR_MAX).optional(),
    line: z.int().positive().optional(),
    clock: clockSchema,
  }),
]);

const isDrawAnswer = (answer: ViewAnswer): answer is DrawAnswer =>
  answer.status === "drawn" || answer.status === "failed";
const isReadAnswer = (answer: ViewAnswer): answer is ReadAnswer =>
  answer.status === "read" || answer.status === "unread";
const isTryAnswer = (answer: ViewAnswer): answer is TryAnswer =>
  answer.status === "tried" || answer.status === "untried";

const PAGE = `<!doctype html><meta charset="utf-8"><title></title><script src="${VIEW_PATHS.script}"></script>`;

const answered = (body: string, type: string) =>
  new Response(body, { headers: { "content-type": `${type}; charset=utf-8` } });

const refused = () => new Response(null, { status: 404 });

/** `code` as the page runs it. On lines of its own, as it may end in a comment. */
const wrapped = (code: string) =>
  `window.${VIEW_LOADER}(function (module, exports, require) {${code}\n});`;

/** `request`'s body as an answer, or undefined when it's too long, or isn't one. */
async function answerOf(request: Request): Promise<ViewAnswer | undefined> {
  const body = await bodyOf(request, VIEW_ANSWER_MAX);
  if (body === "too-large") return undefined;
  try {
    return answerSchema.safeParse(JSON.parse(Buffer.from(body).toString("utf8"))).data;
  } catch {
    return undefined;
  }
}

/** Counts views, for each one's own address. */
let views = 0;

/**
 * A hidden view (6.23, ADR 0028 points 2 and 3): one window whose page draws a site's own
 * components, and main's hold on it. Its page asks for each job and posts the answer; every request
 * comes here, and none is believed: only the job under way counts, once.
 *
 * A component can hang the page, crash it, fill its memory or break its script, and nothing on the
 * page can stop that, so main watches it from outside and ends it. Which component did it isn't
 * known here: it says why the view went, and its client decides.
 *
 * **Time is counted in ticks of main's own**: a computer that slept, or a main process too busy to
 * look, uses up none of a component's time.
 */
export function createComponentView(deps: ComponentViewDeps): ComponentView {
  views += 1;
  const origin = `${COMPONENT_VIEW_SCHEME}://view-${views}`;
  let end: ViewEnd | undefined;
  /** What the page is doing, and for how many ticks. */
  let doing: "starting" | "waiting" | "drawing" | "answered" = "starting";
  let ticks = 0;
  let requests = 0;
  /** The page's own ask for a job, held until there is one. */
  let giveNext: ((response: Response) => void) | undefined;
  /** The job under way, from when it's asked for. */
  let current:
    | {
        readonly job: GivenJob;
        readonly id: string;
        readonly withinMs: number;
        /** Takes the page's answer, unless it isn't one to this kind of job. */
        readonly answer: (answer: ViewAnswer) => boolean;
        readonly lose: (end: ViewEnd) => void;
      }
    | undefined;

  const now = (next: typeof doing) => {
    doing = next;
    ticks = 0;
  };

  const lose = (why: ViewEnd) => {
    if (end !== undefined) return;
    end = why;
    clearInterval(watch);
    window?.destroy();
    giveNext?.(refused());
    current?.lose(why);
    current = undefined;
  };

  /** Gives the page the job under way, once both are there. */
  const give = () => {
    if (giveNext === undefined || current === undefined || doing !== "waiting") return;
    const { id, job } = current;
    const { code: _, ...given } = job;
    const message: ViewJob = { id, ...given };
    requests = 0;
    now("drawing");
    giveNext(answered(JSON.stringify(message), "application/json"));
    giveNext = undefined;
  };

  /** The page's ask for its next job. */
  const next = async (): Promise<Response> => {
    // Its page asks once it has started, and once for each answer.
    if (doing !== "starting" && doing !== "answered") {
      lose("broken");
      return refused();
    }
    now("waiting");
    return new Promise((resolve) => {
      giveNext = resolve;
      give();
    });
  };

  /** The page's answer to the job `id`. */
  const result = async (id: string, request: Request): Promise<Response> => {
    const drawn = current;
    if (drawn === undefined || doing !== "drawing" || id !== drawn.id) return refused();
    const answer = await answerOf(request);
    // It may have run out of time while its answer was read, or given another meanwhile.
    if (current !== drawn) return refused();
    if (answer === undefined || !drawn.answer(answer)) {
      lose("broken");
      return refused();
    }
    current = undefined;
    now("answered");
    return new Response(null, { status: 204 });
  };

  const respond = async (request: Request): Promise<Response> => {
    if (end !== undefined) return refused();
    requests += 1;
    if (requests > REQUESTS_MAX) {
      lose("broken");
      return refused();
    }
    const path = request.url.slice(origin.length);
    if (request.method === "POST" && path.startsWith(VIEW_PATHS.result)) {
      return result(path.slice(VIEW_PATHS.result.length), request);
    }
    if (request.method !== "GET") return refused();
    if (path === VIEW_PATHS.next) return next();
    if (path === VIEW_PATHS.page) return answered(PAGE, "text/html");
    if (path === VIEW_PATHS.script) return answered(await deps.script(), "text/javascript");
    // Only the code of the component being drawn.
    if (current !== undefined && path === `${VIEW_PATHS.module}${current.job.module}.js`) {
      return answered(wrapped(current.job.code), "text/javascript");
    }
    return refused();
  };

  let mainAtStart: number | undefined;
  const readMemory = () => {
    const { view, main } = deps.memory(window?.processId());
    mainAtStart ??= main;
    if (view !== undefined && view > MEMORY_MAX) lose("memory");
    else if (main !== undefined && mainAtStart !== undefined && main - mainAtStart > MEMORY_MAX) {
      lose("main-memory");
    }
  };

  /** How long the page may do what it's doing, and why it's lost past that. */
  const limit = (): readonly [ms: number, why: ViewEnd] | undefined => {
    if (doing === "starting") return [START_MS, "start"];
    if (doing === "answered") return [QUIET_MS, "broken"];
    if (doing === "drawing" && current !== undefined) return [current.withinMs, "timeout"];
    return undefined;
  };

  /** Ticks since the memory was last read: not `ticks`, which each draw starts again. */
  let unread = 0;
  const watch = setInterval(() => {
    ticks += 1;
    unread += 1;
    const spent = ticks * TICK_MS;
    // No component's code has run in it before its first job.
    if (doing !== "starting" && (doing === "drawing" || unread * TICK_MS >= REST_READING_MS)) {
      unread = 0;
      readMemory();
    }
    const [ms, why] = limit() ?? [];
    if (ms !== undefined && why !== undefined && spent >= ms) lose(why);
  }, TICK_MS);

  mainAtStart = deps.memory(undefined).main;
  const window = deps.open(origin, respond);
  window?.onGone((exitCode) => {
    if (end !== undefined) return;
    const starting = doing === "starting";
    if (exitCode === undefined) return lose(starting ? "start" : "broken");
    lose(starting ? "start" : "crash");
    if (starting) deps.onStartCrash(exitCode);
  });
  // As many views as there can be are open.
  if (window === undefined) lose("start");

  /** Gives the page `job`, once it's free; `isIts` says which answers are to that kind of job. */
  const ask = <A extends ViewAnswer>(
    job: GivenJob,
    withinMs: number,
    isIts: (answer: ViewAnswer) => answer is A,
  ): Promise<A | Lost> =>
    new Promise((settle) => {
      if (end !== undefined) {
        settle({ status: "lost", end });
        return;
      }
      current = {
        job,
        id: randomUUID(),
        withinMs,
        answer: (answer) => {
          if (!isIts(answer)) return false;
          settle(answer);
          return true;
        },
        lose: (why) => settle({ status: "lost", end: why }),
      };
      give();
    });

  return {
    draw: ({ module, code, values }, withinMs) =>
      ask({ kind: "draw", module, code, values }, withinMs, isDrawAnswer),
    tryOut: ({ module, code, values }, withinMs) =>
      ask({ kind: "try", module, code, values }, withinMs, isTryAnswer),
    read: ({ module, code }, withinMs) =>
      ask({ kind: "read", module, code }, withinMs, isReadAnswer),
    end: () => lose("ended"),
    ended: () => end,
  };
}
