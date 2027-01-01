import { toast, UNTIL_CLOSED } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { useEffect, useEffectEvent, useState } from "react";
import type { AssistantStatus } from "../../shared/ipc/assistant.js";
import type { EditorSession } from "../editor/editor-session.js";
import { useDocument } from "../editor/use-document.js";
import { reportFailure } from "../log.js";
import { BusinessDraftDialog } from "./BusinessDraftDialog.js";
import { businessTexts, draftExamples, keepBusinessWords } from "./business-draft.js";
import { type BusinessProgress, restOf, startProgress, withWord } from "./business-parts.js";
import { mayPutRight } from "./error-actions.js";
import { type DraftApi, type DraftState, useAssistantStatus, useDraft } from "./use-draft.js";

/** Props of {@link BusinessDraftHost}. */
export type BusinessDraftHostProps = {
  readonly session: EditorSession;
  readonly api: DraftApi;
  /** Takes the quick start's *Tell us about your business* for this opening, once (main's). */
  readonly takeAbout: (sessionId: string) => Promise<string | null>;
  /** The open site's session in main. */
  readonly sessionId: string;
  /** Opens the assistant's settings, over the dialog. */
  readonly onSettings: () => void;
};

/**
 * The quick start's business step, once its site has opened (QS-7, #873): with what the person
 * told it about their business, and while the assistant is on, the assistant drafts the home and
 * About pages' words, asking this site's question first. It's asked for them in parts, one after
 * another (#3155), and what's written stays if a later one fails or is stopped. The person reviews
 * and changes them, and *Use These* keeps them as one undo step; Cancel keeps the template's.
 * The assistant's settings open over it (#3181), so what's written and said is here to go on from.
 */
export function BusinessDraftHost({
  session,
  api,
  takeAbout,
  sessionId,
  onSettings,
}: BusinessDraftHostProps) {
  const { status, isUnread } = useAssistantStatus(api);
  const siteName = useDocument(session, (site) => site.settings.general.name);
  const draft = useDraft(api, sessionId, siteName, status);
  // The paragraph, or that it couldn't be read (#3138), until that's acted on; then how far its
  // draft has got, while it's shown.
  const [about, setAbout] = useState<{ readonly text: string } | "unread" | null>(null);
  const [progress, setProgress] = useState<BusinessProgress | null>(null);
  const [stopped, setStopped] = useState(false);
  // The failure the person opened the settings from, with the status then: only one since is their
  // doing. Main sends one as it counts what a cut request cost, too.
  const [settingsFrom, setSettingsFrom] = useState<{
    readonly state: DraftState;
    readonly status: AssistantStatus | null;
    /** Something since may have put it right: what it said is no longer said. */
    readonly changed: boolean;
  } | null>(null);

  // Main gives it once, to this opening's editor; a page that loads again gets none.
  useEffect(() => {
    Promise.resolve()
      .then(() => takeAbout(sessionId))
      .then(
        (text) => {
          if (typeof text === "string") setAbout({ text });
        },
        (error: unknown) => {
          // said: assistant.business.readFailed
          reportFailure("assistant.business", error);
          setAbout("unread");
        },
      );
  }, [takeAbout, sessionId]);

  const site = () => session.history.document.getState();
  /**
   * Asks for the parts of `from` that aren't written, one after another; `pressed` when the person
   * asked for them, which asks a site that said no again (#3212).
   */
  const write = (from: BusinessProgress, pressed: boolean) => {
    setProgress(from);
    setStopped(false);
    const rest = restOf(site, from, setProgress);
    if (rest !== undefined) void draft.askFor(rest, pressed);
  };
  const start = useEffectEvent((read: NonNullable<typeof about>) => {
    setAbout(null);
    // With the assistant off, nothing would have been drafted, so nothing is missed.
    if (status?.enabled === false) return;
    // Nor can it be drafted without knowing how the assistant is reached.
    if (read === "unread" || status === null) {
      toast.error(t("assistant.business.readFailed"), UNTIL_CLOSED);
      return;
    }
    const texts = businessTexts(site(), session.library);
    if (texts.length > 0) write(startProgress(texts, read.text), false);
  });
  // Once main has said whether the assistant is on and how it's reached, which the site's question
  // depends on, or that couldn't be read.
  const known = status !== null || isUnread;
  useEffect(() => {
    if (about !== null && known) start(about);
  }, [about, known]);

  // Each status as it comes: a key replaced can look like a cost counted, and be followed by a
  // change of the limit alone.
  if (settingsFrom?.state === draft.state && settingsFrom.status !== status) {
    const { state, status: was } = settingsFrom;
    const changed =
      settingsFrom.changed || state.step !== "failed" || mayPutRight(state.error, was, status);
    setSettingsFrom({ state, status, changed });
  }

  if (progress === null) return null;
  const close = () => {
    draft.close();
    setProgress(null);
  };
  return (
    <BusinessDraftDialog
      open
      progress={progress}
      state={draft.state}
      stopped={stopped}
      changedTo={settingsFrom?.state === draft.state && settingsFrom.changed ? status : null}
      examples={draftExamples(site(), progress.texts, progress.draft, progress.words)}
      onSiteAnswer={draft.answerSite}
      onWord={(index, word) => setProgress(withWord(progress, index, word))}
      onSettings={() => {
        // As first opened: opened again, what stopped it then is still not what's said.
        if (settingsFrom?.state !== draft.state) {
          setSettingsFrom({ state: draft.state, status, changed: false });
        }
        onSettings();
      }}
      onStop={() => {
        draft.close();
        setStopped(true);
      }}
      onRest={() => write(progress, true)}
      onUse={() => {
        const words = progress.words.map((word) => word.trim());
        keepBusinessWords(session, progress.texts, words, progress.draft);
        close();
      }}
      onAgain={() => write(startProgress(progress.texts, progress.draft.told), true)}
      onCancel={close}
    />
  );
}
