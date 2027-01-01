import {
  Button,
  cn,
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ScrollArea,
  Textarea,
  UnsavedChanges,
} from "@webforge/editor-ui";
import { plural, t } from "@webforge/i18n";
import { useId, useRef, useState } from "react";
import type { AssistantStatus } from "../../shared/ipc/assistant.js";
import { ignoreSecondClick } from "../shell/double-click.js";
import type { BusinessText } from "./business-draft.js";
import { type BusinessProgress, isWritten } from "./business-parts.js";
import { SiteConsent } from "./Consent.js";
import { ErrorActions } from "./ErrorActions.js";
import { errorMessage, isForSettings, laterPartMessage, stoppedBy } from "./error-actions.js";
import type { DraftState } from "./use-draft.js";

/** Props of {@link BusinessDraftDialog}. */
export type BusinessDraftDialogProps = {
  readonly open: boolean;
  /** The texts to write, and the words written so far. */
  readonly progress: BusinessProgress;
  /** The state of the part asked for last. */
  readonly state: DraftState;
  /** The person stopped the writing part-way (#3155). */
  readonly stopped: boolean;
  /** The assistant's status, once the person has changed its settings from here; otherwise null. */
  readonly changedTo: AssistantStatus | null;
  /** For each drafted text, whether it holds an example (#1228): listed for the person to check. */
  readonly examples?: readonly boolean[] | undefined;
  readonly onSiteAnswer: (allowed: boolean) => void;
  /** The person's `word` for the text `index`: empty for one that keeps the template's. */
  readonly onWord: (index: number, word: string) => void;
  /** Opens the assistant's settings, over this. */
  readonly onSettings: () => void;
  /** Stops the writing, and keeps what's written. */
  readonly onStop: () => void;
  /** Asks for the parts that aren't written. */
  readonly onRest: () => void;
  readonly onUse: () => void;
  readonly onAgain: () => void;
  readonly onCancel: () => void;
};

/** What a text is found by in the list: its place in the site. */
const keyOf = ({ pageId, nodeId, field, item }: BusinessText) =>
  [pageId, nodeId, field, item?.id, item?.field].join("/");

/** What's said once the settings are `status`: what stops the assistant now, or how to go on (#3181). */
function afterChange(status: AssistantStatus, partsWritten: number): string {
  const now = stoppedBy(status);
  if (now !== undefined) return errorMessage(now, status.provider);
  return t(
    partsWritten > 0
      ? "assistant.business.settingsChangedRest"
      : "assistant.business.settingsChanged",
  );
}

/** What the dialog says of the writing, above the words; undefined once it's all written. */
function messageFor(
  { parts, partsWritten }: BusinessProgress,
  state: DraftState,
  stopped: boolean,
  changedTo: AssistantStatus | null,
): string | undefined {
  if (stopped) return t("assistant.business.stopped");
  switch (state.step) {
    case "denied":
      // Still so wherever requests leave this computer: the answer is the site's.
      if (changedTo === null || changedTo.reach !== "this-computer") {
        return t("assistant.siteDenied");
      }
      return afterChange(changedTo, partsWritten);
    case "failed": {
      // The button after a later part is Write the Rest, not Try Again.
      const say = partsWritten > 0 ? laterPartMessage : errorMessage;
      if (changedTo === null) return say(state.error, state.provider);
      return afterChange(changedTo, partsWritten);
    }
    case "writing": {
      const at = { part: partsWritten + 1, parts: parts.length };
      if (partsWritten > 0) return t("assistant.business.writingRest", at);
      return parts.length > 1
        ? t("assistant.business.writingFirst", at)
        : t("assistant.business.writing");
    }
    default:
      return undefined;
  }
}

/**
 * The home and About pages' words the assistant drafted from the quick start's *Tell us about your
 * business* (QS-7, #873), for review: each text in a box the person can change, under where it
 * goes. Nothing changes until *Use These*; Cancel keeps the template's words. Asks this site's
 * question first if it hasn't been asked (ADR 0026 §4).
 *
 * The words come in parts (#3155). Those written can be read while the rest are, and changed once
 * the writing ends: finished, stopped or failed. The texts not written are then listed after them.
 *
 * *Stop Writing* is beside the message, never among the buttons below: whichever took its place
 * there would get a double-click's second click, or one made just as the writing ended, and *Keep
 * the Template's Words* throws the words away without asking. *Try Again* and the site's *Use on This
 * Site* leave a shorter dialog, so their second click lands outside it, which closes it only once all
 * the words are written: the business's description is given once, so they can't be asked for again.
 *
 * A failure that _Settings › Assistant_ puts right, or a no to this site's question, which a model on
 * this computer doesn't ask, has its button under the message (#3181), as this
 * dialog covers every other way there.
 */
