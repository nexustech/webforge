import { randomInt } from "node:crypto";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { t } from "@webforge/i18n/main";
import { isMainTool, type MainToolName } from "../../shared/ai-tools.js";
import {
  type AiRequest,
  type AiResponse,
  ASSISTANT_APP_ID,
  UNLISTED_APP_ID,
} from "../../shared/ipc/ai.js";
import type { AiAppsNotice } from "../../shared/ipc/mcp.js";
import { logFailure } from "../log.js";
import { createSaveOnce } from "../save-once.js";
import type { SiteBriefs } from "../site/site-brief.js";
import { recordUsage } from "../usage/usage.js";
import type { AiApps, AppKind, PairedApp, Pairing } from "./ai-apps.js";
import type { AiBridge } from "./ai-ipc.js";
import { createAppLimits } from "./mcp-limits.js";
import type { McpListener, McpListenerOptions } from "./mcp-listener.js";
import type { AssistantRequests, McpApp, McpAsk, McpServerInfo } from "./mcp-server.js";

/** The ephemeral range a port is drawn from (ADR 0021). */
const EPHEMERAL = { from: 49152, to: 65535 } as const;

/** How many ports to try when the remembered one is taken. */
const PORT_TRIES = 5;

/** What AI apps shows of the server. */
export type McpServiceStatus = {
  readonly enabled: boolean;
  /** The port it listens on, while it does. */
  readonly port: number | null;
  /**
   * The remembered port was taken, and the server listens on a new one: every app has to be
   * added again with the new address (ADR 0021), and those that connect directly were removed
   * (S27). Kept until the person has seen it.
   */
  readonly moved: boolean;
  /** The apps' file is damaged (#3165): none is listed. Kept until the person has seen it. */
  readonly lost: boolean;
  /** The ids of the apps with a connection now. */
  readonly connected: readonly string[];
  /** The ids of the apps working without asking on the site open now (UA-9, #2659). */
  readonly unasked: ReadonlySet<string>;
};

/** The MCP server as Webforge runs it (4.9, ADR 0021). */
export type McpService = {
  /** Starts listening if *AI apps* is on: as Webforge starts. */
  start(): Promise<void>;
  /** Turns *AI apps* on or off: listening, or not, at once. */
  setEnabled(enabled: boolean): Promise<void>;
  /** Pairs an app (*Add AI app*): Claude Desktop through its extension, or another directly. */
  add(name: string, kind: AppKind): Promise<Pairing>;
  /** The person has seen `what`, that the port moved or the list was lost: it's not said again. */
  seen(what: AiAppsNotice): Promise<void>;
  /** Removes an app, ending its connections at once. */
  remove(id: string): Promise<void>;
  /**
   * Lets app `id` work without asking on site `projectId`, or no longer (UA-9, #2659): on until
   * the person unticks it, across closing the site and restarting Webforge; removing the app ends
   * it. Kept in AI apps' own file, never with the site. Rejects if it couldn't be saved, and then
   * nothing changed.
   */
  setUnasked(id: string, projectId: string, on: boolean): Promise<void>;
  list(): Promise<readonly PairedApp[]>;
  /** The server proof of paired app `id`, which its Claude Desktop extension holds; or `null`. */
  proofOf(id: string): Promise<string | null>;
  status(): Promise<McpServiceStatus>;
  /**
   * Connects the in-app assistant to the tool layer (6.9b, ADR 0026 §1): an MCP client on the SDK's
   * in-memory transport, through the same limits and window as AI apps, with *AI apps* on or off.
   * `beforeCommand` runs before each of its commands, other than a plan, which asks the person and
   * saves its own version: the assistant's safety version, once a conversation. `requests` is what
   * each of its requests carries besides a tool's input.
   */
  connectAssistant(
    beforeCommand: () => Promise<void>,
    requests: AssistantRequests,
  ): Promise<AssistantConnection>;
  /** Stops listening: Webforge is quitting. */
  close(): Promise<void>;
};

/** The assistant's connection to the tool layer: its MCP client, until closed. */
type AssistantConnection = { readonly client: Client; close(): Promise<void> };

