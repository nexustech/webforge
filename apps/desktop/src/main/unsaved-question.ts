import { t } from "@webforge/i18n/main";
import { DOUBLE_QUOTES } from "@webforge/model";
import type { BrowserWindow, Dialog } from "electron";
import { shownSiteName } from "../shared/site-name.js";
import type { AppLifecycle } from "./app-lifecycle.js";
import { messageBox } from "./message-box.js";
import type { PublishAtStake } from "./publish/publish-stage.js";

/**
 * How long the system's end is taken to be under way. Nothing says when another app calls one off,
 * and a close after that asks about a publish as any other does.
 */
const ENDING_MS = 2 * 60_000;

/** What closing the open site now would cost: each is a reason to ask first. */
export type LeavingReason =
  /** Its latest changes, which can't be saved (#3018). */
  | "unsaved"
  /** What's in an open dialog, which only finishing there keeps (#3244). */
  | "dialog"
  /** A publish to a web host, which would be left part-way (#3233). */
  | "publishing-web-host"
  /** One to Netlify, which may finish with nobody told (#3178). */
  | "publishing-netlify";

/**
 * What the person chose: to stay with the open site, or to leave it at the costs they have agreed
 * to, now or before: none when there was nothing to ask.
 */
export type LeavingChoice = "stay" | ReadonlySet<LeavingReason>;

/** What whoever asks knows. */
export type Leaving = {
  /** The latest changes couldn't be saved. */
  readonly unsaved: boolean;
  /** An open dialog has changes. */
  readonly dialog: boolean;
  /** What the person has already chosen to lose, which isn't asked about again. */
  readonly agreed?: ReadonlySet<LeavingReason>;
  /** Called once if there is something to ask, before the box shows. */
  readonly onAsk?: () => void;
};

/** What the question works with; injectable for tests. */
export type LeavingQuestionDeps = {
  readonly lifecycle: Pick<AppLifecycle<BrowserWindow>, "focusMainWindow">;
  readonly dialog: Pick<Dialog, "showMessageBox">;
  /**
   * The open site's name as last saved, which the question says is about to close (#3147); none on
   * the start screen, with no site open.
   */
  readonly siteName: () => string | undefined;
  /** The publish that closing now would leave unfinished, or unheard of. */
  readonly publishing: () => PublishAtStake | undefined;
  readonly now?: () => number;
};

/** The one question before the open site closes. */
export type LeavingQuestion = {
  /** Asks, if there is anything to ask about now. */
  ask(leaving: Leaving): Promise<LeavingChoice>;
  /**
   * The system is shutting down, restarting or signing out: a publish isn't asked about, as that
   * would hold the system up, and a box up about one alone is answered as Close Anyway.
   */
  systemEnding(): void;
};

/** A box that's up. */
type OpenBox = {
  readonly reasons: ReadonlySet<LeavingReason>;
  readonly answer: Promise<"stay" | "leave">;
  /** Takes a box about a publish alone down, as answered; nothing for another. */
  readonly answerAs: (choice: "stay" | "leave") => void;
};

/**
 * The site's `name` for the question's quotation marks, with none of its own: a site somebody was
 * sent could end them with one, and add a sentence to the box.
 */
const quotedName = (name: string): string =>
  shownSiteName(name.replace(DOUBLE_QUOTES, " "), t("site.untitledName"));

/** What the box says for `reasons`, its first button the one that stays. */
function wordsFor(reasons: ReadonlySet<LeavingReason>, name: string | undefined) {
  const site = quotedName(name ?? "");
  const host = reasons.has("publishing-web-host");
  const netlify = reasons.has("publishing-netlify");
  const dialog = reasons.has("dialog");
  if (reasons.has("unsaved")) {
    const detail = dialog
      ? t("site.unsaved.dialog.detail", { site })
      : t("site.unsaved.detail", { site });
    const buttons = [t("site.unsaved.keep"), t("site.unsaved.close")];
    if (!host && !netlify) {
      const message = dialog ? t("site.unsaved.dialog.question") : t("site.unsaved.question");
      return { message, detail, buttons };
    }
    if (host) {
      const message = dialog
        ? t("site.unsaved.dialogPublishing.question")
        : t("site.unsaved.publishing.question");
      return { message, detail: `${detail}\n\n${t("site.unsaved.publishing.detail")}`, buttons };
    }
    const message = dialog
      ? t("site.unsaved.dialogPublishingNetlify.question")
      : t("site.unsaved.publishingNetlify.question");
    const more = t("site.unsaved.publishingNetlify.detail");
    return { message, detail: `${detail}\n\n${more}`, buttons };
  }
  if (dialog) {
    const buttons = [t("ui.unsaved.keepEditing"), t("site.unsaved.close")];
    if (host) {
      const message = t("site.dialog.publishing.question");
      return { message, detail: t("site.dialog.publishing.detail", { site }), buttons };
    }
    if (netlify) {
      const message = t("site.dialog.publishingNetlify.question");
      return { message, detail: t("site.dialog.publishingNetlify.detail", { site }), buttons };
    }
    const detail =
      name === undefined ? t("site.dialog.detailNoSite") : t("site.dialog.detail", { site });
    return { message: t("site.dialog.question"), detail, buttons };
  }
  const buttons = [t("site.publishing.wait"), t("site.publishing.close")];
  return netlify
    ? {
        message: t("site.publishing.netlify.question"),
        detail: t("site.publishing.netlify.detail", { site }),
        buttons,
      }
    : { message: t("site.publishing.question"), detail: t("site.publishing.detail"), buttons };
}

