import { Button, cn, ErrorText, Loading, Textarea } from "@webforge/editor-ui";
import type { ReadonlyStore } from "@webforge/history";
import { reason, t } from "@webforge/i18n";
import { type ComponentId, sameJson } from "@webforge/model";
import { PlusIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import type { AssistantStatus, ReplyStep } from "../../shared/ipc/assistant.js";
import { focusIfFallen } from "../focus-fallen.js";
import { AssistantError } from "./AssistantError.js";
import { type AssistantPanelModel, questionWaiting, type Selected } from "./assistant-state.js";
import { AppConsentDialog, askedAgainFor, reachOf, SiteConsent } from "./Consent.js";
import { ConversationView } from "./ConversationView.js";
import { ErrorActions } from "./ErrorActions.js";
import { errorActions } from "./error-actions.js";
import { HeldCard } from "./HeldCard.js";
import { useKeepFoot } from "./keep-foot.js";
import { MonthReadout } from "./MonthReadout.js";
import { QuestionCard, withNote } from "./QuestionCard.js";
import { ReviewCard } from "./ReviewCard.js";
import { replyUndo } from "./reply-undo.js";
import { SuggestedNext } from "./SuggestedNext.js";
import { useStatusCall } from "./use-status-call.js";

/** Undo History as the review card reads it, and how it undoes a reply's steps. */
type PanelHistory = {
  readonly state: ReadonlyStore<{
    readonly entries: readonly { readonly id: string }[];
    readonly cursor: number;
  }>;
  jumpTo(entryId: string | null): boolean;
};

/** Props of {@link AssistantPanel}. */
export type AssistantPanelProps = {
  readonly model: AssistantPanelModel;
  readonly history: PanelHistory;
  /** The site's name, for its consent. */
  readonly siteName: string;
  /** What's selected, sent with a message (ADR 0026 §6). */
  readonly context: () => Selected;
  /**
   * Turns the assistant on at the consent's wording shown (ADR 0026 §4): rejects when main
   * couldn't, which the panel says (#2754).
   */
  readonly onAgree: () => Promise<AssistantStatus>;
  readonly onOpenSettings: () => void;
  /** Opens OpenRouter's page for adding credit (5.20), for its *out of credit*. */
  readonly onOpenCredits: () => void;
  readonly onOpenVersions: () => void;
  readonly onShowStep: (step: ReplyStep) => void;
  /** Whether the element a change is on holds an example now (#1228), for the review card. */
  readonly holdsExample?: ((step: ReplyStep) => boolean) | undefined;
  /**
   * The site's own components, of these types, whose code the person hasn't kept (#2169, #2170):
   * under the last reply that wrote each, until they do.
   */
  readonly toKeep: (types: readonly string[]) => readonly ComponentToKeep[];
  /** Opens the review of one of them, asked again as it's pressed: it may have just gone. */
  readonly onReview: (id: ComponentId) => void;
  /** Opens a link from a reply in the browser: its address as the reply wrote it. */
  readonly onOpenLink: (href: string, replyId: string) => void;
  /** Opens *Things You Can Ask* (5.21, OL-8): example requests to try. */
  readonly onOpenExamples: () => void;
};

/**
 * A waiting message as one row, its text out of sight, in a panel with no room for a line of it
 * (#3134): up to 352 px tall, or 384 beside something that couldn't be done, which takes up to 380.
 */
const ONE_ROW = {
  usual: {
    row: "[@container(max-height:352px)]:flex-row [@container(max-height:352px)]:flex-wrap [@container(max-height:352px)]:items-center [@container(max-height:352px)]:py-1",
    heading: "[@container(max-height:352px)]:flex-[1_1_7rem]",
    text: "[@container(max-height:352px)]:hidden",
  },
  besideFailure: {
    row: "[@container(max-height:384px)]:flex-row [@container(max-height:384px)]:flex-wrap [@container(max-height:384px)]:items-center [@container(max-height:384px)]:py-1",
    heading: "[@container(max-height:384px)]:flex-[1_1_7rem]",
    text: "[@container(max-height:384px)]:hidden",
  },
};

/** One of the site's own components that a reply wrote, whose code isn't kept yet. */
type ComponentToKeep = {
  readonly id: ComponentId;
  readonly name: string;
  /** A page has it: it's left off the website until its code is kept. */
  readonly isPlaced: boolean;
  /** An AI wrote its present code while the site is open, so it can be reviewed. */
  readonly canReview: boolean;
};

/** The panel isn't opened and closed as a dialog is: what it says is kept while it's drawn. */
const PANEL = {};

/**
 * The assistant's panel (6.9c, UX-28): the month's spend; the conversation on this site, each reply
 * with its review card; and a box to write in, with Send and Stop. Off until the person has turned
 * it on in Settings, and asked again when its provider has changed to one their yes doesn't
 * cover (ADR 0026 §4); used on a site only once that site has its own yes.
 */
export function AssistantPanel(props: AssistantPanelProps) {
  const { model } = props;
  const { status, site, loadFailed } = useStore(model.state);
  const loaded = status !== undefined && site !== undefined;
  // Try Again goes as the panel is read again: once it's open, or has failed again, the focus
  // moves to its box or its first button, unless the person has gone on to something else (#3085).
  const shown = useRef<HTMLDivElement>(null);
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    if (!retrying || !(loaded || loadFailed)) return;
    setRetrying(false);
    const box = shown.current?.querySelector("textarea");
    focusIfFallen(shown.current, box == null ? "button" : "textarea");
  }, [retrying, loaded, loadFailed]);
  return (
    <div ref={shown} className="contents">
      {loaded ? (
        <OpenPanel {...props} status={status} site={site} />
      ) : loadFailed ? (
        <div className="flex flex-col gap-2 p-3">
          <ErrorText role="alert" message={t("assistant.loadFailed")} />
          <ErrorActions
            actions={["retry"]}
            onRetry={() => {
              void model.load();
              setRetrying(true);
            }}
          />
        </div>
      ) : (
        <Loading className="items-start p-3">{t("assistant.loading")}</Loading>
      )}
    </div>
  );
}

