import type { EditorSession } from "../editor/editor-session.js";
import type { LoadedSite } from "./load-site.js";
import { SaveStatus } from "./SaveStatus.js";
import type { SavingFirst } from "./save-triggers.js";
import { type AutosaveApi, useAutosave } from "./use-autosave.js";

/** Props of {@link AutosaveStatus}. */
export type AutosaveStatusProps = {
  readonly session: EditorSession;
  /** The site as read at start-up; nothing is saved when it is `undefined` or in memory only. */
  readonly loaded: LoadedSite | undefined;
  /** Saves the site; injectable for tests. Defaults to the preload API. */
  readonly api?: AutosaveApi;
  /** When a change waits for a version before it's made (4.6), which a save main asks for awaits. */
  readonly siteWide: SavingFirst;
};

/**
 * Autosaves the session's site and shows "Saved" / "Saving…" (P2). Self-contained, so the shell
 * only mounts it where the save status belongs (the title bar's second row, UR-16).
 */
export function AutosaveStatus({ session, loaded, api, siteWide }: AutosaveStatusProps) {
  const status = useAutosave(session, loaded, api, siteWide);
  return status === undefined ? null : <SaveStatus status={status} />;
}
