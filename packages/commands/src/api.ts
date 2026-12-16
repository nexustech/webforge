import { t } from "@webforge/i18n";
import { isKeyOf } from "@webforge/model";
import { COMMANDS, type CommandName } from "./commands.js";
import { clearedAltNote, type Failure, failed, type Plan } from "./plan.js";
import { QUERIES } from "./queries.js";
import type { Actor, CommandHost, CommandResult } from "./types.js";

/** What a query answers: its data, or why there is none. */
export type QueryResult =
  | { readonly status: "done"; readonly data: unknown }
  | { readonly status: "invalid" | "not-found" | "refused" | "busy"; readonly message: string };

/** The command layer AI apps use (F-AI-1, 4.8): queries that read the site, commands that change it. */
export type CommandApi = {
  query(name: string, input: unknown): QueryResult;
  run(name: string, input: unknown, actor: Actor): Promise<CommandResult>;
};

const BUSY =
  "The person is editing (a drag, a slider, typing, a dialog or a question): try again shortly.";

/**
 * What a command is told when its question closed unanswered, as the asker gave up (5.34, UA-1):
 * not a decline, so the app needn't wait before it asks again.
 */
const UNANSWERED =
  "The question closed before the person answered it, so nothing changed. Ask again when you're ready.";

/**
 * Whether the person is in the middle of a gesture, typing, a dialog or a question: nothing else
 * may change.
 */
const busy = (host: CommandHost) =>
  host.history.state.getState().transaction !== null || host.editing();

/**
 * The command layer over `host`: every command validated with zod, refused while the person is
 * editing (`busy`) and in Content mode when it's structural, confirmed first when it changes more
 * than one page (D7), the question waiting for its answer however long it takes (5.34, UA-1), and
 * run as one undo step labelled "AI (‹app›): …" (F-AI-1). Nothing runs that isn't one of
 * {@link COMMANDS}.
 */
export function createCommandApi(host: CommandHost): CommandApi {
  /** The command `name` planned against the site as it is now. */
  const planNow = (name: CommandName, input: unknown): Plan | Failure => {
    const command = COMMANDS[name];
    const checked = command.check(input);
    if (failed(checked)) return checked;
    return command.plan(host.history.document.getState(), checked, {
      published: host.published(),
    });
  };

  /**
   * Asks the person to allow a change, and waits for their answer however long it takes (5.34,
   * UA-1): walking away is no refusal. `unanswered` when the asker gives up first (an app's cancel,
   * the assistant's Stop), which closes the question.
   */
  const allowed = async (
    plan: Plan,
    actor: Actor,
  ): Promise<"allowed" | "declined" | "unanswered"> => {
    if (plan.confirm === undefined) return "allowed";
    const { signal } = actor;
    if (signal?.aborted === true) return "unanswered";
    const confirmation = plan.confirm(actor.app);
    // An app the person lets work without asking (5.35, UA-2): unasked, unless it always asks.
    const asks = confirmation.alwaysAsk === true || actor.unasked !== true;
    if (!asks) {
      return (await host.confirm(confirmation, new AbortController().signal, { unasked: true }))
        ? "allowed"
        : "declined";
    }
    const closed = new AbortController();
    const gaveUp = new Promise<"unanswered">((resolve) =>
      closed.signal.addEventListener("abort", () => resolve("unanswered")),
    );
    signal?.addEventListener("abort", () => closed.abort());
    // Whoever asked hears the request now waits on the person, with no time limit (5.34).
    actor.onAsking?.();
    // Offered only where it would apply: never for a question that always asks.
    const offer = confirmation.alwaysAsk === true ? undefined : actor.offerUnasked;
    return Promise.race([
      host
        .confirm(confirmation, closed.signal, offer === undefined ? {} : { offerUnasked: offer })
        .then((yes) => (yes ? ("allowed" as const) : ("declined" as const))),
      gaveUp,
    ]);
  };

  return {
    query(name, input) {
      if (!isKeyOf(QUERIES, name)) {
        return { status: "invalid", message: `There is no query "${name}".` };
      }
      const query = QUERIES[name];
      const checked = query.check(input);
      if (failed(checked)) return { status: "invalid", message: checked.message };
      const read = query.read(host.history.document.getState(), checked);
      return failed(read) ? read : { status: "done", data: read.data };
    },

    async run(name, input, actor) {
      if (!isKeyOf(COMMANDS, name)) {
        return { status: "invalid", message: `There is no command "${name}".` };
      }
      const first = planNow(name, input);
      if (failed(first)) return first;
      if (busy(host)) return { status: "busy", message: BUSY };
      if (first.structural && host.mode() === "content") {
        return {
          status: "refused",
          message:
            "Webforge is in Content mode: AI apps can edit text and content, not structure or style.",
        };
      }
      const answer = await allowed(first, actor);
      if (answer === "unanswered") return { status: "busy", message: UNANSWERED };
      if (answer === "declined") {
        return { status: "declined", message: "The person didn't allow this change." };
      }
      // Planned again: the site may have changed while the person was asked.
      const plan = first.confirm === undefined ? first : planNow(name, input);
      if (failed(plan)) return plan;
      if (busy(host)) return { status: "busy", message: BUSY };
      const label = t("ai.history", { app: actor.app, action: plan.action });
      const newest = () => {
        const { entries, cursor } = host.history.state.getState();
        return entries[cursor - 1]?.id;
      };
      const before = newest();
      host.run(label, plan.recipe, plan.kind, plan.removesPages);
      // The step it ran as: an AI app's run has no coalesce key, so it's always an entry of its own.
      // One that changed nothing added none, and the newest is someone else's: no step is named.
      const after = newest();
      const entryId = after === before ? undefined : after;
      return {
        status: "done",
        label,
        ...(plan.id === undefined ? {} : { id: plan.id }),
        ...(entryId === undefined ? {} : { entryId }),
        ...(plan.target === undefined ? {} : { target: plan.target }),
        ...(plan.clearedAlt === undefined ? {} : { note: clearedAltNote(plan.clearedAlt) }),
        ...(plan.contrast === undefined ? {} : { contrast: plan.contrast }),
      };
    },
  };
}
