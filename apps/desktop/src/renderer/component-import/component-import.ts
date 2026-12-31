import { t } from "@webforge/i18n";
import {
  type ComponentDraft,
  type ComponentId,
  type ComponentProblem,
  oneLine,
  type SiteDoc,
  type StoredComponent,
  sameJson,
  storedComponentType,
} from "@webforge/model";
import { shownComponentName } from "@webforge/site-components";
import { createStore, type StoreApi } from "zustand/vanilla";
import {
  type ChosenComponentFile,
  COMPONENT_FILE_NAME_MAX,
  type ComponentsApi,
} from "../../shared/ipc/components.js";
import { callMain } from "../call-main.js";
import type { CodeTrust } from "../editor/code-trust.js";
import type { EditorSession } from "../editor/editor-session.js";
import { createGenerations } from "../editor/generations.js";
import {
  addComponent,
  changeComponent,
  componentReach,
  fieldsLosing,
} from "../editor/site-components.js";
import { reportFailure } from "../log.js";

/**
 * Adding a section or an element from its code file (C7, #2165, ADR 0028): main reads the file the
 * person picks, its check says what's wrong with it, and nothing joins the site until they choose
 * to keep its code. Only a picked file starts a check: never opening a site, nor showing a page.
 */

/** Why a file can't be read as code at all. */
type UnreadReason = Extract<ChosenComponentFile, { status: "refused" }>["reason"];

/** A file as the person picked it: its name, made safe to show in a sentence, and its text. */
type PickedFile = { readonly name: string; readonly source: string };

/** The one in this site that a file's replaces: another by its name, for the same place. */
type Replaced = {
  readonly id: ComponentId;
  readonly name: string;
  /** How many pages show one. */
  readonly pages: number;
  /** The labels of its fields whose contents go, in part or whole, as the new one can't hold them. */
  readonly losing: readonly string[];
};

/** Something this site has already, that a file's component matches. */
type Match = {
  readonly id: ComponentId;
  readonly name: string;
  readonly place: StoredComponent["descriptor"]["place"];
};

/** What the dialog shows, or `closed`. */
export type ImportState =
  | { readonly step: "closed" }
  /** Main couldn't open a file dialog, or answer. */
  | { readonly step: "notPicked" }
  | { readonly step: "unread"; readonly file: string; readonly reason: UnreadReason }
  | { readonly step: "checking"; readonly file: string }
  /** The check couldn't run, which isn't the file's doing. */
  | { readonly step: "unchecked"; readonly picked: PickedFile }
  | {
      readonly step: "refused";
      readonly file: string;
      readonly problems: readonly ComponentProblem[];
    }
  | {
      readonly step: "passed";
      readonly draft: ComponentDraft;
      readonly name: string;
      readonly warnings: readonly ComponentProblem[];
      /** What it replaces, when it isn't a new one. */
      readonly replaces?: Replaced;
      /** The code is being trusted, or added. */
      readonly busy: boolean;
      /** What didn't work of adding it, or replacing one: the site is as it was. */
      readonly failed?: "trust" | "add";
    }
  /** This very code is in the site already. */
  | (Match & { readonly step: "already" })
  /** The site has more than one by this name for the same place, so which to replace can't be told. */
  | (Omit<Match, "id"> & { readonly step: "severalNamed" });

/** What {@link createComponentImport} works with. */
export type ComponentImportDeps = {
  readonly api: Pick<ComponentsApi, "chooseFile" | "check" | "cancelCheck">;
  readonly session: Pick<EditorSession, "history" | "ui" | "edit" | "sendHeldText">;
  /** This opening of the site, as main knows it (R6). */
  readonly sessionId: () => string;
  readonly trust: Pick<CodeTrust, "trustSource">;
  /** The new one is in the site: the Add panel shows its row. */
  readonly onAdded: (type: string, place: Match["place"]) => void;
};

/** The dialog's controller; see {@link createComponentImport}. */
export type ComponentImport = {
  readonly state: StoreApi<ImportState>;
  /** Opens the system's file dialog, then checks the file picked there. One at a time. */
  pick(): Promise<void>;
  /** *Try Again*: checks the same text once more. */
  checkAgain(): Promise<void>;
  /**
   * *Keep the Code and Add*, or *and Replace*: trusts the text that was checked, then adds it, or
   * puts it in place of the one the dialog named, in one step.
   */
  keepAndAdd(): Promise<void>;
  /**
   * Closes the dialog, with nothing added. While it's being added, that stops: its code may be
   * trusted by then, as the person asked, and it isn't in the site.
   */
  close(): void;
};

/**
 * A name as it's compared: as the Add panel shows it, whatever its case, and however its accents
 * are stored. Only what looks the same: “Team²” isn't “Team2”, and an import by a name replaces the
 * one that has it.
 */
const compared = (descriptor: StoredComponent["descriptor"]) =>
  shownComponentName(descriptor).normalize("NFC").toLocaleLowerCase();

