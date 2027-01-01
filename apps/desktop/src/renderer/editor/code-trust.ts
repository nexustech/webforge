import {
  type CodeKind,
  type ComponentId,
  codeKindOf,
  type KeepsCode,
  type SiteCodePiece,
  type SiteDoc,
  siteCodePieces,
} from "@webforge/model";
import { emitter } from "@webforge/model/emitter";
import { shownComponentName } from "@webforge/site-components";
import { componentOf } from "@webforge/site-components/catalogue-data";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { TrustApi } from "../../shared/ipc/trust.js";
import { reportFailure } from "../log.js";
import type { EditorSession } from "./editor-session.js";
import { createGenerations } from "./generations.js";

/**
 * The code trust step (#649, S1 and S6): a site's own code runs for its visitors, and in Preview in
 * the owner's browser, only once the owner has written it here or confirmed it. The main process
 * keeps what's trusted and builds only that; this asks the owner before an export or a Preview,
 * and tells main what the owner writes.
 */

/** How long Site Check waits after a change before asking main about the site's allow-list. */
const ALLOW_LIST_DELAY_MS = 300;

/** How long the owner's writing has to pause before what they wrote is trusted. */
const WRITTEN_DELAY_MS = 1000;

/** What the owner chose for the code they haven't confirmed. */
export type CodeAnswer = "keep" | "leave" | "review" | "cancel";

/** Whether to go on with an export or a Preview, and with which of the site's code. */
export type CodeDecision =
  | { readonly go: false }
  | {
      readonly go: true;
      /** Which code the build will have: what the owner trusts, or kept just now. */
      readonly keeps: KeepsCode;
      /** Whether Site Check may apply the site's allowed addresses. */
      readonly allowListConfirmed: boolean;
    };

/** The question the prompt asks, while it's open. */
export type CodeQuestion = Asked<{ readonly pieces: readonly SiteCodePiece[] }, CodeAnswer> | null;

/** Whether to keep the code of one of the site's own components, while it's asked (C7, #2165). */
export type ComponentQuestion = Asked<{ readonly name: string }, boolean> | null;

/** An AI's component to review, by its id, while it's asked (C12, #2170): `true` once it's kept. */
type DraftQuestion = Asked<{ readonly id: ComponentId }, boolean> | null;

/** What a dialog asks while it's open: `about`, and how it's answered. */
type Asked<About, Answer> = About & { readonly answer: (answer: Answer) => void };

/**
 * A question a dialog asks, one at a time: its store, how to ask it, and how to put it away with
 * `unanswered`, as one asked after it, and the window closing, does.
 */
function createQuestion<About extends object, Answer>(unanswered: Answer) {
  const store = createStore<{ readonly question: Asked<About, Answer> | null }>(() => ({
    question: null,
  }));
  const putAway = () => store.getState().question?.answer(unanswered);
  const ask = (about: About) => {
    putAway();
    return new Promise<Answer>((resolve) => {
      const answer = (given: Answer) => {
        store.setState({ question: null });
        resolve(given);
      };
      store.setState({ question: { ...about, answer } });
    });
  };
  return { store, ask, putAway };
}

/** What the window's code trust step works with. */
type CodeTrustOptions = {
  readonly api: TrustApi;
  readonly session: Pick<EditorSession, "history" | "onCodeWritten" | "writtenCode">;
  /** This opening of the site, as main knows it (R6). */
  readonly sessionId: () => string;
  /** Shows the first piece the owner wants to look at (Review): Settings, or the element. */
  readonly review: (piece: SiteCodePiece) => void;
  /** Says that trusting the code failed, or that it changed while the person was asked. */
  readonly notify: (message: "trust-failed" | "code-changed") => void;
};

