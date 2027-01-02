import { useEffect, useEffectEvent, useRef, useState } from "react";
import type {
  AssistantApi,
  AssistantErrorCode,
  AssistantStatus,
  DraftRequest,
  DraftResult,
} from "../../shared/ipc/assistant.js";
import { callMain } from "../call-main.js";
import { reportFailure } from "../log.js";
import { type AwayReach, reachOf } from "./Consent.js";

/** Where a draft of the writing help (#873) has got to, as its dialog shows it. */
export type DraftState =
  /** This site hasn't been asked yet (ADR 0026 §4): its question first. */
  | { readonly step: "site"; readonly site: string; readonly reach: AwayReach }
  /** The person said no to this site. */
  | { readonly step: "denied" }
  | { readonly step: "writing" }
  /**
   * The draft: one text, or a business draft's one per text asked, each with whether the model
   * flagged it as holding an example (#1228).
   */
  | {
      readonly step: "draft";
      readonly texts: readonly string[];
      readonly examples?: readonly boolean[];
    }
  /** More text than a draft takes. */
  | { readonly step: "too-long" }
  /** Why there's none, worded for where requests went (5.20): OpenRouter, or another server. */
  | {
      readonly step: "failed";
      readonly error: AssistantErrorCode;
      readonly provider?: AssistantStatus["provider"] | undefined;
    };

/** The calls a draft needs from the assistant's domain. */
export type DraftApi = Pick<
  AssistantApi,
  "status" | "onEvent" | "siteConsent" | "setSiteConsent" | "draft" | "cancelDraft"
>;

/**
 * The assistant's status as main says it, kept up to date: null until it has come, and whether it
 * `isUnread`, as the call failed.
 */
export function useAssistantStatus(api: Pick<AssistantApi, "status" | "onEvent">) {
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [isUnread, setIsUnread] = useState(false);
  useEffect(() => {
    let live = true;
    // Started in the chain, so a stand-in whose call isn't a promise can't throw here.
    Promise.resolve()
      .then(() => api.status())
      .then(
        (next) => {
          if (live) setStatus(next);
        },
        (error: unknown) => {
          // said: assistant.business.readFailed where a draft was to start by itself. Elsewhere the
          // writing help is left out.
          reportFailure("assistant.status", error);
          if (live) setIsUnread(true);
        },
      );
    const stop = api.onEvent((event) => {
      if (event.type === "status") setStatus(event.status);
    });
    return () => {
      live = false;
      stop();
    };
  }, [api]);
  return { status, isUnread };
}

/** `request`'s draft from main, by its id, or `failed` if the call itself failed. */
async function draftOrFailure(
  api: Pick<AssistantApi, "draft">,
  sessionId: string,
  request: DraftRequest,
  draftId: string,
): Promise<DraftResult> {
  try {
    return await api.draft(sessionId, request, draftId);
  } catch (error) {
    // said: assistant.error.failed
    reportFailure("assistant.draft", error);
    return { status: "failed" };
  }
}

/** What a draft's answer shows: its texts, or why there are none, from `provider`. */
function stateOf(
  result: DraftResult,
  provider: AssistantStatus["provider"] | undefined,
): DraftState {
  return result.status === "ok"
    ? {
        step: "draft",
        texts: result.texts,
        ...(result.examples === undefined ? {} : { examples: result.examples }),
      }
    : { step: "failed", error: result.status, provider };
}

/** Where requests go with `status`, when they leave this computer; null when not, or not known. */
function awayReach(status: AssistantStatus | null): AwayReach | null {
  const reach = status === null ? null : reachOf(status);
  return reach === null || reach.kind === "this-computer" ? null : reach;
}

/** A draft's texts, as main answers with them. */
export type DraftAnswer = Extract<DraftResult, { readonly status: "ok" }>;

/**
 * A draft to ask for. A draft in parts (#3155) has `next`, given each answer that wasn't dropped:
 * the next part to ask for, or undefined after the last.
 */
export type DraftAsk = {
  readonly request: DraftRequest;
  readonly next?: (answer: DraftAnswer) => DraftAsk | undefined;
};

/** A draft main is writing: the calls, site and id its Cancel needs (#2660). */
type Writing = {
  readonly api: Pick<AssistantApi, "cancelDraft">;
  readonly sessionId: string;
  readonly id: string;
};

/** Tells main to stop waiting for the draft in `writing`, if there is one, and forgets it. */
function cancelWriting(writing: { current: Writing | null }) {
  const under = writing.current;
  if (under === null) return;
  writing.current = null;
  // silent: the person has gone on; the draft is dropped when it comes.
  const failed = (error: unknown) => reportFailure("assistant.cancelDraft", error);
  // Sent now, not in a later task: a draft asked for straight after reaches main behind it, so
  // the site is free for it (#2660).
  try {
    Promise.resolve(under.api.cancelDraft(under.sessionId, under.id)).catch(failed);
  } catch (error) {
    failed(error);
  }
}

