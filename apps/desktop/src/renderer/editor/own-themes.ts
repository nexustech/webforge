import { refusal, t } from "@webforge/i18n";
import type { ThemeTokens } from "@webforge/model";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { OwnTheme, ThemesApi } from "../../shared/ipc/themes.js";
import { reportFailure } from "../log.js";
import { createGenerations } from "./generations.js";

/** What the person asks a name for: what the dialog says, and the name it starts with. */
type NameQuestion = {
  readonly title: string;
  readonly description?: string;
  readonly initial: string;
  readonly confirm: string;
  /**
   * Keeps the name given: the dialog stays until it answers, and with why not if it couldn't
   * (#3162), so the name isn't lost. Without it, the name is the question's answer.
   */
  readonly save?: (name: string) => Promise<string | undefined>;
};

/** A new theme: what it starts from, and its name. */
export type NewTheme = { readonly base: ThemeTokens; readonly name: string };

/** The question My themes' dialogs show, if any. */
type OwnThemeQuestion =
  /** A name: for the person's own version of a built-in theme, or a new name for one of theirs. */
  | ({ readonly kind: "name" } & NameQuestion)
  /** Whether to delete one of their themes from this computer; `inUse` if the site uses it. */
  | { readonly kind: "delete"; readonly name: string; readonly inUse: boolean }
  /** What to start a new theme from, and its name (Theme Studio's *New theme*). */
  | { readonly kind: "new" };

/** The id of one of the person's own themes. */
type OwnThemeId = OwnTheme["own"]["id"];

/** My themes as the editor has them: the list on this computer, and the question open, if any. */
type OwnThemesState = {
  /** The person's own themes on this computer, most recently kept first. */
  readonly themes: readonly OwnTheme[];
  /**
   * Whether `themes` is what this computer has (#3162): not `"yet"`, or its last read `"failed"`,
   * which the lists say, as an empty one looks as if the person had none.
   */
  readonly read: "yet" | "done" | "failed";
  /**
   * The list kept before is damaged (#3165): `"kept"`, where it is, until a theme is saved; then
   * `"new-list"`, one started in its place, which the lists say until the window goes. Null if not.
   */
  readonly damaged: "kept" | "new-list" | null;
  readonly question: OwnThemeQuestion | null;
  /**
   * Themes deleted in this window that the site still uses: not listed, and not kept again when
   * the site's theme changes, until the site uses another theme ({@link OwnThemes.siteThemeIs}).
   */
  readonly deleted: readonly OwnThemeId[];
};

/**
 * The names My themes asks and keeps (2.23): a name for one of the person's themes, and those they
 * have, which a theme saved without asking mustn't repeat (LF-15).
 */
type OwnThemeNames = {
  /** Asks for a name; `undefined` if the person cancels. */
  askName(question: NameQuestion): Promise<string | undefined>;
  /** The names of the person's own themes on this computer. */
  taken(): readonly string[];
  /** The name the person's theme `id` is listed under now; `undefined` if it isn't listed. */
  nameOf(id: string): string | undefined;
  /**
   * Has the list read before a theme is named by it, if it isn't (#3162), so a name isn't given
   * twice. It resolves all the same when it can't be read: two alike are better than a change lost.
   */
  ready(): Promise<void>;
};

/** My themes (2.23, PH2-17): see {@link createOwnThemes}. */
export type OwnThemes = OwnThemeNames & {
  readonly store: StoreApi<OwnThemesState>;
  /** Reads the list again from this computer. */
  refresh(): Promise<void>;
  /** Keeps `theme`, the person's own, on this computer: first in the list, by its id. */
  keep(theme: OwnTheme): void;
  /** Keeps `theme`, renamed, now: why it couldn't be, with the list as it was, or nothing (#3162). */
  rename(theme: OwnTheme): Promise<string | undefined>;
  /**
   * Sends every keep still waiting now, as the window closes or loads again (another site opened,
   * a version restored): resolves once they're done. None
   * starts a new list in place of a damaged one, which nobody would be told (#3165).
   */
  flush(): Promise<void>;
  /** Removes the theme with `id` from this computer. */
  remove(id: OwnThemeId): void;
  /** The site's theme is now the person's theme `id`, or a built-in one: forgets other deletions. */
  siteThemeIs(id: OwnThemeId | undefined): void;
  /** Asks whether to delete the theme `name` from this computer. */
  confirmDelete(name: string, inUse: boolean): Promise<boolean>;
  /** Asks what to start a new theme from, and its name; `undefined` if the person cancels. */
  askNew(): Promise<NewTheme | undefined>;
  /** The person's answer to the question open: a name, a yes or no, or a new theme. */
  answer(answer: string | boolean | NewTheme | undefined): void;
};

