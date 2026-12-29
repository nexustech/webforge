import type { AssistantEvent, ConversationTurn, ReplyStep } from "../../shared/ipc/assistant.js";
import type { AssistantRequests } from "../ai-apps/mcp-server.js";
import type { AssistantService } from "../assistant-ipc.js";
import type { HeldCall, ToolClient } from "./assistant-calls.js";

/**
 * The assistant's held changes (6.9e, #2004): a reply's changes kept under _Review before
 * applying_ until the person applies or discards them. The replies are `assistant-replies.ts`'s;
 * each module asks the other through the functions the service gives it, so neither imports the
 * other at run time. The replies take the held changes' types.
 */

/**
 * A site's held changes: the reply that made them, the opening of the site it was made in, and
 * its calls as asked, to ask again when applied. Only the last reply's: its stage in the window
 * replaces the one before. Never another opening's: the window's stage went with it, so a site
 * switch discards them.
 */
export type Holding = {
  readonly replyId: string;
  readonly session: string;
  readonly calls: readonly HeldCall[];
};

/** What the held changes ask of the replies. */
export type RepliesForHeld = {
  /** Whether a reply is under way for `project`'s site: none is applied meanwhile. */
  replyingIn(project: string): boolean;
  /** Turn `replyId` of `project`'s conversation, if it's still there. */
  turnOf(project: string, replyId: string): ConversationTurn | undefined;
  /** Settles that turn's held changes: drops them, and adds the `steps` applying them took. */
  settled(project: string, replyId: string, steps?: readonly ReplyStep[]): void;
  /** The details the person told it in `project`'s conversation, by their keys (#3075). */
  told(project: string): readonly string[];
  /** Saves the conversation's safety version before its first change (S20). */
  safetyFirst(session: string, project: string, turn: ConversationTurn): Promise<void>;
};

/** A connection to the tool layer, closed once done with. */
export type ToolConnection = { readonly client: ToolClient; close(): Promise<void> };

/**
 * Connects to 4.9's tool layer (6.9b): the MCP service's in-memory client, with `beforeCommand` run
 * ahead of each of its commands, and `requests` what each request carries besides its input.
 */
export type ConnectTools = (
  beforeCommand: () => Promise<void>,
  requests: AssistantRequests,
) => Promise<ToolConnection>;

export type AssistantHeldOptions = {
  /** The open site's project id for a session, or undefined if it isn't the open one. */
  readonly projectOf: (session: string) => string | undefined;
  /** Sends an event to the editor window. */
  readonly emit: (event: AssistantEvent) => void;
  /** Connects to the tool layer to apply them. */
  readonly connectTools: ConnectTools;
  readonly replies: RepliesForHeld;
};

/** The held changes, and what the replies ask of them. */
export type AssistantHeld = Pick<AssistantService, "applyHeld" | "discardHeld"> & {
  /** Whether `project`'s held changes are being applied: no reply starts meanwhile. */
  applying(project: string): boolean;
  /** Keeps a reply's held changes for `project`'s site. */
  hold(project: string, holding: Holding): void;
  /** Discards `project`'s held changes, if any, and tells their card: a new reply's replace them. */
  replace(project: string): void;
  /** Forgets `project`'s held changes with its conversation: its cards go with it. */
  forget(project: string): void;
  /**
   * Discards `session`'s site's held changes if another opening of it made them: their stage went
   * with that window's. The site's project id, or undefined if `session` isn't the open site.
   */
  dropStale(session: string): string | undefined;
};

/** The assistant's held changes, by site. */
export function createAssistantHeld(options: AssistantHeldOptions): AssistantHeld {
  /** Each site's held changes, by project id. */
  const held = new Map<string, Holding>();
  /** The sites whose held changes are being applied. */
  const applying = new Set<string>();

  /**
   * Discards `project`'s `holding` and tells its card, in `session`, so it never offers an Apply
   * that finds nothing (#1063's review).
   */
  const discard = (project: string, holding: Holding, session: string) => {
    held.delete(project);
    options.replies.settled(project, holding.replyId);
    options.emit({
      session,
      type: "held",
      replyId: holding.replyId,
      state: "discarded",
      steps: [],
      refused: [],
    });
  };

  const dropStale = (session: string) => {
    const project = options.projectOf(session);
    if (project === undefined) return undefined;
    const holding = held.get(project);
    if (holding !== undefined && holding.session !== session) discard(project, holding, session);
    return project;
  };

  /** `session`'s site's held changes of reply `replyId`, if it's still open as it was then. */
  const holdingOf = (session: string, replyId: string) => {
    const project = dropStale(session);
    if (project === undefined) return undefined;
    const holding = held.get(project);
    if (holding === undefined || holding.replyId !== replyId) return undefined;
    return { project, holding };
  };

  return {
    applying: (project) => applying.has(project),
    hold: (project, holding) => {
      held.set(project, holding);
    },
    replace: (project) => {
      const replaced = held.get(project);
      // The last reply's card says its changes went (#1059's review).
      if (replaced !== undefined) discard(project, replaced, replaced.session);
    },
    forget: (project) => {
      held.delete(project);
    },
    dropStale,
    applyHeld: async (session, replyId) => {
      if (options.projectOf(session) === undefined) return { status: "no-site" };
      const found = holdingOf(session, replyId);
      if (found === undefined) return { status: "nothing-held" };
      const { project, holding } = found;
      if (options.replies.replyingIn(project) || applying.has(project)) return { status: "busy" };
      applying.add(project);
      try {
        const stillOpen = () => options.projectOf(session) === project;
        const turn = options.replies.turnOf(project, replyId);
        const { applyHeld } = await import("./assistant-held-apply.js");
        const tools = await options.connectTools(
          async () => {
            if (!stillOpen()) throw new Error("The reply's site isn't open");
            if (turn !== undefined) await options.replies.safetyFirst(session, project, turn);
          },
          // Each change is judged again as it reaches the site, by the same details (#3075).
          { told: () => options.replies.told(project) },
        );
        let applied: Awaited<ReturnType<typeof applyHeld>>;
        try {
          applied = await applyHeld(tools.client, holding.calls, stillOpen);
        } finally {
          await tools.close().catch(() => undefined);
        }
        held.delete(project);
        options.replies.settled(project, replyId, applied.steps);
        options.emit({ session, type: "held", replyId, state: "applied", ...applied });
        return { status: "applied" };
      } finally {
        applying.delete(project);
      }
    },
    discardHeld: async (session, replyId) => {
      const found = holdingOf(session, replyId);
      if (found === undefined) return;
      const { project, holding } = found;
      if (applying.has(project)) return;
      discard(project, holding, session);
    },
  };
}