/**
 * Asked before the window closes, or its site closes or gives way to another, with whatever is true
 * then: its latest changes can't be saved ("Your latest changes aren't saved. Close anyway?", #3018;
 * product owner, 27 Dec 2026), an open dialog has changes of its own (#3244; product owner, 2 Jan
 * 2027), it's still being published (#3178, #3233; product owner, 1 Jan 2027), or any of them
 * together, in one box. The system's own box, as it has to show over any dialog the editor has open;
 * the window comes to the front first, so the box is never behind another program or on a minimised
 * window.
 *
 * Only one is ever open. Who comes to ask while it's up takes its answer, if staying, or if it asked
 * about all they'd ask about: leaving a publish isn't leave to lose changes, nor losing a dialog's
 * leave to lose the site's, so they then ask about the rest. A second switch waits its turn instead (`open-queue.ts`), and staying drops it.
 *
 * A box about a publish alone goes, as Wait, once that ends: closing then would hide how it ended,
 * which is what the person was being asked about.
 */
export function createLeavingQuestion(deps: LeavingQuestionDeps): LeavingQuestion {
  const now = deps.now ?? (() => Date.now());
  let box: OpenBox | undefined;
  /** When the system last said it was ending, unless that was called off here. */
  let endingSince: number | undefined;
  const ending = () => endingSince !== undefined && now() - endingSince < ENDING_MS;

  /** What leaving would cost now, but for what's agreed already. */
  const reasonsNow = (
    { unsaved, dialog }: Leaving,
    publishing: PublishAtStake | undefined,
    agreed: ReadonlySet<LeavingReason>,
  ): ReadonlySet<LeavingReason> => {
    const reasons = new Set<LeavingReason>();
    if (unsaved) reasons.add("unsaved");
    if (dialog) reasons.add("dialog");
    if (publishing !== undefined && !ending()) reasons.add(`publishing-${publishing.host}`);
    for (const reason of agreed) reasons.delete(reason);
    return reasons;
  };

  const show = (
    reasons: ReadonlySet<LeavingReason>,
    publishing: PublishAtStake | undefined,
  ): OpenBox => {
    const down = new AbortController();
    /** Only a box about a publish alone goes with it: changes are still to be lost. */
    const changes = reasons.has("unsaved") || reasons.has("dialog");
    const taken = Promise.withResolvers<"stay" | "leave">();
    const answerAs = (choice: "stay" | "leave") => {
      if (changes) return;
      taken.resolve(choice);
      down.abort();
    };
    const over = () => answerAs("stay");
    publishing?.over.addEventListener("abort", over, { once: true });
    const asked = messageBox(deps.dialog, deps.lifecycle.focusMainWindow(), {
      type: "warning" as const,
      ...wordsFor(reasons, deps.siteName()),
      // Esc and the box's X stay too.
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      ...(changes ? {} : { signal: down.signal }),
    }).then((response) => (response === 1 ? "leave" : "stay"));
    const answer = Promise.race([taken.promise, asked]).finally(() => {
      publishing?.over.removeEventListener("abort", over);
      box = undefined;
    });
    return { reasons, answer, answerAs };
  };

  return {
    async ask(leaving) {
      const agreed = new Set<LeavingReason>(leaving.agreed);
      let asked = false;
      for (;;) {
        const publishing = deps.publishing();
        const reasons = reasonsNow(leaving, publishing, agreed);
        if (reasons.size === 0) return agreed;
        if (!asked) leaving.onAsk?.();
        asked = true;
        box ??= show(reasons, publishing);
        const { reasons: covered, answer } = box;
        if ((await answer) === "stay") {
          // The system's end was called off with it, if that's what closed the site.
          endingSince = undefined;
          return "stay";
        }
        for (const reason of covered) agreed.add(reason);
      }
    },
    systemEnding() {
      endingSince = now();
      box?.answerAs("leave");
    },
  };
}