/** The window's code trust step. */
export type CodeTrust = {
  /**
   * Asks about the site's code the owner hasn't written here or confirmed, if any, before an
   * export or a Preview: *Keep the code* trusts it, *Leave it out* builds without it this time,
   * *Review* shows it and stops.
   */
  confirm(site: SiteDoc): Promise<CodeDecision>;
  /**
   * Trusts `source`, the code of a component the person has just chosen to keep as they add it from
   * a file (C7, #2165): exactly the text that was checked. Returns whether main remembered it.
   */
  trustSource(source: string): Promise<boolean>;
  /**
   * Asks whether to keep the code of the site's own component `id`, and trusts it on *Keep the
   * code* (C7, #2165): only the text it had as it was asked, if the site still has that. Returns
   * whether it's trusted now.
   *
   * One whose present code an AI wrote while the site is open is reviewed instead (C12, #2170): it's
   * shown drawn, and can be discarded. Every way in comes through here, so each asks the same.
   */
  confirmComponent(id: ComponentId): Promise<boolean>;
  /** {@link confirmComponent}'s question, for its dialog. */
  readonly componentQuestion: StoreApi<{ readonly question: ComponentQuestion }>;
  /** {@link confirmComponent}'s question for an AI's component, for its dialog. */
  readonly draftQuestion: StoreApi<{ readonly question: DraftQuestion }>;
  /** Which of `sources`, components' code, aren't trusted here; nothing when main can't say. */
  untrustedSources(sources: readonly string[]): Promise<ReadonlySet<string> | undefined>;
  /**
   * Waits until what the owner has just written is trusted, which is a moment after they stop, so a
   * build that asks them nothing has it.
   */
  writtenTrusted(): Promise<void>;
  /**
   * The pieces of `site`'s code that aren't trusted here, which a build leaves out; nothing when
   * main can't say. Asks the person nothing.
   */
  untrustedPieces(site: SiteDoc): Promise<readonly SiteCodePiece[] | undefined>;
  /** The site's own components whose code isn't trusted here, as far as main has said. */
  readonly untrustedComponents: StoreApi<ReadonlySet<ComponentId>>;
  /** The prompt's question, for its dialog. */
  readonly question: StoreApi<{ readonly question: CodeQuestion }>;
  /** Whether the site's allowed addresses are confirmed, for Site Check (false while unknown). */
  readonly allowListConfirmed: StoreApi<boolean>;
  /**
   * Calls `listener` each time main trusts more of the site's code, so a running Preview builds
   * again with it: main builds only what it trusts. Returns how to stop.
   */
  onTrusted(listener: () => void): () => void;
  /**
   * Starts following what the owner writes and the site's allow-list, while the window's areas
   * are connected. Returns how to stop, which first trusts what was written just before.
   */
  connect(): () => void;
};

/** A piece as main is asked about it. */
type Asking = { readonly text: string; readonly kind: CodeKind };

const askingOf = (piece: SiteCodePiece): Asking => ({
  text: piece.text,
  kind: codeKindOf(piece),
});

/** A component's source, as main is asked about it. */
const sourceOf = (text: string): Asking => ({ text, kind: "component" });

/** Code the owner writes in the app, as main is asked about it: never a component's source. */
const writtenHere = (text: string): Asking => ({ text, kind: "site" });

/** The texts of `site`'s code that the owner can write in the app. */
const textsOf = (site: SiteDoc) =>
  new Set(
    siteCodePieces(site).flatMap((piece) => (codeKindOf(piece) === "site" ? [piece.text] : [])),
  );

/** The allow-list piece of `site`, if it has one. */
const allowListOf = (site: SiteDoc) =>
  siteCodePieces(site).find((piece) => piece.kind === "allowList");

