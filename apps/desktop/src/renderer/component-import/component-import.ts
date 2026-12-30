import { t } from "@webforge/i18n";
import {
  type ComponentDraft,
  type ComponentId,
  type ComponentProblem,
  oneLine,
  type SiteDoc,
  type StoredComponent,
} from "@webforge/model";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { ChosenComponentFile, ComponentsApi } from "../../shared/ipc/components.js";
import type { CodeTrust } from "../editor/code-trust.js";
import type { EditorSession } from "../editor/editor-session.js";
import { createGenerations } from "../editor/generations.js";
import { addComponent } from "../editor/site-components.js";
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
      /** The code is being trusted, or added. */
      readonly busy: boolean;
      /** What didn't work of adding it: nothing was added. */
      readonly failed?: "trust" | "add";
    }
  /** This very code is in the site already. */
  | (Match & { readonly step: "already" })
  /** Another by this name is in the site, for the same place. */
  | (Match & { readonly step: "sameName" });

/** What {@link createComponentImport} works with. */
export type ComponentImportDeps = {
  readonly api: Pick<ComponentsApi, "chooseFile" | "check">;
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
  /** *Keep the Code and Add*: trusts the text that was checked, then adds it, in one step. */
  keepAndAdd(): Promise<void>;
  /** Closes the dialog, with nothing added. Not while the code is being trusted, which is quick. */
  close(): void;
};

/** A name as it's compared: as the Add panel shows it, whatever its case. */
const compared = (name: string) => shownName(name).toLocaleLowerCase();

/** What `site` has that `draft` matches: the same code, or another by its name for its place. */
function matchIn(
  site: SiteDoc,
  draft: ComponentDraft,
): (Match & { readonly step: "already" | "sameName" }) | undefined {
  const all = Object.values(site.components);
  const { label, place } = draft.descriptor;
  const same = all.find(({ source }) => source === draft.source);
  const found =
    same ??
    all.find(
      ({ descriptor }) =>
        descriptor.place === place && compared(descriptor.label) === compared(label),
    );
  if (found === undefined) return undefined;
  return {
    step: same === undefined ? "sameName" : "already",
    id: found.id,
    name: shownName(found.descriptor.label),
    place: found.descriptor.place,
  };
}

/** A name from a file, in one line with nothing in it that hides or turns the words round it. */
const shownName = (name: string) => oneLine(name, 260);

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

  /** Shows `next`, leaving whatever was going to set nothing after. */
  const show = (next: ImportState) => {
    generations.end();
    state.setState(next, true);
  };

  const check = async (picked: PickedFile) => {
    show({ step: "checking", file: picked.name });
    const set = generations.setter();
    try {
      const result = await api.check(sessionId(), picked.source);
      if (result.status === "refused") {
        set.replace({ step: "refused", file: picked.name, problems: result.problems });
      } else if (result.status === "passed") {
        const { draft, warnings } = result;
        set.replace(
          matchIn(site(), draft) ?? {
            step: "passed",
            draft,
            name: shownName(draft.descriptor.label),
            // A form comes first: visitors would lose the most by it.
            warnings: warnings.toSorted(
              (a, b) => Number(b.code === "form") - Number(a.code === "form"),
            ),
            busy: false,
          },
        );
      } else {
        set.replace({ step: "unchecked", picked });
      }
    } catch (error) {
      reportFailure("componentImport.check", error);
      set.replace({ step: "unchecked", picked });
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
        reportFailure("componentImport.pick", error);
        chosen = { status: "failed", reason: "unknown" };
      } finally {
        picking = false;
      }
      // Cancelled there, whatever the dialog showed stays.
      if (chosen.status === "cancelled") return;
      if (chosen.status === "failed") return show({ step: "notPicked" });
      const name = shownName(chosen.name);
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
      const { draft, name, warnings } = now;
      const idle: ImportState = { step: "passed", draft, name, warnings, busy: false };
      // Another by its name may have come since the check: an AI app's, or an Undo's.
      const match = matchIn(site(), draft);
      if (match !== undefined) return show(match);
      show({ ...idle, busy: true });
      const set = generations.setter();
      if (!(await trust.trustSource(draft.source))) {
        set.replace({ ...idle, failed: "trust" });
        return;
      }
      let came: ReturnType<typeof matchIn>;
      const id = await addComponent(session, draft, {
        kept: true,
        // Asked once more as it's added: trusting it took a moment.
        fits: (latest) => {
          came = matchIn(latest, draft);
          return came === undefined && set.live();
        },
        label: (label) => t("history.addedComponentToPanel", { name: label }),
        announce: true,
      });
      if (id === undefined) {
        set.replace(came ?? { ...idle, failed: "add" });
        return;
      }
      show({ step: "closed" });
      const added = site().components[id];
      if (added !== undefined) onAdded(added.type, added.descriptor.place);
    },
    close() {
      const now = state.getState();
      if (now.step === "passed" && now.busy) return;
      show({ step: "closed" });
    },
  };
}
