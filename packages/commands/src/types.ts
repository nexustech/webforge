import type { HistoryManager } from "@webforge/history";
import type {
  ComponentDraft,
  EditorMode,
  MediaId,
  PageId,
  SiteDoc,
  StoredComponent,
} from "@webforge/model";
import type { Catalogue } from "@webforge/site-components/catalogue-data";
import type { ThemeContrast } from "@webforge/themes";
// AbortSignal, as the renderer and Node both have it.
import type {} from "./web-globals.js";

/**
 * The D7 confirmation an AI app's change waits for, already translated, as Webforge's site-wide
 * question asks it: a change to more than one page, or to where visitors' money or details go.
 */
export type Confirmation = {
  /** The question, as the dialog's title: "Allow Claude to Change the Header?". */
  readonly action: string;
  /** More about it, before the pages it changes: "Payment link: from pay.example to …" (S18). */
  readonly description?: string;
  /** The button that allows it: "Allow". */
  readonly confirm: string;
  /** How many pages it changes, which the dialog states. */
  readonly affectedPages: number;
  /**
   * The name of the version saved once it's allowed, when "Before: Allow" wouldn't say what it was
   * before: "Before Claude's changes: Build the site" (a plan, S26).
   */
  readonly version?: string;
  /**
   * It names where visitors' money or details go (S18), or changes Site Settings: a plan says it
   * before anything else, set apart, however long the plan (S30, #795).
   */
  readonly first?: true;
  /**
   * Asked even of an app the person lets work without asking (5.35, UA-2): where visitors' money or
   * details go (S18), and Site Settings it names from what they were to what they'd be (a web
   * address, a phone, an email, a social profile, search engines' permission).
   */
  readonly alwaysAsk?: true;
  /**
   * Pictures from Media the change would show, each with what it would be (UA-8): a new logo or
   * site icon, which the question shows small so the person sees what they allow.
   */
  readonly pictures?: readonly ConfirmPicture[];
};

/** A picture a {@link Confirmation} shows: what it would be ("Logo") and which picture in Media. */
export type ConfirmPicture = { readonly label: string; readonly mediaId: MediaId };

/**
 * How a change is to be allowed (5.35, UA-2): `unasked`, made without a question, as the app works
 * without asking; else asked, offering with `offerUnasked` to let the app work without asking.
 */
type ConfirmOptions = {
  readonly unasked?: boolean;
  readonly offerUnasked?: (() => void) | undefined;
};

/** The fields of one of the site's own components whose starting words may be an AI's (#2169). */
export type StartingWords = {
  /** Those an AI made up: marked as examples whoever places the component. */
  readonly madeUp: readonly string[];
  /**
   * Those a change left as they were, with nobody to say whose they are: marked when an AI places
   * the component, never when the person does, as they may well have written them.
   */
  readonly notKnown: readonly string[];
};

/**
 * What the commands run against (F-AI-1): the open site's history, and the editor around it. The
 * renderer gives it; tests give their own.
 */
export type CommandHost = {
  /** The site, and whether a gesture (a drag, a slider) is open. */
  readonly history: Pick<HistoryManager<SiteDoc, unknown>, "document" | "state">;
  /**
   * The one way a command changes the site: one undo step labelled `label`, of `kind`. A step that
   * deletes pages `removesPages` shows the Home page instead if one of them was shown, as the person's
   * own *Delete Page* does (4.11).
   */
  readonly run: (
    label: string,
    recipe: (draft: SiteDoc) => void,
    kind: ChangeKind,
    removesPages?: readonly PageId[],
  ) => void;
  /**
   * Whether the person is busy otherwise: typing in a text on the canvas (a text session, D1), or
   * answering a question that a change of their own asked.
   */
  readonly editing: () => boolean;
  /** The editing mode: Content mode allows content edits only (1.26). */
  readonly mode: () => EditorMode;
  /**
   * Whether the open site has been published: a page an AI app renames then keeps its old address
   * working, as the person's own rename does (#925).
   */
  readonly published: () => boolean;
  /**
   * The open site's components as data (#2158): what every query reads and every command checks
   * against, the site's own components (ADR 0028) included. Asked on each call, as the list
   * changes with the site.
   */
  readonly catalogue: () => Catalogue;
  /**
   * Shows `confirmation` in Webforge and resolves with whether the person allowed the change.
   * `signal` aborts when the asker gives up: the question closes. Made `unasked` (5.35), it resolves
   * true once what goes before a site-wide change has run, with no question.
   */
  readonly confirm: (
    confirmation: Confirmation,
    signal: AbortSignal,
    options?: ConfirmOptions,
  ) => Promise<boolean>;
  /**
   * Sends the text being typed on the canvas, as its own step (#2159): before a component joins the
   * site or changes, which draws the canvas anew.
   */
  readonly sendHeldText: () => Promise<void>;
  /**
   * Checks the code of one of the site's own components, sealed off (ADR 0028 points 2 and 8).
   * `signal` aborts when nobody waits for it any more: the check ends, and the next doesn't wait.
   */
  readonly checkComponent: (source: string, signal: AbortSignal) => Promise<CodeVerdict>;
  /**
   * What's known of the starting words (a component's defaults) an AI wrote or left, by the
   * component's type and its very code (#2169). Kept while the site is open and never in its file: a file from elsewhere
   * can't say its words are real.
   */
  readonly madeUp: {
    /** Undefined where nobody said anything: any of its words may be made up. */
    readonly of: (component: Pick<StoredComponent, "type" | "source">) => StartingWords | undefined;
    readonly set: (
      component: Pick<StoredComponent, "type" | "source">,
      words: StartingWords,
    ) => void;
  };
  /** Hears of each component an AI wrote, once the site has it. */
  readonly codeWritten: (written: WrittenCode) => void;
  /**
   * The links on the website that going from `before` to `after`, a command's removal, leaves going
   * to something that's gone (#2873); undefined for none. Site Check's own rules say which, which
   * this package can't read.
   */
  readonly linksLeft: (before: SiteSeen, after: SiteSeen) => LinksLeft | undefined;
};