/** The window's code trust step, for the open site. */
export function createCodeTrust({
  api,
  session,
  sessionId,
  review,
  notify,
}: CodeTrustOptions): CodeTrust {
  const code = createQuestion<{ readonly pieces: readonly SiteCodePiece[] }, CodeAnswer>("cancel");
  const component = createQuestion<{ readonly name: string }, boolean>(false);
  const draft = createQuestion<{ readonly id: ComponentId }, boolean>(false);
  const allowListConfirmed = createStore<boolean>(() => false);
  const untrustedComponents = createStore<ReadonlySet<ComponentId>>(() => new Set());
  const trustedListeners = emitter();

  /** Which of `pieces` main doesn't trust, by position; nothing when it can't say. */
  const askMain = async (pieces: readonly Asking[]): Promise<ReadonlySet<number> | undefined> => {
    if (pieces.length === 0) return new Set();
    try {
      const result = await api.untrusted(sessionId(), pieces);
      if (result.status === "checked") return new Set(result.untrusted);
    } catch (error) {
      // silent: none of it counts as trusted then, so the person is asked about it.
      reportFailure("codeTrust.check", error);
    }
    return undefined;
  };

  /** Which of `pieces` main doesn't trust, by position; all of them when it can't say. */
  const untrustedAt = async (pieces: readonly Asking[]): Promise<ReadonlySet<number>> =>
    (await askMain(pieces)) ?? new Set(pieces.keys());

  /** Which of `pieces` main doesn't trust; all of them when it can't say. */
  const untrustedOf = async (pieces: readonly SiteCodePiece[]): Promise<SiteCodePiece[]> => {
    const untrusted = await untrustedAt(pieces.map(askingOf));
    return pieces.filter((_, index) => untrusted.has(index));
  };

  const trust = async (pieces: readonly Asking[]): Promise<boolean> => {
    if (pieces.length === 0) return true;
    try {
      const result = await api.trust(sessionId(), pieces);
      if (result.status === "trusted") {
        trustedListeners.emit();
        return true;
      }
    } catch (error) {
      // said: site.code.trust.failed
      reportFailure("codeTrust.trust", error);
    }
    return false;
  };

  /** Asks whether the site's allowed addresses are trusted, for Site Check. */
  // The latest check wins (#2499): one a later check overtook, or that answers after the site
  // closed, sets nothing.
  const allowListChecks = createGenerations(allowListConfirmed);
  const checkAllowList = async () => {
    allowListChecks.end();
    const set = allowListChecks.setter();
    const piece = allowListOf(session.history.document.getState());
    const confirmed = piece === undefined || (await untrustedOf([piece])).length === 0;
    // The store holds the flag alone, so it's replaced.
    set.replace(confirmed);
  };

  /** Asks which of the site's own components aren't trusted: the latest check wins, as above. */
  const componentChecks = createGenerations(untrustedComponents);
  const checkComponents = async () => {
    componentChecks.end();
    const set = componentChecks.setter();
    const components = Object.values(session.history.document.getState().components);
    const untrusted = await untrustedAt(components.map(({ source }) => sourceOf(source)));
    const ids = components.filter((_, at) => untrusted.has(at)).map(({ id }) => id);
    // The same answer is no change: the Add panel would be drawn again for it.
    const known = untrustedComponents.getState();
    if (ids.length !== known.size || !ids.every((id) => known.has(id))) set.replace(new Set(ids));
  };

  // What the owner writes here is theirs (#649), as the fields they write code in say
  // (`codeWritten`): never a paste, a copied style, a shown element, an Undo or a Redo. Writing in
  // a piece only makes it the owner's when the piece was theirs already, or blank: a fix to a line
  // of someone else's script, or an address added to their list, leaves the rest to the prompt.
  // Typing changes a piece at every key, so what was written is trusted once the owner stops, as
  // far as the site still has it: never the steps on the way.
  /** Each text written, with the text it was first written from, or null when that was blank. */
  const written = new Map<string, string | null>();
  let writing: ReturnType<typeof setTimeout> | undefined;
  /** What was written being trusted now, which an export or a Preview waits for. */
  let trusting: Promise<void> = Promise.resolve();
  const trustNow = async (entries: readonly (readonly [string, string | null])[]) => {
    const current = textsOf(session.history.document.getState());
    const kept = entries.filter(([text]) => current.has(text));
    const origins = [...new Set(kept.flatMap(([, origin]) => (origin === null ? [] : [origin])))];
    const untrusted = await untrustedAt(origins.map(writtenHere));
    const theirs = new Set(origins.filter((_, index) => !untrusted.has(index)));
    const texts = kept.flatMap(([text, origin]) =>
      origin === null || theirs.has(origin) ? [text] : [],
    );
    if (texts.length > 0 && (await trust(texts.map(writtenHere)))) void checkAllowList();
  };
  const trustWritten = () => {
    clearTimeout(writing);
    writing = undefined;
    const entries = [...written];
    written.clear();
    const next = trusting.then(() => trustNow(entries));
    trusting = next;
    return next;
  };
  /** What was written just now trusted at once, and whatever is being trusted done. */
  const writtenTrusted = () => (writing === undefined ? trusting : trustWritten());
  const onWritten = (before: string, after: string) => {
    // Written over text written just now: from where that was written.
    const earlier = written.get(before);
    written.set(after, before.trim() === "" ? null : earlier !== undefined ? earlier : before);
    clearTimeout(writing);
    writing = setTimeout(() => void trustWritten(), WRITTEN_DELAY_MS);
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastAllowList: string | undefined;
  const followAllowList = (site: SiteDoc) => {
    const text = allowListOf(site)?.text;
    if (text === lastAllowList) return;
    lastAllowList = text;
    clearTimeout(timer);
    timer = setTimeout(() => void checkAllowList(), ALLOW_LIST_DELAY_MS);
  };

  /** The site's own component `id`, as the site has it now. */
  const componentNow = (id: ComponentId) => componentOf(session.history.document.getState(), id);

  /** Asks about the site's own component `id`; see {@link CodeTrust.confirmComponent}. */
  const confirmComponent = async (id: ComponentId): Promise<boolean> => {
    const asked = componentNow(id);
    if (asked === undefined) return false;
    if (session.writtenCode.of(asked) !== undefined) return draft.ask({ id });
    if (!(await component.ask({ name: shownComponentName(asked.descriptor) }))) return false;
    // An AI app or an Undo can change it while the question is open: what's kept is what was
    // asked about, never what came since.
    if (componentNow(id)?.source !== asked.source) {
      notify("code-changed");
      return false;
    }
    if (await trust([sourceOf(asked.source)])) return true;
    notify("trust-failed");
    return false;
  };

  /** Opens the review of the component `piece` is the code of, when that's an AI's. */
  const reviewDraft = (piece: SiteCodePiece) => {
    if (piece.kind !== "component") return;
    const written = Object.values(session.history.document.getState().components).find(
      (each) => each.source === piece.text && session.writtenCode.of(each) !== undefined,
    );
    if (written !== undefined) void confirmComponent(written.id);
  };

  return {
    question: code.store,
    componentQuestion: component.store,
    draftQuestion: draft.store,
    async untrustedSources(sources) {
      const untrusted = await askMain(sources.map(sourceOf));
      return untrusted && new Set(sources.filter((_, at) => untrusted.has(at)));
    },
    writtenTrusted,
    async untrustedPieces(site) {
      const pieces = siteCodePieces(site);
      const untrusted = await askMain(pieces.map(askingOf));
      return untrusted && pieces.filter((_, at) => untrusted.has(at));
    },
    untrustedComponents,
    trustSource: (source) => trust([sourceOf(source)]),
    confirmComponent,
    allowListConfirmed,
    onTrusted(listener) {
      return trustedListeners.add(listener);
    },
    async confirm(site) {
      // What the owner has just written is theirs: it's never asked about.
      await writtenTrusted();
      const pieces = siteCodePieces(site);
      const untrusted = await untrustedOf(pieces);
      if (untrusted.length === 0) {
        return { go: true, keeps: () => true, allowListConfirmed: true };
      }
      const answer = await code.ask({ pieces: untrusted });
      if (answer === "keep") {
        if (!(await trust(untrusted.map(askingOf)))) {
          notify("trust-failed");
          return { go: false };
        }
        void checkAllowList();
        return { go: true, keeps: () => true, allowListConfirmed: true };
      }
      if (answer === "leave") {
        const left = untrusted.map(askingOf);
        return {
          go: true,
          keeps: (text, kind) => !left.some((piece) => piece.kind === kind && piece.text === text),
          allowListConfirmed: !untrusted.some((piece) => piece.kind === "allowList"),
        };
      }
      const [first] = untrusted;
      if (answer === "review" && first !== undefined) {
        review(first);
        reviewDraft(first);
      }
      return { go: false };
    },
    connect() {
      const stopWatching = session.onCodeWritten(onWritten);
      const stopFollowing = session.history.document.subscribe(followAllowList);
      lastAllowList = allowListOf(session.history.document.getState())?.text;
      void checkAllowList();
      let { components } = session.history.document.getState();
      const stopComponents = session.history.document.subscribe((site) => {
        if (site.components === components) return;
        components = site.components;
        void checkComponents();
      });
      const stopTrusted = trustedListeners.add(() => void checkComponents());
      void checkComponents();
      return () => {
        // What was written just before the site closes, or the window, is still the owner's.
        if (writing !== undefined) void trustWritten();
        clearTimeout(timer);
        allowListChecks.end();
        stopWatching();
        stopFollowing();
        componentChecks.end();
        stopComponents();
        stopTrusted();
        component.putAway();
        draft.putAway();
        code.putAway();
      };
    },
  };
}