/** What {@link createMcpService} works with; the listener and the port drawn are fakes in tests. */
export type McpServiceOptions = {
  readonly apps: AiApps;
  readonly ask: AiBridge["ask"];
  /**
   * Gives up on an app's command waiting for the window, by the app's id: its question closes,
   * unanswered (5.34). For an app that cancels its request, or disconnects.
   */
  readonly cancel?: AiBridge["cancel"] | undefined;
  /** What became of an app's change that answered `waiting` (#1364), as the bridge keeps it. */
  readonly changeStatus: AiBridge["changeStatus"];
  readonly info: McpServerInfo;
  /**
   * Saves an automatic version named `name` of the site opened as `opening`, after the window's
   * last edits (reason `before-site-wide`): the one taken before an app's first change in each
   * opening of the site (S20, S26), and none once another has begun. Version History's own (4.6a).
   */
  readonly saveVersionBefore: (opening: string, name: string) => Promise<"saved" | "failed">;
  /** The opening of the site open now (its session id), or undefined while none is. */
  readonly opening: () => string | undefined;
  /**
   * The project id of the site open now, or undefined while none is: which site an app works
   * without asking on (UA-9). The same site keeps it across openings; a copy made from its package
   * or ZIP has its own.
   */
  readonly projectId: () => string | undefined;
  /** AI apps' briefs (4.12a), which main answers itself: no site need be open. */
  readonly briefs: Pick<SiteBriefs, "ask" | "choices" | "status">;
  readonly listen?: (options: McpListenerOptions) => Promise<McpListener>;
  readonly drawPort?: () => number;
};

/** What main answers its own tools from: the briefs (4.12a), and the bridge's changes (#1364). */
export type MainAnswers = Pick<McpServiceOptions, "briefs" | "changeStatus">;

/** What main answers each of its own tools with (4.12a): a tool without one fails typecheck (#978). */
type MainToolHandlers = {
  readonly [name in MainToolName]: (
    main: MainAnswers,
    request: AiRequest,
    app: string,
    signal: AbortSignal | undefined,
  ) => AiResponse | Promise<AiResponse>;
};

const MAIN_TOOL_HANDLERS: MainToolHandlers = {
  siteChoices: ({ briefs }) => briefs.choices(),
  createSiteFromBrief: ({ briefs }, request, app, signal) => briefs.ask(request.input, app, signal),
  briefStatus: ({ briefs }, request, app) => briefs.status(request.input, app),
  changeStatus: ({ changeStatus }, request, app) => changeStatus(request.input, app),
};

/**
 * Main's answer to `request` from paired app `app`, by the tool's name: a name that isn't one of
 * `MAIN_TOOLS` is refused, never taken for a brief (#978).
 */
export async function answerMainTool(
  main: MainAnswers,
  request: AiRequest,
  app: string,
  signal?: AbortSignal,
): Promise<AiResponse> {
  if (!isMainTool(request.name)) return { status: "invalid", message: "There is no such tool." };
  return MAIN_TOOL_HANDLERS[request.name](main, request, app, signal);
}

/**
 * Whether `error` says the port can't be had: in use, or (on Windows, where Hyper-V, WSL or Docker
 * reserve blocks of ports) not allowed (5.6). Either way another port is drawn.
 */
const taken = (error: unknown) => {
  const code =
    typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  return code === "EADDRINUSE" || code === "EACCES";
};

/**
 * The MCP server's lifecycle (ADR 0021): it listens whenever *AI apps* is on and Webforge runs,
 * whether or not a site is open (the tools answer that none is), so its port is never left free for
 * another program to take for long. The port is drawn once from the ephemeral range and
 * remembered, as the apps' configs hold it; only when it's taken is another drawn.
 */