/**
 * One draft at a time of the writing help (#873), for its dialogs: `ask` starts one, asking this
 * site's question first unless the model is on this computer (ADR 0026 §4); `again` asks once
 * more, and asks the question again of a site that said no, as the press is a wish to go on
 * (#3212); `askFor` asks for a draft in parts, each once the one before it has answered
 * (#3155); `answerSite` keeps the person's answer to the site's question. An answer
 * for a draft that has since been asked again, or closed, is dropped, a failure included (#2582),
 * and main stops waiting for it (#2660), as it does for one still being written when the dialog's
 * host goes.
 */
export function useDraft(
  api: DraftApi,
  sessionId: string,
  siteName: string,
  status: AssistantStatus | null,
) {
  const [state, setState] = useState<DraftState>({ step: "writing" });
  // The draft asked for now, a new one for each ask: an answer for an earlier one is dropped.
  const asking = useRef<DraftAsk | null>(null);
  // The draft main is writing for this hook, by its id, until it answers: Cancel names it.
  const writing = useRef<Writing | null>(null);

  // A host that goes while a draft is written, its dialog with it, leaves main nothing to wait for,
  // and asks for no later part (#3155).
  useEffect(
    () => () => {
      asking.current = null;
      cancelWriting(writing);
    },
    [],
  );

  /** Whether `asked` is still the draft asked for: not asked again since, nor closed. */
  const isAsking = (asked: DraftAsk) => asking.current === asked;

  const write = async (asked: DraftAsk, known = status, pressed = false) => {
    // One draft at a time for this hook: an earlier one's answer would be dropped.
    cancelWriting(writing);
    const mine: Writing = { api, sessionId, id: crypto.randomUUID() };
    writing.current = mine;
    setState({ step: "writing" });
    const result = await draftOrFailure(api, sessionId, asked.request, mine.id);
    if (writing.current === mine) writing.current = null;
    if (!isAsking(asked)) return;
    // Refused for want of a yes it wasn't known to need: main's status may have gone unheard as
    // the settings changed (#3181), so this site's question is asked now if that's what's missing.
    if (
      result.status === "consent-needed" &&
      (known?.enabled === false || awayReach(known) === null)
    ) {
      // said: assistant.error.consent-needed
      const now = await callMain(() => api.status(), { context: "assistant.status" });
      if (!isAsking(asked)) return;
      if (now?.enabled === true && awayReach(now) !== null) return start(asked, now, pressed);
    }
    const following = result.status === "ok" ? asked.next?.(result) : undefined;
    if (following === undefined) setState(stateOf(result, known?.provider));
    else await askFor(following);
  };

  /**
   * Drafts `asked`, asking this site's question first when there's no answer for it kept in main:
   * as a draft is asked for, and again on Try Again, so a site answer that failed to save is asked
   * again rather than drafted without (#2738). `pressed` is the person's own press to go on, which
   * asks again after a no too (#3212).
   */
  const start = async (asked: DraftAsk, known = status, pressed = false): Promise<void> => {
    const away = awayReach(known);
    // Off, this site's yes wouldn't be enough: main says what is.
    if (away === null || known?.enabled === false) return write(asked, known, pressed);
    setState({ step: "writing" });
    const consent = await api.siteConsent(sessionId).catch((error: unknown) => {
      // silent: the site's question is asked again, and its answer kept.
      reportFailure("assistant.siteConsent", error);
      return { asked: false, allowed: false };
    });
    if (!isAsking(asked)) return;
    if (!consent.asked || (pressed && !consent.allowed))
      setState({ step: "site", site: siteName, reach: away });
    else if (!consent.allowed) setState({ step: "denied" });
    else await write(asked, known);
  };

  /**
   * Drafts what `next` asks for, in place of any draft asked for before; `pressed` as for `start`.
   */
  const askFor = async (next: DraftAsk, pressed = false) => {
    // A copy, so each ask is a new one: an answer for an earlier one can tell.
    const asked = { ...next };
    asking.current = asked;
    await start(asked, status, pressed);
  };

  const ask = useEffectEvent(async (request: DraftRequest, tooLong = false) => {
    if (tooLong) {
      asking.current = { request };
      setState({ step: "too-long" });
      return;
    }
    await askFor({ request });
  });

  const again = () => {
    const current = asking.current;
    if (current !== null) void start(current, status, true);
  };

  const answerSite = (allowed: boolean) => {
    const current = asking.current;
    void api
      .setSiteConsent(sessionId, allowed)
      .then(
        () => true,
        (error: unknown) => {
          // said: assistant.error.failed
          reportFailure("assistant.siteConsent", error);
          return false;
        },
      )
      .then((kept) => {
        // An answer for a draft asked again, or closed, since, a failure included (#2582).
        if (current === null || !isAsking(current)) return;
        if (!kept) setState({ step: "failed", error: "failed" });
        else if (allowed) void write(current);
        else setState({ step: "denied" });
      });
  };

  /** Drops the draft asked for: main stops waiting for it, and its answer is let go. */
  const close = () => {
    asking.current = null;
    cancelWriting(writing);
  };

  return { state, ask, askFor, again, answerSite, close };
}
