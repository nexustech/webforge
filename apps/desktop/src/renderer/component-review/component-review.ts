import { formatNames, t } from "@webforge/i18n";
import {
  type ComponentId,
  type ComponentProblem,
  eachElement,
  hasPicture,
  type NodeDoc,
  type OwnDrawing,
  type SiteDoc,
  type StoredComponent,
  withoutGonePictures,
} from "@webforge/model";
import { shownComponentName } from "@webforge/site-components";
import { componentOf, fieldsLosing } from "@webforge/site-components/catalogue-data";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { ComponentsApi } from "../../shared/ipc/components.js";
import { drawingOf, hasDied } from "../../shared/own-drawing-answers.js";
import { callMain } from "../call-main.js";
import type { CodeTrust } from "../editor/code-trust.js";
import type { EditorSession } from "../editor/editor-session.js";
import { createGenerations } from "../editor/generations.js";
import { changeComponent } from "../editor/site-components.js";
import { reportFailure } from "../log.js";
import { showsSomething } from "./draft-previews.js";
import { type WhoseCode, whoseCode } from "./whose-code.js";

/** The most names a notice gives, so the longest still fits: the rest are counted. */
const NAMES_MAX = 3;

/** Its picture, as far as it's come. */
export type DraftPicture =
  | { readonly status: "drawing" }
  | {
      /** Drawn, and `shown` once the person can see it: its styles are made in this window. */
      readonly status: "drawn" | "shown";
      readonly drawing: OwnDrawing;
      /** The element it's drawn as: its first use, or none for its starting words. */
      readonly node: NodeDoc | undefined;
      readonly warnings: readonly ComponentProblem[];
    }
  | {
      readonly status: "failed";
      /**
       * What trying again can do: everything (`now`: Webforge couldn't just then, which says nothing
       * of the component), perhaps something (`perhaps`: it hung or crashed, as a busy computer can
       * make a sound one do), or nothing (`no`).
       */
      readonly again: "now" | "perhaps" | "no";
    };

/** What the dialog shows, or `closed`. */
export type ReviewState =
  | { readonly step: "closed" }
  | {
      readonly step: "open";
      /** The version shown: what Keep trusts, and nothing else. */
      readonly component: StoredComponent;
      /** An AI wrote this one while the dialog was open. */
      readonly changed: boolean;
      /** Undefined until main has said what's kept here; `unknown` when it can't. */
      readonly whose: WhoseCode | "unknown" | undefined;
      readonly picture: DraftPicture;
      readonly busy?: "keep" | "discard" | undefined;
      /** What didn't work: the site is as it was. */
      readonly failed?: "keep" | "discard" | undefined;
    };

type Open = Extract<ReviewState, { readonly step: "open" }>;

/** What {@link createComponentReview} works with. */
export type ComponentReviewDeps = {
  readonly api: Pick<ComponentsApi, "drawDraft" | "cancelCheck">;
  readonly session: Pick<EditorSession, "history" | "ui" | "edit" | "sendHeldText" | "writtenCode">;
  /** This opening of the site, as main knows it (R6). */
  readonly sessionId: () => string;
  readonly trust: Pick<CodeTrust, "draftQuestion" | "trustSource" | "untrustedSources">;
  /** Deletes one of the site's own components, asking first when a page has it. */
  readonly remove: (id: ComponentId) => Promise<void>;
  /** Content mode, where nothing is deleted or has its design changed: so nothing is discarded. */
  readonly isLayoutLocked: () => boolean;
};

/** The dialog's controller; see {@link createComponentReview}. */
export type ComponentReview = {
  readonly state: StoreApi<ReviewState>;
  /** *Keep the Code*: trusts the very text that was drawn. No undo step: the site doesn't change. */
  keep(): Promise<void>;
  /** *Discard*: deletes a new one, or puts back the code from before an AI changed it. */
  discard(): Promise<void>;
  /** *Try Again*, for one that may be drawn the next time. */
  drawAgain(): void;
  /** The dialog has `drawing` there to be seen, or couldn't make its styles. */
  pictured(drawing: OwnDrawing, isShown: boolean): void;
  /** *Not Now*: closes the dialog, with nothing changed. */
  close(): void;
  /** Stops following the question and the site. */
  dispose(): void;
};