/** The panel once what it opens with has been read. */
function OpenPanel(
  props: AssistantPanelProps & {
    readonly status: AssistantStatus;
    readonly site: { readonly asked: boolean; readonly allowed: boolean };
  },
) {
  const { model, history, status, site } = props;
  const {
    siteFailed,
    turns,
    replying,
    stopFailed,
    newFailed,
    refused,
    applying,
    answering,
    answerFailed,
    waiting,
    returned,
    tried,
  } = useStore(model.state);
  const position = useStore(history.state);
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const [text, setText] = useState("");
  // The note written on the waiting question's card (5.16), by its call: it goes with the answer,
  // chosen there or typed in the box.
  const [note, setNote] = useState({ callId: "", text: "" });
  const [asking, setAsking] = useState(true);
  // Said while the assistant is still off and requests go where they went as it was asked.
  const turnOn = useStatusCall({
    opened: PANEL,
    about: { enabled: status.enabled, reach: reachOf(status) },
    // The panel's model follows main's `status` events.
    onStatus: () => undefined,
    context: "assistant.enable",
  });
  // A suggestion tapped (5.17), on its way to main.
  const [suggesting, setSuggesting] = useState(false);
  // A held message given back, unsent (5.19): put in the box, before what's typed there now.
  useEffect(() => {
    if (returned === undefined) return;
    setText((now) => (now.trim() === "" ? returned : `${returned}\n\n${now}`));
    model.taken();
  }, [returned, model]);
  // An example to try (5.21): in the box, before what's typed there now, and the box focused.
  const box = useRef<HTMLTextAreaElement>(null);
  const [focusing, setFocusing] = useState(false);
  // While the person is at its end, the conversation follows a reply as it's written (#2663) and
  // keeps its last reply in view as the box under it grows (#2648).
  const conversation = useKeepFoot<HTMLDivElement>();
  useEffect(() => {
    if (tried === undefined) return;
    setText((now) => (now.trim() === "" ? tried : `${tried}\n\n${now}`));
    setFocusing(true);
    model.tryTaken();
  }, [tried, model]);
  useEffect(() => {
    if (!focusing) return;
    const shown = box.current;
    if (shown !== null) {
      shown.focus();
      // At the example's end, ready to change it.
      shown.setSelectionRange(shown.value.length, shown.value.length);
    }
    setFocusing(false);
  }, [focusing]);
  const reach = reachOf(status);
  // One chosen in a newer version (6.37a) is always off: its settings choose another.
  if (reach === null || !status.enabled) {
    // Agreed once, for a provider that has since changed: asked again for this one.
    const again = reach !== null && status.consentVersion !== null;
    const off = reach === null ? "assistant.provider.newerVersion" : "assistant.off";
    return (
      <div className="flex flex-col gap-2 p-3 text-sm">
        <p className="m-0">{again ? askedAgainFor(status) : t(off)}</p>
        {again && turnOn.failed ? (
          <ErrorText role="alert" message={t("assistant.settings.turnOn.failed")} />
        ) : null}
        <Button
          size="sm"
          className="self-start"
          onClick={again ? () => setAsking(true) : props.onOpenSettings}
        >
          {t(again ? "assistant.consent.agree" : "assistant.setUp")}
        </Button>
        {again ? (
          <AppConsentDialog
            open={asking}
            reach={reach}
            onAgree={() =>
              void turnOn.ask(props.onAgree).then(({ failed }) => {
                // The question gives way to what went wrong; Turn On asks it again.
                if (failed) setAsking(false);
              })
            }
            onCancel={() => setAsking(false)}
          />
        ) : null}
      </div>
    );
  }
  // Said only while the question is the one that was answered (#2749).
  const siteUnkept = siteFailed !== undefined && sameJson(siteFailed, reach);
  if (reach.kind !== "this-computer" && !site.allowed) {
    return site.asked ? (
      <div className="flex flex-col gap-2 p-3 text-sm">
        <p className="m-0">{t("assistant.siteDenied")}</p>
        {siteUnkept ? <ErrorText role="alert" message={t("assistant.site.failed")} /> : null}
        <Button size="sm" className="self-start" onClick={() => void model.answerSite(true)}>
          {t("assistant.site.allow")}
        </Button>
      </div>
    ) : (
      <SiteConsent
        site={props.siteName}
        reach={reach}
        onAnswer={(allowed) => void model.answerSite(allowed)}
        failed={siteUnkept}
      />
    );
  }
  // The question the reply waits on (5.16): what's typed in the box answers it.
  const pending = questionWaiting(turns, replying);
  const send = () => {
    if (text.trim() === "") return;
    if (pending !== undefined) {
      const sent = text;
      const written = note.callId === pending.callId ? note.text : "";
      void model.answer(pending.replyId, pending.callId, withNote(sent, written)).then((taken) => {
        if (taken) setText((now) => (now === sent ? "" : now));
      });
      return;
    }
    // While a reply is under way, held to send when it finishes (5.19, OL-4).
    if (replying !== undefined) {
      model.hold(text, props.context());
      setText("");
      return;
    }
    // Cleared once main has taken it: a refused message stays, to send again (#1000 review).
    const sent = text;
    void model.send(sent, props.context()).then((taken) => {
      if (taken) setText((now) => (now === sent ? "" : now));
    });
  };
  // A message waits for the reply's changes to be applied or discarded: the card's buttons, which it
  // waits on, keep their room in the conversation, and the message gives way (#3134).
  const changesWait = waiting?.afterChanges === true;
  const oneRow =
    refused !== undefined || newFailed || siteUnkept ? ONE_ROW.besideFailure : ONE_ROW.usual;
  // A message waits, with changes to apply or something that couldn't be done, which can take two
  // lines to say: a short panel has room for both only with one line for the box (#3085), below.
  const crowded =
    waiting !== undefined &&
    (changesWait || stopFailed || newFailed || siteUnkept || answerFailed !== undefined);
  return (
    // Sized by its slot, so the box's limit can be a third of its height (#2648): every place the
    // panel is drawn gives it a definite height (the panel tabs' content, a story's panel).
    <div className="flex h-full min-h-0 flex-col [container-type:size]">
      <div className="flex items-start gap-2 border-b border-border p-2">
        <div className="min-w-0 flex-1">
          <MonthReadout month={status.month} />
        </div>
        <div className="flex flex-col items-end gap-1">
          <Button
            size="sm"
            variant="ghost"
            // Off while it replies, which the conversation shows, and before anything is said.
            unavailable={
              (replying !== undefined && reason("assistant.replying.reason")) ||
              (turns.length === 0 && reason("assistant.newConversation.empty"))
            }
            onClick={() => void model.newConversation()}
          >
            <PlusIcon aria-hidden />
            {t("assistant.newConversation")}
          </Button>
          {/* This site's yes taken back (AIA-6): asked only where requests leave this computer. */}
          {reach.kind === "this-computer" ? null : (
            <Button
              size="sm"
              variant="ghost"
              unavailable={replying !== undefined && reason("assistant.replying.reason")}
              onClick={() => void model.answerSite(false)}
            >
              {t("assistant.site.stop")}
            </Button>
          )}
        </div>
      </div>
      {/*
        Stop Using couldn't be kept (#2749), or New Conversation made (#3085): said under the
        controls, which stay where they are.
      */}
      {siteUnkept || newFailed ? (
        <div className="flex flex-col gap-1 border-b border-border px-2 py-1.5">
          {newFailed ? (
            <ErrorText role="alert" message={t("assistant.newConversation.failed")} />
          ) : null}
          {siteUnkept ? <ErrorText role="alert" message={t("assistant.site.stop.failed")} /> : null}
        </div>
      ) : null}
      <div
        {...conversation}
        // Reached by keyboard, as it scrolls with nothing to focus when a reply has no buttons yet
        // (axe's scrollable-region-focusable), as at 960 × 600 while a message waits (#2648).
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region reached by keyboard
        tabIndex={0}
        className={cn(
          "flex-1 overflow-auto outline-none focus-visible:focus-ring-inset",
          // At its foot, where it's kept, that's the card's buttons and the space under them.
          changesWait ? "min-h-[44px]" : "min-h-0",
        )}
      >
        <ConversationView
          turns={turns}
          provider={status.provider}
          onOpenLink={props.onOpenLink}
          asked={(turn) =>
            turns
              .find((each) => each.replyId === turn.replyId)
              ?.questions.map((question) => (
                <QuestionCard
                  key={question.callId}
                  question={question.question}
                  answers={question.answers}
                  answer={question.answer}
                  waiting={pending?.callId === question.callId}
                  busy={answering !== undefined}
                  note={note.callId === question.callId ? note.text : ""}
                  onNote={(written) => setNote({ callId: question.callId, text: written })}
                  onAnswer={(answer) => void model.answer(turn.replyId, question.callId, answer)}
                />
              ))
          }
          afterReply={(turn) => {
            // What the person can do about the last reply's error (5.20, OL-5): an older one's
            // moment has passed.
            if (turn.state === "failed") {
              const last = turns.at(-1);
              if (last?.replyId !== turn.replyId) return null;
              // Sent again whole, a message would make again what the reply made before it
              // failed (the model hears earlier replies as text): Try Again only if it made none.
              const madeNone = last.steps.length === 0 && last.held.length === 0;
              return (
                <ErrorActions
                  actions={errorActions(turn.error, status.provider)}
                  onRetry={
                    replying === undefined && madeNone
                      ? () => void model.send(turn.message, props.context())
                      : undefined
                  }
                  onSettings={props.onOpenSettings}
                  onCredits={props.onOpenCredits}
                />
              );
            }
            const shown = turns.find((each) => each.replyId === turn.replyId);
            if (shown === undefined || turn.state !== "done") return null;
            // What to ask next (5.17), under the last reply only: sending anything starts another,
            // and they go. Not while its changes wait to be applied (6.9e), or once dropped.
            const next =
              turns.at(-1)?.replyId === turn.replyId &&
              replying === undefined &&
              waiting === undefined &&
              shown.held.length === 0 &&
              shown.heldOutcome === undefined ? (
                <SuggestedNext
                  suggestions={shown.suggestions}
                  busy={suggesting}
                  onSend={(suggestion) => {
                    setSuggesting(true);
                    void model
                      .send(suggestion, props.context())
                      .finally(() => setSuggesting(false));
                  }}
                />
              ) : null;
            const review = (() => {
              if (kept.has(turn.replyId)) return null;
              // Review before applying (6.9e): its changes wait for the person, or were dropped.
              if (shown.held.length > 0 || shown.heldOutcome !== undefined) {
                return (
                  <HeldCard
                    held={shown.held}
                    links={shown.links}
                    outcome={shown.heldOutcome}
                    problem={shown.heldProblem}
                    applying={applying === turn.replyId}
                    onApply={() => void model.applyHeld(turn.replyId)}
                    onDiscard={() => void model.discardHeld(turn.replyId)}
                  />
                );
              }
              const { steps } = shown;
              const refusedChanges = shown.refused ?? [];
              if (steps.length === 0 && refusedChanges.length === 0) return null;
              const ids = steps.map((step) => step.entryId);
              return (
                <ReviewCard
                  steps={steps}
                  links={shown.links}
                  refused={refusedChanges}
                  undo={replyUndo(position, ids)}
                  onKeep={() => setKept(new Set([...kept, turn.replyId]))}
                  onUndo={() => {
                    // Read again: the history may have changed since the card was drawn.
                    const now = replyUndo(history.state.getState(), ids);
                    if (now.kind === "undo") history.jumpTo(now.to);
                  }}
                  // Version History lists the safety version, known here or not.
                  onOpenVersions={props.onOpenVersions}
                  onShowStep={props.onShowStep}
                  holdsExample={props.holdsExample}
                />
              );
            })();
            // Under the last whole reply that wrote it: an earlier one's row moves there. One that
            // failed shows none, so what it changed stays said where it was.
            const written = shown.steps
              .flatMap(({ component }) => component ?? [])
              .filter(
                (type) =>
                  turns.findLast(
                    ({ state, steps }) =>
                      state === "done" && steps.some((step) => step.component === type),
                  )?.replyId === turn.replyId,
              );
            return (
              <>
                {review}
                {props.toKeep([...new Set(written)]).map(({ id, name, isPlaced, canReview }) => (
                  <div
                    key={id}
                    className="flex flex-col items-start gap-1.5 text-xs [overflow-wrap:anywhere]"
                  >
                    {isPlaced ? <p className="m-0">{t("ai.component.keepNew", { name })}</p> : null}
                    {canReview ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-auto min-h-7 max-w-full text-left whitespace-normal"
                        onClick={() => props.onReview(id)}
                      >
                        {t("componentReview.open", { name })}
                      </Button>
                    ) : null}
                  </div>
                ))}
                {next}
              </>
            );
          }}
        />
      </div>
      {/* A question asked (5.16) is said once: the conversation is busy while the reply runs. */}
      <p role="status" className="sr-only">
        {pending === undefined
          ? ""
          : t("assistant.question.announce", { question: pending.question })}
      </p>
      {refused === undefined ? null : (
        <div className="flex flex-col gap-1 px-3 pb-1">
          <AssistantError code={refused} provider={status.provider} />
          {/* The refused message stays in the box: Try Again sends it (5.20). */}
          <ErrorActions
            actions={errorActions(refused, status.provider)}
            onRetry={replying === undefined ? send : undefined}
            onSettings={props.onOpenSettings}
            onCredits={props.onOpenCredits}
          />
        </div>
      )}
      {/* Stop, or an answer to its question, that didn't reach main (#3085). */}
      {stopFailed || answerFailed !== undefined ? (
        <div className="flex flex-col gap-1 px-3 pb-1">
          {stopFailed ? <ErrorText role="alert" message={t("assistant.stop.failed")} /> : null}
          {answerFailed === undefined ? null : (
            <ErrorText
              role="alert"
              message={t(
                answerFailed === "failed"
                  ? "assistant.question.failed"
                  : "assistant.question.failed.notAsked",
              )}
            />
          )}
        </div>
      ) : null}
      {/*
        Short of room, the waiting message gives way, to a line, and scrolls inside itself, so the
        panel never scrolls (#2648). The box keeps to its three lines meanwhile: below. While it waits
        for changes to be applied, its text has a line at most, and none in a short panel, where it's
        one row ({@link ONE_ROW}): Edit has the whole of it.
      */}
      {waiting === undefined ? null : (
        <section
          aria-label={t("assistant.waiting.label")}
          className={cn(
            "mx-2 mt-2 flex min-h-0 flex-col gap-1 overflow-y-auto rounded-md border border-border bg-muted p-2 text-sm",
            changesWait && oneRow.row,
          )}
        >
          <p
            className={cn(
              "m-0 text-xs font-semibold text-muted-foreground",
              changesWait && oneRow.heading,
            )}
          >
            {t(changesWait ? "assistant.waiting.afterChanges" : "assistant.waiting.title")}
          </p>
          <p
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region reached by keyboard
            tabIndex={0}
            className={cn(
              "m-0 min-h-[1lh] overflow-y-auto whitespace-pre-wrap rounded-sm outline-none [overflow-wrap:anywhere] focus-visible:focus-ring-inset",
              changesWait ? ["max-h-[1lh]", oneRow.text] : "max-h-[4lh]",
            )}
          >
            {waiting.text}
          </p>
          <div className="ml-auto flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => model.removeWaiting()}>
              {t("assistant.waiting.remove")}
            </Button>
            <Button size="sm" variant="outline" onClick={() => model.editWaiting()}>
              {t("assistant.waiting.edit")}
            </Button>
          </div>
        </section>
      )}
      <form
        className="flex flex-col gap-2 border-t border-border p-2"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <Textarea
          ref={box}
          aria-label={t("assistant.message")}
          placeholder={t("assistant.messagePlaceholder")}
          value={text}
          // Grows with its text (#2648) from three lines, to a third of the panel, then scrolls
          // inside itself. While a message waits it keeps to its three lines (its minimum height
          // wins over `max-h-0`): the panel at 960 × 600 hasn't room for both to grow. With
          // changes to apply or a failure to say as well, it's one line in a panel up to 352 px
          // tall: three lines need about 334, and the panel is 307 at 960 × 600.
          grow
          rows={3}
          className={cn(
            waiting === undefined ? "max-h-[33cqh]" : "max-h-0",
            // Over the minimum height that `grow` sets on the element itself.
            crowded && "[@container(max-height:352px)]:min-h-[calc(1lh+var(--spacing)*2+2px)]!",
          )}
          onChange={(event) => setText(event.currentTarget.value)}
          onKeyDown={(event) => {
            // Enter sends; Shift+Enter is a new line. Not while an input method composes a word:
            // its Enter confirms the word (keyCode 229 where isComposing isn't set).
            const composing = event.nativeEvent.isComposing || event.keyCode === 229;
            if (event.key === "Enter" && !event.shiftKey && !composing) {
              event.preventDefault();
              send();
            }
          }}
        />
        <div className="flex flex-wrap items-center justify-end gap-2">
          {/* Example requests to try (5.21, OL-8). */}
          <Button
            size="sm"
            variant="link"
            type="button"
            className="mr-auto"
            onClick={props.onOpenExamples}
          >
            {t("assistant.examples.open")}
          </Button>
          {replying === undefined ? (
            <Button
              size="sm"
              type="submit"
              unavailable={text.trim() === "" && reason("assistant.send.empty")}
            >
              {t("assistant.send")}
            </Button>
          ) : (
            <>
              <Button size="sm" variant="outline" type="button" onClick={() => void model.stop()}>
                {t("assistant.stop")}
              </Button>
              {/* An answer to its question (5.16); else held, and sent once it finishes (5.19). */}
              <Button
                size="sm"
                type="submit"
                unavailable={
                  (text.trim() === "" && reason("assistant.send.empty")) ||
                  (answering !== undefined && reason("assistant.answering.reason"))
                }
              >
                {t(pending === undefined ? "assistant.sendAfter" : "assistant.question.send")}
              </Button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}
