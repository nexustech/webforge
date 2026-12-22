import { t } from "@webforge/i18n/main";
import type { AssistantEvent, ConversationTurn } from "../../shared/ipc/assistant.js";
import { createSaveOnce } from "../save-once.js";

/**
 * The safety version of each conversation (S20, ADR 0026 §1, #2004): a version of the site saved
 * before the conversation's first change, so the person can go back to before the assistant.
 */

/**
 * What came of saving the safety version: `saved` with its id; `held` when one from the last few
 * minutes holds the site from before already; `failed` when none could be saved.
 */
type SafetySave =
  | { readonly status: "saved"; readonly versionId: string }
  | { readonly status: "held" }
  | { readonly status: "failed" };

/** What the safety versions are made with. */
export type SafetyOptions = {
  /** Sends an event to the editor window. */
  readonly emit: (event: AssistantEvent) => void;
  /** Saves a version of `session`'s site named `name` before the assistant's first change (S20). */
  readonly saveVersionBefore: (session: string, name: string) => Promise<SafetySave>;
};

/** Each conversation's safety version, by site. */
export function createSafetyVersions(options: SafetyOptions) {
  /** Each conversation's safety version (S20), by project id, saved before its first change. */
  const safety = createSaveOnce<SafetySave>((saved) => saved.status === "failed");

  /**
   * The conversation's safety version, saved before its first change (S20, ADR 0026 §1): the
   * reply that saved it says so, and keeps it for a panel opened again. Not saved, the command
   * still runs, as an AI app's does.
   */
  const first = async (session: string, project: string, turn: ConversationTurn) => {
    const label = t("assistant.version.before");
    const { result, own } = await safety.run(project, () =>
      options.saveVersionBefore(session, label).catch((): SafetySave => ({ status: "failed" })),
    );
    // Named by the change whose save it was. A recent version that holds the site from before
    // already (`held`) is kept for the conversation, unnamed.
    if (!own || result.status !== "saved") return;
    const { versionId } = result;
    turn.safetyVersion = { versionId, label };
    options.emit({ session, type: "safety-version", replyId: turn.replyId, versionId, label });
  };

  return {
    first,
    /** Forgets `project`'s: a new conversation's first change saves a version of its own. */
    forget: (project: string) => safety.forget(project),
  };
}