/** A site, with its components as data. */
export type SiteSeen = { readonly site: SiteDoc; readonly catalogue: Catalogue };

/** The links a removal left behind: how many, and where they are, as one list a person reads. */
export type LinksLeft = { readonly count: number; readonly places: string };

/** One of the site's own components whose code an AI has just written (C12, #2170). */
export type WrittenCode = {
  /** As the change leaves it. */
  readonly component: StoredComponent;
  /** As it was before, for one that was changed: a new one has none. */
  readonly before?: StoredComponent | undefined;
  /** The labels of its fields that lost some of what the pages had in them. */
  readonly losing: readonly string[];
  /** The app that asked, as {@link Actor} has it. */
  readonly by: Pick<Actor, "app" | "appId">;
};

/** One thing the check found in a component's code (#2169), as an AI is told it. */
export type CodeProblem = {
  /** What's wrong, then what to do, in the check's own words (`problemWords`). */
  readonly problem: string;
  /** Every line that has it, the first to blame first; left out where none is. */
  readonly lines?: readonly number[];
  /** What the component's own error says: whoever wrote the code wrote it, so it's data. */
  readonly textFromTheCode?: string;
};

/** What came of checking a component's code. */
export type CodeVerdict =
  | {
      readonly status: "passed";
      readonly draft: ComponentDraft;
      readonly warnings: readonly CodeProblem[];
    }
  | { readonly status: "refused"; readonly problems: readonly CodeProblem[] }
  /** It couldn't be checked, which isn't the code's doing. */
  | { readonly status: "failed" };

/** What kind of change a command makes, in the editor's words for its own (`EditKind`). */
export type ChangeKind = "insert" | "move" | "remove" | "text" | "props";

/** Who asks: the AI app, by the name the person gave it when pairing (4.9). */
export type Actor = {
  readonly app: string;
  /** A paired app's id: the in-app assistant has none, whatever a paired app calls itself. */
  readonly appId?: string | undefined;
  /**
   * The asker giving up: a question it's waiting on closes unanswered, which is no decline (5.34,
   * UA-1).
   */
  readonly signal?: AbortSignal | undefined;
  /** Called as the command asks the person, and waits on their answer with no time limit (5.34). */
  readonly onAsking?: (() => void) | undefined;
  /**
   * The person lets this app work without asking (5.35, UA-2): a change that only reaches every
   * page (D7) is made unasked; one that {@link Confirmation.alwaysAsk} is still asked.
   */
  readonly unasked?: boolean | undefined;
  /**
   * The details the person told this app, by the keys the check for made-up ones compares (#3075):
   * the in-app assistant's conversation, which Webforge holds. None for any other app, whose
   * conversation it can't see.
   */
  readonly told?: readonly string[] | undefined;
  /** Lets this app work without asking, offered in a question it asks (5.35). */
  readonly offerUnasked?: (() => void) | undefined;
};

/** Why a command changed nothing, for the AI app to read. */
export type Refusal =
  /** The input isn't what the command takes. */
  | "invalid"
  /** A page, element or shared section it names isn't there. */
  | "not-found"
  /** Not allowed: a structural change in Content mode, Custom Code, a place a component can't go. */
  | "refused"
  /** The person is in the middle of a drag, a slider or typing: try again shortly. */
  | "busy"
  /** The person didn't allow a change to more than one page, or didn't answer within a minute. */
  | "declined";

/** What came of a command: done, as one undo step, or refused and nothing changed. */
export type CommandResult =
  | {
      readonly status: "done";
      /** The undo step's label: "AI (Claude): Added Hero". */
      readonly label: string;
      /** What it made: the new element's or page's id. */
      readonly id?: string;
      /** Which version of a component's code it wrote (#3203): its next change sends it back. */
      readonly codeVersion?: string;
      /** Its undo step's id in the history, which _Undo these changes_ goes back past (6.9b). */
      readonly entryId?: string;
      /** The page, and the element on it, that it changed, for the assistant's _Show_ (6.9b). */
      readonly target?: CommandTarget;
      /**
       * What the app should tell the person, or ask them: a picture's cleared alt text (#1371), a
       * flag that came too late (#3081).
       */
      readonly note?: string;
      /**
       * What a theme change leaves hard to read, with a shade of each colour that reads and the
       * tokens that set it (AS-6): as Site Check's contrast rule finds it.
       */
      readonly contrast?: ThemeContrast;
    }
  | {
      readonly status: Refusal;
      readonly message: string;
      /** What the check found wrong with the code it was given (#2169). */
      readonly problems?: readonly CodeProblem[];
    };

/** A page, and an element on it, that a command changes: a plan's and its result's (#1990). */
export type CommandTarget = { readonly pageId: string; readonly nodeId?: string };