export function BusinessDraftDialog(props: BusinessDraftDialogProps) {
  const { state, progress, stopped } = props;
  const { texts, words, draft } = progress;
  const id = useId();
  const messageText = useRef<HTMLDivElement>(null);
  const writing = state.step === "writing" && !stopped;
  const some = words.length > 0;
  const finished = some && isWritten(progress);
  // Stopped or failed part-way, with words to use.
  const cutShort = some && !finished && !writing;
  const changed = words.some((word, index) => word !== (draft.texts[index] ?? ""));
  // What wasn't written can be asked for again, a no to this site's question included.
  const unanswered = state.step === "failed" || state.step === "denied";
  const left = cutShort ? texts.slice(words.length) : [];
  // How many drafted texts hold an example (#1228), listed above them once they've all come.
  const exampleCount = writing ? 0 : (props.examples?.filter(Boolean).length ?? 0);
  // Once there's been one, its place is kept until more are written: the list below stays still as the
  // person corrects the last.
  const [hadExamples, setHadExamples] = useState(false);
  if (hadExamples ? !some || writing : exampleCount > 0) setHadExamples(!hadExamples);
  const message = messageFor(progress, state, stopped, props.changedTo);
  return (
    <Dialog
      open={props.open}
      onOpenChange={(next) => {
        if (!next) props.onCancel();
      }}
    >
      <DialogContent
        className="flex max-h-[min(44rem,var(--dialog-fit-height))] flex-col sm:max-w-2xl"
        onInteractOutside={(event) => {
          if (!finished) event.preventDefault();
        }}
      >
        {/* Words written, and the rest not; or, once they all are, one the person changed: an
            untouched draft that's finished closes at once (#1439). */}
        <UnsavedChanges
          changed={some && (!finished || changed)}
          question={
            changed
              ? undefined
              : {
                  title: t("assistant.business.discard.title"),
                  description: t("assistant.business.discard.description"),
                }
          }
        />
        <DialogHeader>
          <DialogTitle>{t("assistant.business.title")}</DialogTitle>
          <DialogDescription>
            {t(finished ? "assistant.business.about" : "assistant.business.aboutWriting")}
          </DialogDescription>
        </DialogHeader>
        {state.step === "site" ? (
          <SiteConsent site={state.site} reach={state.reach} onAnswer={props.onSiteAnswer} />
        ) : message === undefined ? null : (
          <div
            className={cn(
              "flex items-start gap-3 rounded-md border border-border p-2 text-sm",
              some ? undefined : "min-h-16",
            )}
          >
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div
                ref={messageText}
                role={writing || stopped ? "status" : "alert"}
                tabIndex={-1}
                className="flex flex-col gap-1 rounded-sm outline-none [overflow-wrap:anywhere] focus-visible:focus-ring"
              >
                <p className="m-0">{message}</p>
                {cutShort ? <p className="m-0">{t("assistant.business.someWritten")}</p> : null}
              </div>
              {!stopped &&
              (state.step === "denied" ||
                (state.step === "failed" && isForSettings(state.error))) ? (
                <ErrorActions actions={["settings"]} onSettings={props.onSettings} />
              ) : null}
            </div>
            {writing && some ? (
              <Button
                variant="outline"
                className="shrink-0"
                onClick={() => {
                  // This button goes: the focus stays by what it did, on the message that says so.
                  messageText.current?.focus();
                  props.onStop();
                }}
              >
                {t("assistant.business.stop")}
              </Button>
            ) : null}
          </div>
        )}
        {some && state.step !== "site" ? (
          <ScrollArea className="min-h-0 flex-1">
            {hadExamples ? (
              <p
                className={cn(
                  "m-0 mb-3 rounded-md border border-border bg-muted p-2 text-sm",
                  exampleCount === 0 && "invisible",
                )}
              >
                {plural("assistant.business.examples", Math.max(1, exampleCount))}
              </p>
            ) : null}
            <ol className="m-0 flex list-none flex-col gap-3 p-px">
              {texts.slice(0, words.length).map((text, index) => (
                <li key={keyOf(text)}>
                  <span className="flex items-center gap-2">
                    {/* As tall as the badge, its edges too: the row stays as the badge goes. */}
                    <label
                      htmlFor={`${id}-${index}`}
                      className="border-y border-transparent text-xs font-semibold"
                    >
                      {text.role}
                    </label>
                    {props.examples?.[index] === true ? (
                      <span
                        id={`${id}-${index}-example`}
                        className="rounded-sm border border-border px-1.5 text-xs font-semibold"
                      >
                        {t("assistant.business.example")}
                      </span>
                    ) : null}
                  </span>
                  <Textarea
                    id={`${id}-${index}`}
                    aria-describedby={
                      props.examples?.[index] === true ? `${id}-${index}-example` : undefined
                    }
                    value={words[index]}
                    rows={text.rich ? 4 : 2}
                    readOnly={writing}
                    // The fill of a box that's off, but its edge and words as clear as ever: it can
                    // be reached and read.
                    className={cn("h-auto resize-y", writing && "bg-muted")}
                    onChange={(event) => props.onWord(index, event.currentTarget.value)}
                  />
                </li>
              ))}
            </ol>
            {left.length === 0 ? null : (
              <section aria-labelledby={`${id}-left`} className="mt-4 p-px">
                <h3 id={`${id}-left`} className="m-0 mb-2 text-sm font-semibold">
                  {t("assistant.business.left")}
                </h3>
                <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
                  {left.map((text) => (
                    <li key={keyOf(text)} className="[overflow-wrap:anywhere]">
                      <span className="block text-xs font-semibold">{text.role}</span>
                      <span className="whitespace-pre-line text-muted-foreground">
                        {text.sample}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </ScrollArea>
        ) : null}
        {/* The settings' Close is over these buttons: its second click would throw the words away. */}
        <DialogFooter onClickCapture={ignoreSecondClick}>
          {cutShort && (stopped || unanswered) ? (
            <Button key="rest" variant="outline" onClick={props.onRest}>
              {t("assistant.business.rest")}
            </Button>
          ) : finished || unanswered ? (
            <Button key="again" variant="outline" onClick={props.onAgain}>
              {t("assistant.rewrite.again")}
            </Button>
          ) : null}
          <DialogCancel onClick={props.onCancel}>{t("assistant.business.keep")}</DialogCancel>
          {some && !writing && state.step !== "site" ? (
            <Button onClick={props.onUse}>{t("assistant.business.use")}</Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
