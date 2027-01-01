import { t } from "@webforge/i18n";
import { isKeyOf, type SiteDoc } from "@webforge/model";
import { CATALOGUE_RESOURCE, catalogueResourceText } from "./catalogue.js";
import { COMMANDS } from "./commands.js";
import { refusedCode } from "./component-commands.js";
import type { CheckedCode } from "./define.js";
import {
  type Failure,
  failed,
  noteOf,
  type Plan,
  type PlanContext,
  type QueryFailure,
  refused,
} from "./plan.js";
import { QUERIES } from "./queries.js";
import type { Actor, CommandHost, CommandResult } from "./types.js";

/** What a query answers: its data, or why there is none. */
type QueryResult = { readonly status: "done"; readonly data: unknown } | QueryFailure;

/** The command layer AI apps use (F-AI-1, 4.8): queries that read the site, commands that change it. */
export type CommandApi = {
  query(name: string, input: unknown): QueryResult;
  run(name: string, input: unknown, actor: Actor): Promise<CommandResult>;
  /**
   * The content of resource `uri` (AIB-1): the catalogue, as the open site's components have it
   * (#2158). Nothing for another address.
   */
  resource(uri: string): string | undefined;
};

const BUSY =
  "The person is editing (a drag, a slider, typing, a dialog or a question): try again shortly.";

/**
 * What a command is told when its question closed unanswered, as the asker gave up (5.34, UA-1):
 * not a decline, so the app needn't wait before it asks again.
 */
const UNANSWERED =
  "The question closed before the person answered it, so nothing changed. Ask again when you're ready.";

/** What a structural change is told in Content mode, before what its own plan adds. */
const CONTENT_MODE =
  "Webforge is in Content mode: AI apps can edit text and content, not structure or style.";

/**
 * How long a component's check may take, its wait for the one before it with it (#2169): over by the
 * time main stops waiting for the answer and says to try again, or a late one would add it twice.
 */
const CHECK_WAIT_MS = 60_000;

/** What a check that took too long is told: refused, not busy, which is asked again by itself. */
const CHECK_TOO_LONG = refused(
  "Checking the code took too long, so nothing changed. Another check may have been running: wait a little, then send it once more.",
);

/** What a command whose asker gave up during its check is told, if anything still listens. */
const CHECK_STOPPED = refused("Stopped before the code was checked, so nothing changed.");