/** How long a theme waits before it's kept: a run of changes is one write (#500 review). */
const KEEP_DELAY_MS = 500;

/**
 * My themes for the window (2.23, PH2-17): the person's own themes, kept on this computer through
 * `api` (`window.webforge.themes`, asked for when it's needed), and the questions their dialogs
 * ask, one at a time: asking again cancels the one open. Not site content, so never an undo step.
 * A theme is kept {@link KEEP_DELAY_MS} after its last change; a list read meanwhile shows it as
 * changed. When keeping or removing one fails, or My themes is full, `notify` says so and the list
 * is read again, so it shows what this computer has.
 */
export function createOwnThemes(
  api: () => ThemesApi,
  {
    notify,
    tell = notify,
    delayMs = KEEP_DELAY_MS,
  }: {
    /** Says that a theme couldn't be kept, or My themes is full. */
    readonly notify: (message: string) => void;
    /** Says what isn't a failure of the person's: a new list started in a damaged one's place. */
    readonly tell?: (message: string) => void;
    readonly delayMs?: number;
  },
): OwnThemes {
  const store = createStore<OwnThemesState>()(() => ({
    themes: [],
    read: "yet",
    damaged: null,
    question: null,
    deleted: [],
  }));
  let settle: ((answer: string | boolean | NewTheme | undefined) => void) | null = null;
  /** Themes changed but not kept yet, by id, with their timers. */
  const waiting = new Map<OwnThemeId, { theme: OwnTheme; timer: ReturnType<typeof setTimeout> }>();
  /** Ended by each change to the list, so a list read before one is dropped when it comes. */
  const changes = createGenerations(store);

  /** Shows `question`; resolves with what `read` makes of the answer, `undefined` if cancelled. */
  function ask<T>(
    question: OwnThemeQuestion,
    read: (answer: string | boolean | NewTheme | undefined) => T,
  ): Promise<T> {
    settle?.(undefined);
    return new Promise<T>((resolve) => {
      const mine = (answer: string | boolean | NewTheme | undefined) => {
        if (settle !== mine) return;
        settle = null;
        store.setState({ question: null });
        resolve(read(answer));
      };
      settle = mine;
      store.setState({ question });
    });
  }

  /** `listed` with the themes still waiting to be kept in front, as they now are. */
  const withWaiting = (listed: readonly OwnTheme[]) => {
    const changed = [...waiting.values()].map((each) => each.theme);
    const ids = new Set(changed.map((theme) => theme.own.id));
    return [...changed, ...listed.filter((theme) => !ids.has(theme.own.id))];
  };

  /** The read under way, for whoever needs it done: another of theirs would end it (#3162). */
  let reading: Promise<void> | undefined;
  function refresh(): Promise<void> {
    const mine = read().finally(() => {
      if (reading === mine) reading = undefined;
    });
    reading = mine;
    return mine;
  }

  async function read() {
    // The latest read wins, so the one before it neither lists nor fails for it.
    changes.end();
    const set = changes.setter();
    try {
      const { themes, damaged } = await api().list();
      set((now) => ({
        themes: withWaiting(themes),
        read: "done",
        damaged: damaged ? "kept" : now.damaged === "new-list" ? "new-list" : null,
      }));
    } catch (error) {
      // said: theme.own.unread
      reportFailure("themes.list", error);
      // The list stays as it was. A read overtaken says nothing of one that has been read since.
      if (set.live() || store.getState().read !== "done") store.setState({ read: "failed" });
    }
  }

  /** Says `message`, and reads the list again so it shows what this computer has. */
  const failed = (message: string) => {
    notify(message);
    void refresh();
  };

  /** Keeps `theme` now, saying so if it started a new list in a damaged one's place (#3165). */
  async function sendKeep(theme: OwnTheme, closing: boolean) {
    const outcome = await api().keep(theme, closing);
    if (outcome === "new-list") {
      store.setState({ damaged: "new-list" });
      tell(t("theme.own.newList"));
    }
    return outcome;
  }

  /** Keeps `theme` on this computer now. */
  async function send(theme: OwnTheme, closing = false) {
    waiting.delete(theme.own.id);
    try {
      if ((await sendKeep(theme, closing)) === "full") failed(refusal("theme.own.full"));
    } catch (error) {
      // said: theme.own.keepFailed
      reportFailure("themes.keep", error);
      failed(t("theme.own.keepFailed", { name: theme.own.name }));
    }
  }

  /** Lists `theme` first, in place of the one with its id. */
  const listFirst = (theme: OwnTheme) => {
    changes.end();
    const others = store.getState().themes.filter((each) => each.own.id !== theme.own.id);
    store.setState({ themes: [theme, ...others] });
  };

  return {
    store,
    refresh,
    keep(theme) {
      if (store.getState().deleted.includes(theme.own.id)) return;
      listFirst(theme);
      const before = waiting.get(theme.own.id);
      if (before !== undefined) clearTimeout(before.timer);
      waiting.set(theme.own.id, { theme, timer: setTimeout(() => void send(theme), delayMs) });
    },
    async rename(theme) {
      // A change to it still waiting goes first, so it can't put the old name back after.
      const before = waiting.get(theme.own.id);
      if (before !== undefined) {
        clearTimeout(before.timer);
        await send(before.theme);
      }
      try {
        const outcome = await sendKeep(theme, false);
        if (outcome === "full") return refusal("theme.own.renameFull");
        // Only as the window closes: never of a rename. Nothing was kept, all the same.
        if (outcome === "left") return t("theme.own.renameFailed");
      } catch (error) {
        // said: theme.own.renameFailed
        reportFailure("themes.keep", error);
        return t("theme.own.renameFailed");
      }
      listFirst(theme);
      return undefined;
    },
    async flush() {
      const now = [...waiting.values()];
      for (const each of now) clearTimeout(each.timer);
      await Promise.all(now.map((each) => send(each.theme, true)));
    },
    remove(id) {
      changes.end();
      const before = waiting.get(id);
      if (before !== undefined) clearTimeout(before.timer);
      waiting.delete(id);
      const { themes, deleted } = store.getState();
      store.setState({
        themes: themes.filter((each) => each.own.id !== id),
        deleted: deleted.includes(id) ? deleted : [...deleted, id],
      });
      api()
        .remove(id)
        .catch((error: unknown) => {
          // said: theme.own.removeFailed
          reportFailure("themes.remove", error);
          failed(t("theme.own.removeFailed"));
        });
    },
    siteThemeIs(id) {
      const { deleted } = store.getState();
      const kept = deleted.filter((each) => each === id);
      if (kept.length !== deleted.length) store.setState({ deleted: kept });
    },
    async ready() {
      if (store.getState().read === "done") return;
      await (reading ?? refresh());
      // Read again meanwhile, by a list that's been opened: that one's is the one to wait for.
      while (reading !== undefined) await reading;
    },
    taken: () => store.getState().themes.map((theme) => theme.own.name),
    nameOf: (id) => store.getState().themes.find((theme) => theme.own.id === id)?.own.name,
    askName(question) {
      return ask({ kind: "name", ...question }, (answer) =>
        typeof answer === "string" ? answer : undefined,
      );
    },
    confirmDelete(name, inUse) {
      return ask({ kind: "delete", name, inUse }, (answer) => answer === true);
    },
    askNew() {
      return ask({ kind: "new" }, (answer) =>
        typeof answer === "object" && answer !== null ? answer : undefined,
      );
    },
    answer(answer) {
      settle?.(answer);
    },
  };
}