export function createMcpService(options: McpServiceOptions): McpService {
  const { apps } = options;
  const drawPort = options.drawPort ?? (() => randomInt(EPHEMERAL.from, EPHEMERAL.to + 1));
  const limits = createAppLimits(options.ask);

  /**
   * Main's own tools (4.12a), for `app`: a brief, its status, and what it chooses from; and what
   * became of a change that answered `waiting` (#1364).
   */
  const mainTool =
    (app: McpApp, signal: AbortSignal | undefined) =>
    async (request: AiRequest): Promise<AiResponse> =>
      answerMainTool(options, request, app.id, signal);
  let listener: McpListener | null = null;
  /**
   * The version "Before ‹app›'s changes" saved, or being saved, for each app in each opening of
   * the site, by `<app id> <session id>`: one an app's reconnections can't add to (S26).
   */
  const firstVersions = createSaveOnce<boolean>((saved) => !saved);

  /**
   * `app`'s requests in one connection: before its first command in this opening of the site, a
   * version "Before ‹app›'s changes", so a burst of changes can't push the site as it was past the
   * undo limit (S20). Once per app per opening, not per connection: an app reconnecting can't
   * push that version out of the ones kept with versions of its own (S26). A plan (4.12a) takes
   * no version of its own here: it always asks, and the person's Allow saves one (the window's
   * BeforeSiteWideAction), so a plan refused as invalid saves nothing (S26, AIB-6 amended). A
   * command still runs when the version can't be saved, which is logged by its code alone.
   */
  const askFor = (app: McpApp) => {
    // Once a command is let through its limits: one refused for its rate takes no version.
    const saveVersion = (opening: string) =>
      options
        .saveVersionBefore(opening, t("ai.version.before", { app: app.name }))
        .catch(() => "failed" as const)
        .then((result) => {
          if (result === "failed")
            logFailure(
              "Webforge could not save a version before an AI app's changes",
              new Error("failed"),
            );
          return result === "saved";
        });
    const versionFirst = async () => {
      const opening = options.opening();
      // With no site open there is nothing to keep, and the command changes nothing.
      if (opening === undefined) return;
      await firstVersions.run(`${app.id} ${opening}`, () => saveVersion(opening));
    };
    return askWith(app, versionFirst);
  };

  /** The ids of the apps working without asking on the site open now (UA-9): none with no site. */
  const unaskedNow = async (): Promise<ReadonlySet<string>> => {
    const projectId = options.projectId();
    if (projectId === undefined) return new Set();
    const listed = await apps.list();
    return new Set(
      listed.filter((app) => app.unaskedSites?.includes(projectId)).map((app) => app.id),
    );
  };

  /**
   * Whether app `id` works without asking on the site open now (UA-9): not with no site, nor when
   * AI apps' file can't be read, so it asks, as by default. The caller checks the opening again
   * after: the file may be read from disk meanwhile.
   */
  const isUnasked = async (id: string) => {
    const projectId = options.projectId();
    if (projectId === undefined) return false;
    const listed = await apps.list().catch(() => []);
    return listed.some((app) => app.id === id && app.unaskedSites?.includes(projectId) === true);
  };

  /**
   * `asked` of the window for `app`. The app giving up on a command (its cancel, or its connection
   * closing) closes a question the command waits on, unanswered: no one is left to hear the
   * person's answer (5.34). Not once it has answered `waiting`: the app has the change's id, and
   * `late` hears the person's answer, for the app's limits (#1364).
   */
  const askWindow = async (
    app: McpApp,
    request: AiRequest,
    signal: AbortSignal | undefined,
    late: (response: AiResponse) => void,
  ) => {
    // A paired app's command names it, and says whether it works without asking (UA-2, UA-9). An
    // unlisted app's names no paired app: it always asks (AIA-19).
    const named =
      request.kind === "command" && app.id !== ASSISTANT_APP_ID && app.id !== UNLISTED_APP_ID;
    // Another site opened while AI apps' file was read: the tick was for the one before, so its
    // window asks (D7, R6). Nothing is awaited between this check and the window being asked.
    const opening = options.opening();
    const unasked = named && (await isUnasked(app.id)) && options.opening() === opening;
    const asked: AiRequest = named
      ? { ...request, appId: app.id, ...(unasked ? { unasked: true as const } : {}) }
      : request;
    const answer = options.ask(asked, app.id, late);
    if (signal === undefined || asked.kind !== "command") return answer;
    const giveUp = () => options.cancel?.(app.id);
    if (signal.aborted) giveUp();
    signal.addEventListener("abort", giveUp, { once: true });
    void answer.finally(() => signal.removeEventListener("abort", giveUp)).catch(() => undefined);
    return answer;
  };

  /**
   * `app`'s requests, each answered where its tool's definition says (#981), with `before` run
   * ahead of those whose definition saves a version first.
   */
  const askWith =
    (app: McpApp, before: () => Promise<void>): McpAsk =>
    (request, tool, signal) => {
      const answer = limits.ask(
        app.id,
        request,
        tool.savesVersionFirst ? before : undefined,
        tool.answeredBy === "main"
          ? mainTool(app, signal)
          : // The window's bridge knows each command's app by id, for a cancel (6.9b).
            (asked, late) => askWindow(app, asked, signal, late),
      );
      void countRequest(app, request.name, answer);
      return answer;
    };

  /**
   * Counts an app's request in the usage summary (5.40): the kind of app, the tool and what came of
   * it. Never the app's name, nor what it asked or was told.
   */
  const kinds = new Map<string, AppKind>();
  const countRequest = async (app: McpApp, tool: string, answer: Promise<AiResponse>) => {
    try {
      // Each app's kind, read once: an app's kind never changes, and its id is never reused.
      let kind = kinds.get(app.id);
      if (kind === undefined) {
        kind = (await apps.list()).find((each) => each.id === app.id)?.kind ?? "other";
        kinds.set(app.id, kind);
      }
      const response = await answer;
      recordUsage({ kind: "aiApp", app: kind, tool, outcome: response.status });
    } catch {
      // A request that failed is the caller's to report; the count is only a count.
    }
  };

  /**
   * A paired app's server proof, looked up only for an app in the list: a caller naming made-up
   * ids reaches neither the credential store nor its cache, which would grow with each (ADR 0021).
   */
  const proofOf = async (id: string) =>
    (await apps.list()).some((app) => app.id === id) ? apps.proofOf(id) : null;

  const listenOn = async (port: number) => {
    // The server and its listener, with the MCP SDK and the commands' catalogue, load once AI apps
    // are on, not with main at start-up (#892).
    const [{ startMcpListener }, { createMcpServer, unlistedApp }] = await Promise.all([
      import("./mcp-listener.js"),
      import("./mcp-server.js"),
    ]);
    return (options.listen ?? startMcpListener)({
      port,
      appOf: (id) => apps.find(id),
      unlisted: unlistedApp(),
      proofOf,
      // An app that isn't listed, the unlisted one included, claims nothing.
      connected: (app) => {
        void apps.connected(app.id).catch(() => undefined);
      },
      notPaired: t("aiApps.notPaired"),
      serverFor: (app) => createMcpServer(options.info, app, askFor(app)),
    });
  };

  const open = async () => {
    if (listener !== null) return;
    const remembered = await apps.port();
    const ports = [remembered ?? drawPort()];
    for (let n = 1; n < PORT_TRIES; n++) ports.push(drawPort());
    for (const port of ports) {
      try {
        listener = await listenOn(port);
        if (remembered === null) await apps.setPort(port);
        else if (port !== remembered) {
          // Whatever took the old port may have been sent the requests of apps that connect
          // directly: they're removed, and the person is told (S27).
          for (const id of await apps.movedTo(port)) limits.forget(id);
        }
        return;
      } catch (error) {
        if (!taken(error)) throw error;
      }
    }
    throw new Error("No free port for the MCP server");
  };

  const shut = async () => {
    const closing = listener;
    listener = null;
    await closing?.close();
  };

  return {
    async start() {
      // Pairings made with a key are brought up to date in the background: never in the way of
      // the server starting (AIA-19).
      void apps.upgrade();
      if (await apps.enabled()) await open();
    },
    async setEnabled(enabled) {
      await apps.setEnabled(enabled);
      if (enabled) await open();
      else await shut();
    },
    add: (name, kind) => apps.add(name, kind),
    seen: (what) => apps.seen(what),
    async remove(id) {
      // Its ticks go with it (UA-9).
      await apps.remove(id);
      limits.forget(id);
      await listener?.disconnect(id);
    },
    setUnasked: (id, projectId, on) => apps.setUnasked(id, projectId, on),
    list: () => apps.list(),
    proofOf,
    async status() {
      return {
        enabled: await apps.enabled(),
        port: listener?.port ?? null,
        moved: await apps.moved(),
        lost: await apps.lost(),
        connected: listener?.connectedApps() ?? [],
        unasked: await unaskedNow(),
      };
    },
    async connectAssistant(beforeCommand, requests) {
      // Loaded once the assistant first answers, not with main at start-up (#892).
      const [{ assistantApp, createAssistantMcpServer }, { Client }, { InMemoryTransport }] =
        await Promise.all([
          import("./mcp-server.js"),
          import("@modelcontextprotocol/sdk/client/index.js"),
          import("@modelcontextprotocol/sdk/inMemory.js"),
        ]);
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      limits.startOver(ASSISTANT_APP_ID);
      const server = createAssistantMcpServer(
        options.info,
        askWith(assistantApp(), beforeCommand),
        requests,
      );
      await server.connect(serverSide);
      const client = new Client(options.info);
      try {
        await client.connect(clientSide);
      } catch (error) {
        // No client, so nothing would close the server: it's closed here (#1028's review).
        await server.close().catch(() => undefined);
        throw error;
      }
      return {
        client,
        async close() {
          await client.close();
          await server.close();
        },
      };
    },
    close: shut,
  };
}