/** What's said when the check itself couldn't run: Webforge's trouble, and no try used up. */
const NOT_CHECKED = refused(
  "Webforge couldn't check the code, which isn't the code's fault, so nothing changed. Send it once more as it is; if it can't be checked again, tell the person.",
);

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

  /**
   * `source` checked, sealed off (#2169), or why it can't go in the site. Given up after
   * {@link CHECK_WAIT_MS}, or as its asker does: the check then ends, and nothing it says counts.
   */
  const checkedCode = async (
    source: string,
    signal: Actor["signal"],
  ): Promise<CheckedCode | Failure> => {
    if (signal?.aborted === true) return CHECK_STOPPED;
    const over = new AbortController();
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      over.abort();
    }, CHECK_WAIT_MS);
    signal?.addEventListener("abort", () => over.abort());
    const gaveUp = new Promise<undefined>((resolve) =>
      over.signal.addEventListener("abort", () => resolve(undefined)),
    );
    try {
      const verdict = await Promise.race([
        // What's being typed goes first, as its own step: the site is read again after.
        host.sendHeldText().then(() => host.checkComponent(source, over.signal)),
        gaveUp,
      ]);
      if (verdict === undefined || over.signal.aborted)
        return late ? CHECK_TOO_LONG : CHECK_STOPPED;
      if (verdict.status === "refused") return refusedCode(verdict.problems);
      return verdict.status === "failed" ? NOT_CHECKED : verdict;
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    resource: (uri) =>
      uri === CATALOGUE_RESOURCE.uri ? catalogueResourceText(host.catalogue()) : undefined,
    query(name, input) {
      if (!isKeyOf(QUERIES, name)) {
        return { status: "invalid", message: `There is no query "${name}".` };
      }
      const query = QUERIES[name];
      const checked = query.check(input);
      if (failed(checked)) return checked;
      const read = query.read(host.history.document.getState(), checked, {
        catalogue: host.catalogue(),
      });
      return failed(read) ? read : { status: "done", data: read.data };
    },

    async run(name, input, actor) {
      if (!isKeyOf(COMMANDS, name)) {
        return { status: "invalid", message: `There is no command "${name}".` };
      }
      const command = COMMANDS[name];
      // Checked once, for the plan and for its plan again after the question.
      const checked = command.check(input);
      if (failed(checked)) return checked;
      const told = new Set(actor.told);
      let planned: (site: SiteDoc, context: PlanContext) => Plan | Failure;
      if (!("codeOf" in command)) {
        planned = (site, context) => command.plan(site, checked, context);
      } else {
        // Whatever can be refused without running any code is, first.
        const asked = command.codeOf(host.history.document.getState(), checked, host.catalogue());
        if (failed(asked)) return asked;
        if (busy(host)) return { status: "busy", message: BUSY };
        if (host.mode() === "content") return refused(CONTENT_MODE);
        const verdict = await checkedCode(asked.source, actor.signal);
        if (!("draft" in verdict)) return verdict;
        planned = (site, context) => command.planChecked(site, checked, context, verdict);
      }
      /** The command planned against the site as it is now. */
      const planNow = () =>
        planned(host.history.document.getState(), {
          published: host.published(),
          catalogue: host.catalogue(),
          madeUp: host.madeUp.of,
          told,
        });
      const first = planNow();
      if (failed(first)) return first;
      if (busy(host)) return { status: "busy", message: BUSY };
      if (first.structural && host.mode() === "content") {
        return {
          status: "refused",
          message: [
            CONTENT_MODE,
            ...(first.contentModeNote === undefined ? [] : [first.contentModeNote]),
          ].join(" "),
        };
      }
      const answer = await allowed(first, actor);
      if (answer === "unanswered") return { status: "busy", message: UNANSWERED };
      if (answer === "declined") {
        return { status: "declined", message: "The person didn't allow this change." };
      }
      // Planned again: the site may have changed while the person was asked.
      const plan = first.confirm === undefined ? first : planNow();
      if (failed(plan)) return plan;
      if (busy(host)) return { status: "busy", message: BUSY };
      const label = t("ai.history", { app: actor.app, action: plan.action });
      const newest = () => {
        const { entries, cursor } = host.history.state.getState();
        return entries[cursor - 1]?.id;
      };
      const before = newest();
      const seen = () => ({
        site: host.history.document.getState(),
        catalogue: host.catalogue(),
      });
      const siteBefore = plan.kind === "remove" ? seen() : undefined;
      host.run(label, plan.recipe, plan.kind, plan.removesPages);
      if (plan.madeUp !== undefined) {
        const { words, ...written } = plan.madeUp;
        host.madeUp.set(written.component, words);
        host.codeWritten({ ...written, by: { app: actor.app, appId: actor.appId } });
      }
      // The step it ran as: an AI app's run has no coalesce key, so it's always an entry of its own.
      // One that changed nothing added none, and the newest is someone else's: no step is named.
      const after = newest();
      const note = noteOf(
        plan,
        siteBefore === undefined ? undefined : host.linksLeft(siteBefore, seen()),
      );
      const entryId = after === before ? undefined : after;
      return {
        status: "done",
        label,
        ...(plan.id === undefined ? {} : { id: plan.id }),
        ...(plan.codeVersion === undefined ? {} : { codeVersion: plan.codeVersion }),
        ...(entryId === undefined ? {} : { entryId }),
        ...(plan.target === undefined ? {} : { target: plan.target }),
        ...(note === undefined ? {} : { note }),
        ...(plan.contrast === undefined ? {} : { contrast: plan.contrast }),
      };
    },
  };
}