/** What the dialog shows of `draft`, which passed its check, as `site` is now. */
function passedIn(
  site: SiteDoc,
  draft: ComponentDraft,
  warnings: readonly ComponentProblem[],
): Extract<ImportState, { readonly step: "passed" | "already" | "severalNamed" }> {
  const all = Object.values(site.components);
  const { place } = draft.descriptor;
  const same = all.find(({ source }) => source === draft.source);
  if (same !== undefined) {
    const { id, descriptor } = same;
    return { step: "already", id, name: shownComponentName(descriptor), place: descriptor.place };
  }
  const name = shownComponentName(draft.descriptor);
  const [old, another] = all.filter(
    ({ descriptor }) =>
      descriptor.place === place && compared(descriptor) === compared(draft.descriptor),
  );
  if (another !== undefined) return { step: "severalNamed", name, place };
  const passed = { step: "passed", draft, name, warnings, busy: false } as const;
  if (old === undefined) return passed;
  const replaces = {
    id: old.id,
    name: shownComponentName(old.descriptor),
    pages: componentReach(site, old).pages,
    losing: fieldsLosing(site, old, draft.descriptor),
  };
  return { ...passed, replaces };
}

/** The dialog's controller, for the open site. */
export function createComponentImport({
  api,
  session,
  sessionId,
  trust,
  onAdded,
}: ComponentImportDeps): ComponentImport {
  const state = createStore<ImportState>(() => ({ step: "closed" }));
  const generations = createGenerations(state);
  const site = () => session.history.document.getState();
  let picking = false;
  /** The id of the check main is making, until it answers. */
  let checking: string | undefined;

  /** Ends the check under way, if there is one: the next file's would wait for it (#3157). */
  const endCheck = () => {
    if (checking === undefined) return;
    const operationId = checking;
    checking = undefined;
    // silent: nobody waits for it, as main ends every check in time by itself.
    void callMain(() => api.cancelCheck(operationId), { context: "componentImport.cancelCheck" });
  };

  /** Shows `next`, leaving whatever was going to set nothing after. */
  const show = (next: ImportState) => {
    generations.end();
    endCheck();
    state.setState(next, true);
  };

  const check = async (picked: PickedFile) => {
    show({ step: "checking", file: picked.name });
    const set = generations.setter();
    const operationId = crypto.randomUUID();
    checking = operationId;
    try {
      const result = await api.check(sessionId(), operationId, picked.source);
      if (result.status === "refused") {
        set.replace({ step: "refused", file: picked.name, problems: result.problems });
      } else if (result.status === "passed") {
        set.replace(passedIn(site(), result.draft, result.warnings));
      } else {
        set.replace({ step: "unchecked", picked });
      }
    } catch (error) {
      // said: componentImport.failed
      reportFailure("componentImport.check", error);
      set.replace({ step: "unchecked", picked });
    } finally {
      // Another may be under way by now.
      if (checking === operationId) checking = undefined;
    }
  };

  return {
    state,
    async pick() {
      if (picking) return;
      picking = true;
      let chosen: ChosenComponentFile;
      try {
        chosen = await api.chooseFile(sessionId());
      } catch (error) {
        // said: componentImport.failed.pick
        reportFailure("componentImport.pick", error);
        chosen = { status: "failed", reason: "unknown" };
      } finally {
        picking = false;
      }
      // Cancelled there, whatever the dialog showed stays.
      if (chosen.status === "cancelled") return;
      if (chosen.status === "failed") return show({ step: "notPicked" });
      const name = oneLine(chosen.name, COMPONENT_FILE_NAME_MAX);
      if (chosen.status === "refused") {
        return show({ step: "unread", file: name, reason: chosen.reason });
      }
      await check({ name, source: chosen.source });
    },
    async checkAgain() {
      const now = state.getState();
      if (now.step === "unchecked") await check(now.picked);
    },
    async keepAndAdd() {
      const now = state.getState();
      if (now.step !== "passed" || now.busy) return;
      const { draft, name, warnings, replaces } = now;
      // The site may have changed since the dialog said what this does: an AI app's change, or an
      // Undo's. Only what it said is done.
      const nowIn = (latest: SiteDoc) => passedIn(latest, draft, warnings);
      const asSaid = (next: ReturnType<typeof nowIn>) =>
        next.step === "passed" && sameJson(next.replaces ?? null, replaces ?? null);
      const idle = nowIn(site());
      if (idle.step !== "passed" || !asSaid(idle)) return show(idle);
      show({ ...idle, busy: true });
      const set = generations.setter();
      /** Says it wasn't done, or what's so now if the site has changed, its own step included. */
      const notDone = () => {
        const next = nowIn(site());
        set.replace(asSaid(next) ? { ...idle, failed: "add" } : next);
      };
      try {
        if (!(await trust.trustSource(draft.source))) {
          set.replace({ ...idle, failed: "trust" });
          return;
        }
        const label = t(
          replaces === undefined ? "history.addedComponentToPanel" : "history.replacedComponent",
          { name },
        );
        // Asked once more as the step is made: trusting it took a moment, and it may be cancelled.
        const fits = (latest: SiteDoc) => asSaid(nowIn(latest)) && set.live();
        const options = { kept: true, fits, label, announce: true };
        const id =
          replaces === undefined
            ? await addComponent(session, draft, options)
            : (await changeComponent(session, replaces.id, draft, options))
              ? replaces.id
              : undefined;
        if (id === undefined) return notDone();
        set.replace({ step: "closed" });
        // One that's replaced shows on its pages: the Add panel stays as it is.
        if (replaces === undefined) onAdded(storedComponentType(id), draft.descriptor.place);
      } catch (error) {
        // said: componentImport.failed.add, componentImport.failed.replace
        reportFailure("componentImport.add", error);
        notDone();
      }
    },
    close() {
      show({ step: "closed" });
    },
  };
}