/** The first element of `type` in `site`, wherever it is. */
function firstUse(site: SiteDoc, type: string): NodeDoc | undefined {
  let found: NodeDoc | undefined;
  eachElement(site, (node) => {
    if (found === undefined && node.type === type) found = node;
  });
  return found;
}

/**
 * The review of a section or an element an AI wrote (C12, #2170, ADR 0028): it opens with the code
 * trust step's question, has main draw the component, and trusts exactly what it showed, or takes
 * it away. It follows the site while it's open: another version from an AI is drawn in its turn, and
 * one that went, or went back to code no AI wrote here, closes it.
 *
 * What may be drawn is main's to say, and what's trusted too: this only shows and asks.
 */
export function createComponentReview({
  api,
  session,
  sessionId,
  trust,
  remove,
  isLayoutLocked,
}: ComponentReviewDeps): ComponentReview {
  const state = createStore<ReviewState>(() => ({ step: "closed" }));
  const generations = createGenerations(state);
  const site = () => session.history.document.getState();
  /** The id of the drawing main is making, until it answers. */
  let drawing: string | undefined;

  const open = (): Open | undefined => {
    const now = state.getState();
    return now.step === "open" ? now : undefined;
  };
  const answer = (kept: boolean) => trust.draftQuestion.getState().question?.answer(kept);

  const endDrawing = () => {
    if (drawing === undefined) return;
    const operationId = drawing;
    drawing = undefined;
    // silent: nobody waits for it, as main ends every drawing in time by itself.
    void callMain(() => api.cancelCheck(operationId), { context: "componentReview.cancel" });
  };

  /** Has main draw `component`, as its first use or with its starting words. */
  const draw = async (component: StoredComponent) => {
    endDrawing();
    const set = generations.setter();
    const show = (picture: DraftPicture) => {
      const now = open();
      if (now !== undefined) set.replace({ ...now, picture });
    };
    show({ status: "drawing" });
    const operationId = crypto.randomUUID();
    drawing = operationId;
    const { fields, defaults } = component.descriptor;
    const drawWith = async (node: NodeDoc | undefined) => {
      const props = withoutGonePictures(fields, node?.props ?? defaults, (id) =>
        hasPicture(site().media, id),
      );
      const result = await api.drawDraft(sessionId(), operationId, component.source, props);
      return { node, result, drawn: drawingOf(result.drawing) };
    };
    const use = firstUse(site(), component.type);
    try {
      const asUsed = await drawWith(use);
      // A use the person emptied shows nothing: then its starting words do, never an empty box.
      const isEmpty =
        use !== undefined &&
        asUsed.drawn !== undefined &&
        "html" in asUsed.drawn &&
        !showsSomething(component, asUsed.drawn, use);
      const { node, result, drawn } =
        isEmpty && set.live() && drawing === operationId ? await drawWith(undefined) : asUsed;
      show(
        drawn !== undefined && "html" in drawn
          ? { status: "drawn", drawing: drawn, node, warnings: result.warnings }
          : {
              status: "failed",
              again: drawn === undefined ? "now" : hasDied(result.drawing) ? "perhaps" : "no",
            },
      );
    } catch (error) {
      // said: componentReview.notDrawn.again
      reportFailure("componentReview.draw", error);
      show({ status: "failed", again: "now" });
    } finally {
      if (drawing === operationId) drawing = undefined;
    }
  };

  /** Shows `component` from the start, and asks whose it is. */
  const show = (component: StoredComponent, changed: boolean) => {
    generations.end();
    const set = generations.setter();
    state.setState(
      { step: "open", component, changed, whose: undefined, picture: { status: "drawing" } },
      true,
    );
    void draw(component);
    void whoseCode(component, site(), session.writtenCode.versionsOf, trust).then((whose) => {
      const now = open();
      if (now === undefined || !set.live()) return;
      // An Undo went back to one that's kept, or it was kept some other way.
      if (whose?.isKept === true) return answer(true);
      set.replace({ ...now, whose: whose ?? "unknown" });
    });
  };

  /** The component asked about, as the site has it, while an AI's code is what it has. */
  const asked = (): StoredComponent | undefined => {
    const id = trust.draftQuestion.getState().question?.id;
    const component = id === undefined ? undefined : componentOf(site(), id);
    return component !== undefined && session.writtenCode.of(component) !== undefined
      ? component
      : undefined;
  };

  /** Follows the question and the site: what's shown is always what the site has. */
  const follow = () => {
    const now = open();
    const component = asked();
    if (component === undefined) {
      if (now !== undefined) {
        generations.end();
        endDrawing();
        state.setState({ step: "closed" }, true);
      }
      answer(false);
      return;
    }
    if (now === undefined || now.component.id !== component.id) show(component, false);
    else if (now.component.source !== component.source) show(component, true);
  };

  let { components } = site();
  const stopSite = session.history.document.subscribe((next) => {
    if (next.components === components) return;
    components = next.components;
    // Once the step is whole: who wrote a version is noted just after it's in the site.
    if (open() !== undefined) queueMicrotask(follow);
  });
  const stopQuestion = trust.draftQuestion.subscribe(follow);

  /** Runs `work` for the dialog's button `kind`, one at a time; `false` says it wasn't done. */
  const busyWith = async (kind: "keep" | "discard", work: (now: Open) => Promise<boolean>) => {
    const now = open();
    if (now === undefined || now.busy !== undefined) return;
    const set = generations.setter();
    set.replace({ ...now, busy: kind, failed: undefined });
    let done = false;
    try {
      done = await work(now);
    } catch (error) {
      // said: componentReview.failed.keep, componentReview.failed.discard
      reportFailure(`componentReview.${kind}`, error);
    }
    const after = open();
    if (after === undefined) return;
    set.replace({ ...after, busy: undefined, failed: done ? undefined : kind });
  };

  return {
    state,
    keep: () =>
      busyWith("keep", async ({ component, picture }) => {
        // Only what was shown, while it's what the site has.
        if (picture.status !== "shown" || asked()?.source !== component.source) return true;
        if (!(await trust.trustSource(component.source))) return false;
        // Another version may have come meanwhile, which nobody has kept: the dialog stays for it.
        if (open()?.component === component) answer(true);
        return true;
      }),
    discard: () =>
      busyWith("discard", async ({ component, whose }) => {
        // Never by a guess: one that was kept would be deleted for one that wasn't.
        if (whose === undefined || whose === "unknown" || isLayoutLocked()) return true;
        const { earlier, losing } = whose;
        if (earlier === undefined) {
          await remove(component.id);
          return true;
        }
        const name = shownComponentName(earlier.descriptor);
        // What's being typed is in the site first, as it's part of what goes with the newer code.
        await session.sendHeldText();
        const going = fieldsLosing(site(), component, earlier.descriptor);
        const listed = (fields: readonly string[]) => formatNames(fields, { max: NAMES_MAX });
        const said = [
          losing.length === 0
            ? t("componentReview.putBack", { name })
            : t("componentReview.putBack.losing", { name, fields: listed(losing) }),
          ...(going.length === 0
            ? []
            : [t("componentReview.putBack.going", { fields: listed(going) })]),
        ];
        const done = await changeComponent(session, component.id, earlier, {
          kept: earlier.kept,
          fits: (latest) => componentOf(latest, component.id)?.source === component.source,
          label: t("history.putBackComponent", { name }),
          announce: said.join(" "),
        });
        if (done) answer(false);
        return done;
      }),
    drawAgain() {
      const now = open();
      if (now?.picture.status === "failed") void draw(now.component);
    },
    pictured(drawn, isShown) {
      const now = open();
      if (now?.picture.status !== "drawn" || now.picture.drawing !== drawn) return;
      const picture: DraftPicture = isShown
        ? { ...now.picture, status: "shown" }
        : { status: "failed", again: "now" };
      state.setState({ ...now, picture }, true);
    },
    close: () => answer(false),
    dispose() {
      stopSite();
      stopQuestion();
      generations.end();
      endDrawing();
    },
  };
}
