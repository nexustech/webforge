import { useEffect, useEffectEvent, useState } from "react";
import type { EditorSession } from "../editor/editor-session.js";
import { useDocument } from "../editor/use-document.js";
import { reportFailure } from "../log.js";
import { BusinessDraftDialog } from "./BusinessDraftDialog.js";
import { businessTexts, draftExamples, keepBusinessWords } from "./business-draft.js";
import { type BusinessProgress, restOf, startProgress, withWord } from "./business-parts.js";
import { type DraftApi, useAssistantStatus, useDraft } from "./use-draft.js";

/** Props of {@link BusinessDraftHost}. */
export type BusinessDraftHostProps = {
  readonly session: EditorSession;
  readonly api: DraftApi;
  /** Takes the quick start's *Tell us about your business* for this opening, once (main's). */
  readonly takeAbout: (sessionId: string) => Promise<string | null>;
  /** The open site's session in main. */
  readonly sessionId: string;
};

/**
 * The quick start's business step, once its site has opened (QS-7, #873): with what the person
 * told it about their business, and while the assistant is on, the assistant drafts the home and
 * About pages' words, asking this site's question first. It's asked for them in parts, one after
 * another (#3155), and what's written stays if a later one fails or is stopped. The person reviews
 * and changes them, and *Use These* keeps them as one undo step; Cancel keeps the template's.
 */
export function BusinessDraftHost({ session, api, takeAbout, sessionId }: BusinessDraftHostProps) {
  const status = useAssistantStatus(api);
  const siteName = useDocument(session, (site) => site.settings.general.name);
  const draft = useDraft(api, sessionId, siteName, status);
  // The paragraph, until the draft of it starts; then how far that has got, while it's shown.
  const [about, setAbout] = useState<string | null>(null);
  const [progress, setProgress] = useState<BusinessProgress | null>(null);
  const [stopped, setStopped] = useState(false);

  // Main gives it once, to this opening's editor; a page that loads again gets none.
  useEffect(() => {
    Promise.resolve()
      .then(() => takeAbout(sessionId))
      .then(
        (text) => {
          if (typeof text === "string") setAbout(text);
        },
        (error: unknown) => reportFailure("assistant.business", error),
      );
  }, [takeAbout, sessionId]);

  const site = () => session.history.document.getState();
  /** Asks for the parts of `from` that aren't written, one after another. */
  const write = (from: BusinessProgress) => {
    setProgress(from);
    setStopped(false);
    const rest = restOf(site, from, setProgress);
    if (rest !== undefined) void draft.askFor(rest);
  };
  const start = useEffectEvent((text: string) => {
    setAbout(null);
    if (status?.enabled !== true) return;
    const texts = businessTexts(site(), session.library);
    if (texts.length > 0) write(startProgress(texts, text));
  });
  // Once main has said whether the assistant is on and how it's reached: the site's question
  // depends on it.
  const known = status !== null;
  useEffect(() => {
    if (about !== null && known) start(about);
  }, [about, known]);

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
      examples={draftExamples(site(), progress.texts, progress.draft, progress.words)}
      onSiteAnswer={draft.answerSite}
      onWord={(index, word) => setProgress(withWord(progress, index, word))}
      onStop={() => {
        draft.close();
        setStopped(true);
      }}
      onRest={() => write(progress)}
      onUse={() => {
        const words = progress.words.map((word) => word.trim());
        keepBusinessWords(session, progress.texts, words, progress.draft);
        close();
      }}
      onAgain={() => write(startProgress(progress.texts, progress.draft.told))}
      onCancel={close}
    />
  );
}
