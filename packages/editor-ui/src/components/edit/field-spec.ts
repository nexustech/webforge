import type { DisabledReasonText } from "@webforge/i18n";
import type { CodeLanguage } from "@webforge/model";
import type { ComponentType } from "react";
import type { SelectOption } from "../ui/select.js";
import type { SecretKind } from "./password-input.js";

/** One choice a field offers, its label already translated: a select's option, and maybe kept. */
type FieldChoice = SelectOption & {
  /** A value saved before that is shown only while it's the value, as it's no longer offered. */
  readonly kept?: true;
};

/** One image a form's image choice offers (2.21): a Media image's id, name and thumbnail. */
type ImageChoiceOption = {
  readonly value: string;
  /** Already translated, or the image's own name. */
  readonly label: string;
  /** Its thumbnail's URL. */
  readonly thumbnail: string;
};

/** Nothing besides the label and help: a kind whose renderer needs nothing more. */
type Nothing = Readonly<Record<never, never>>;

/**
 * What each kind of field's renderer needs besides its label and help (R11): the app maps its own
 * definitions (`FieldDef`) to these, so a `select` renderer always gets its options.
 */
type FieldSpecs = {
  readonly text: {
    /** Shown while the field is empty, already translated. */
    readonly placeholder?: string;
    /** What the text is, for the keyboard phones show and the browser's checks (forms, 2.21). */
    readonly inputType?: "text" | "email" | "tel" | "url" | "password" | "date";
    /**
     * For a `password` field, what it holds, for its show button's words (#1735): "Show password"
     * by default, "Show token", "Show key" or "Show passphrase" (#1794).
     */
    readonly secret?: SecretKind;
    /** The longest text it takes: the model's limit for it (forms, 2.21). */
    readonly maxLength?: number;
    /**
     * Under its label, the panel's whole width, rather than beside it (#1007): for text that runs
     * long, such as a section's title.
     */
    readonly wide?: boolean;
  } & (
    | {
        /**
         * Why a value isn't acceptable (translated), or undefined if it is. The field then reports
         * its text only when the user is done with it (Enter or leaving it), and only if it is
         * acceptable: so on one line only.
         */
        readonly validate: (value: string) => string | undefined;
        readonly multiline?: false;
      }
    | {
        readonly validate?: undefined;
        /** Several lines, for a description or a postal address (forms, 2.21). */
        readonly multiline?: boolean;
        /**
         * With `multiline` and `maxLength`, a long text, such as the style brief (AS-1, 5.54): a
         * taller box, and how much of the limit is used, shown and read out from 80% of it, so the
         * limit is said before it's reached (5.54's plan critique). No hard cap: a longer text is
         * kept, and the form says it's too long (UI rules §9.1, what they entered stays).
         */
        readonly counted?: boolean;
      }
  );
  readonly select: { readonly options: readonly FieldChoice[] };
  readonly toggle: Nothing;
  /** Its steps, smallest first. */
  readonly slider: { readonly steps: readonly FieldChoice[] };
  readonly color: { readonly options: readonly FieldChoice[] };
  readonly spacing: { readonly options: readonly FieldChoice[] };
  /** The spacing tokens, and the sides it sets in order (top, right, bottom, left). */
  readonly box: {
    readonly options: readonly FieldChoice[];
    readonly sides: readonly FieldChoice[];
  };
  readonly list: {
    /** What one item is called ("Testimonial"), already translated. */
    readonly itemLabel: string;
    /** The fields of each item. */
    readonly itemFields: readonly ListItemFieldSpec[];
    /** The order of the items means nothing (attributes), so they can't be moved. */
    readonly orderless?: boolean;
    /** Why nothing more can be added, while it can't: it holds as many items as it may. */
    readonly addOff?: DisabledReasonText;
    /** Its add button ("Add a profile"), already translated; "Add {item}" when left out. */
    readonly addLabel?: string;
    /**
     * Each item's remove button, given the item's name as its row shows it ("Remove Instagram"), so
     * a list's buttons are told apart (#1736, UI rules §8.3); "Delete {item}" when left out.
     */
    readonly removeLabel?: (name: string) => string;
  };
  /** Drawn by the app: where a link goes (1.19). */
  readonly link: Nothing;
  /** Drawn by the app: a Media image and its alt text (1.16). */
  readonly image: Nothing;
  /** Drawn by the app: one of Lucide's icons, chosen in the icon picker (F-ED-22). */
  readonly icon: Nothing;
  /**
   * A whole number typed in (forms, 2.21: a device's width). Its value is the text as typed; the
   * form's schema reads the number from it.
   */
  readonly number: { readonly min?: number; readonly max?: number };
  /** A time of day, `HH:MM` (forms, 2.21: opening hours). */
  readonly time: Nothing;
  /** One of a few options, side by side (forms: what a link goes to, #391). */
  readonly choice: { readonly options: readonly FieldChoice[] };
  /** Any number of its options, in their order (forms, 2.21: the days a shop opens). */
  readonly multiChoice: { readonly options: readonly FieldChoice[] };
  /** One of Media's images, or none (forms, 2.21: the site's icon and share image). */
  readonly imageChoice: {
    readonly options: readonly ImageChoiceOption[];
    /** What choosing none means ("None", "The site's image"), already translated. */
    readonly noneLabel: string;
  };
  /**
   * A button that does something at once, holding no value (forms, #752: Settings › App's *AI
   * apps…*). Its label names what it's about; `button` says what it does, already translated.
   */
  readonly action: { readonly button: string; readonly run: () => void };
  /**
   * Drawn by the app: text with formatting and links, in the panel itself (fields/richtext/, #2853).
   * Its value is HTML, `maxLength` the longest the site keeps, formatting and all.
   */
  readonly richtext: { readonly maxLength: number };
  /** Drawn by the app: code (fields/code/, #1223). */
  readonly code: {
    /** What it's written in, which says how it's coloured, what's suggested and what's marked. */
    readonly language: CodeLanguage;
    /**
     * Calls `show` with the code as the site has it now, then each time the site changes it (Undo,
     * an AI app), at once, not at the next drawing. Returns how to stop. Left out in a form, where
     * only its box changes it, and Undo in the box is the box's own.
     */
    readonly follow?: ((show: (code: string) => void) => () => void) | undefined;
    /** Opens the code in a larger box; no button for it without. */
    readonly openLarger?: (() => void) | undefined;
    /** It's the larger box, in a dialog of its own. */
    readonly large?: boolean | undefined;
    /**
     * The addresses the form allows files from, as typed and not saved yet, in place of the site's:
     * a mark goes as its address is added.
     */
    readonly allowed?: readonly string[] | undefined;
    /** The anchors a link in the code can go to, where they aren't all of the site's. */
    readonly anchors?: (() => readonly string[]) | undefined;
  };
  /**
   * Drawn by the app: one of the theme's colours (the Theme tab, 2.3a), and what it says about the
   * colour's contrast with those it is used with, already translated: nothing when it passes AA.
   */
  readonly themeColor: {
    readonly warnings: readonly string[];
    /** Its hex code beside the picker; not in the Theme tab's open rows (TS-20). Shown unless false. */
    readonly code?: boolean | undefined;
    /**
     * A shade of it that reads with every colour it's used with, offered under the warnings
     * (#1174): its value, and a button's words for choosing it, already translated; none when it
     * reads. Asked for when the row is drawn, so nothing is worked out for a folded group's.
     */
    readonly suggestion?:
      | (() => { readonly value: unknown; readonly label: string } | undefined)
      | undefined;
  };
  /** Drawn by the app: one of the fonts the app has, chosen in the font picker (2.3a, UX-15). */
  readonly font: Nothing;
  /**
   * Drawn by the app: CSS classes (Advanced mode, F-ED-11, #276), with suggestions from the classes
   * the site's styles support as they're typed, a browser of them, and a warning for a class that
   * makes no style.
   */
  readonly classes: {
    /** Shown while the field is empty, already translated. */
    readonly placeholder?: string;
    /** Why a value isn't acceptable (translated), or undefined if it is: checked when it's done. */
    readonly validate: (value: string) => string | undefined;
  };
  /**
   * Drawn by the app: some of the site's pages, as checkboxes (HF-8, fields/pages/): the menu's
   * pages (`menu`), the others (`others`) or all of them (`all`, HF-5), the value their ids.
   */
  readonly pages: { readonly from: "menu" | "others" | "all" };
  /**
   * Drawn by the app: a part with controls and words of its own, which makes its changes itself and
   * holds no value (the Theme tab's *Your colours*, 5.60). It has the panel's width, and its label
   * isn't drawn: the search finds it by that, and its group's heading or its own names it.
   */
  readonly block: Nothing;
};

/** A kind of field: the renderer that draws it. */
export type FieldKind = keyof FieldSpecs;

/** The kinds that hold a plain value, which the package draws itself (a form's times and days too). */
export type PlainFieldKind =
  | "text"
  | "select"
  | "toggle"
  | "slider"
  | "color"
  | "spacing"
  | "time"
  | "multiChoice";

/**
 * What a field renderer needs to know about its field, by its kind (`FieldSpec<"select">`, or any
 * kind). The label and help are already translated.
 */
export type FieldSpec<K extends FieldKind = FieldKind> = {
  readonly [P in K]: {
    readonly kind: P;
    readonly label: string;
    /**
     * A sentence shown under the control: what the field does that its label can't say. The
     * control is described by it (`aria-describedby`).
     */
    readonly help?: string;
    /**
     * Every line the help may be, for help that says what the value chosen is like and changes with
     * it, as a theme's words do (#2109). It takes the row's width and always has room for the
     * tallest of them, so choosing another value never moves the fields below (#1949, #2434).
     */
    readonly helpAmong?: readonly string[];
  } & FieldSpecs[P];
}[K];

/**
 * The kinds an item of a list can have: plain values, and what the app draws in a row of a site's
 * own component's list, a picture, a link and rich text (#2942).
 */
export type ItemFieldKind = PlainFieldKind | "image" | "link" | "richtext";

/** One field of a list item. */
export type ListItemFieldSpec = FieldSpec<ItemFieldKind> & {
  readonly name: string;
};

/**
 * One item of a list's value, as the site keeps it (`ListItem`): its id, which stays with it when
 * the list is reordered, and its values.
 */
export type ListItem = { readonly id: string } & Readonly<Record<string, unknown>>;

/**
 * What a `list` renderer reports through `onChange` (F-ED-6): one change to the list, so the app
 * can record it as one labelled step ("Added Testimonial").
 */
export type ListChange =
  | { readonly type: "add" }
  | { readonly type: "move"; readonly id: string; readonly to: number }
  | { readonly type: "remove"; readonly id: string }
  | { readonly type: "edit"; readonly id: string; readonly name: string; readonly value: unknown };

/**
 * Whether a field can be changed now (#2187, UR-11): it can, or it can't and says why. There's no
 * off without a reason, so one doesn't compile. The field's row shows the reason in place of its
 * help; its controls are shown greyed out, Tab skips them, and a button among them takes it as its
 * `unavailable`.
 */
export type FieldAvailability =
  | { readonly disabled?: false; readonly disabledReason?: undefined }
  | {
      readonly disabled: true;
      /** Why it can't be changed now, from `reason()` or `componentReason()`. */
      readonly disabledReason: DisabledReasonText;
    };

/** A field's {@link FieldAvailability} from why it can't be changed: none while it can. */
export function fieldOff(reason: DisabledReasonText | undefined): FieldAvailability {
  return reason === undefined ? {} : { disabled: true, disabledReason: reason };
}

/** Props a field renderer gets, for a field of kind `K`. */
export type FieldRendererProps<K extends FieldKind = FieldKind> = FieldAvailability & {
  /** Unique within the panel; the control's DOM id, so its label points at it. */
  readonly id: string;
  /** The label's DOM id, for controls a `<label for>` can't name (groups): `aria-labelledby`. */
  readonly labelId: string;
  /** The DOM id of the field's help text, if it has one: the control's `aria-describedby`. */
  readonly helpId?: string;
  /**
   * The DOM id of the message saying why the field's value isn't acceptable, if there is one: the
   * control is marked invalid (`aria-invalid`) and described by it.
   */
  readonly errorId?: string;
  /**
   * A list's problems by item (2.21): by the item's id, then the field's name, each a translated
   * message to show by that field.
   */
  readonly itemErrors?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /**
   * A list's problems about whole items (#2629): by the item's id, a translated message to show on
   * its row, such as hours that overlap the ones above.
   */
  readonly itemOwnErrors?: Readonly<Record<string, string>>;
  /**
   * How many times its form has shown every problem (a Save, or a check before an action): as it
   * changes, a list opens its first item at fault. A problem shown as a field is left opens
   * nothing, or it would undo the click that left it (#2617).
   */
  readonly problemsRevealed?: number;
  /**
   * The name of the field it draws, where the Edit panel draws one: a renderer that measures by
   * it (a colour field, whose text colours are checked on a gradient's two ends, CT-13).
   */
  readonly name?: string;
  /**
   * It's drawn in a list item's row (#2942): what's asked of the selected element's own field, as
   * the canvas's *Edit* asks for its picture's picker, isn't asked of it.
   */
  readonly inItem?: true;
  readonly field: FieldSpec<K>;
  readonly value: unknown;
  /**
   * The value changed. Called on every keystroke of a text field and every step of a slider drag,
   * once per choice elsewhere. A `list` reports a {@link ListChange} instead of the new value.
   */
  onChange(value: unknown): void;
  /**
   * The user is done with the field: it lost focus, a slider was let go, a choice was made. A run
   * of changes (typing, a drag) ends here.
   */
  onCommit(): void;
};

/** A field renderer: draws one field's control. */
export type FieldRenderer<K extends FieldKind = FieldKind> = ComponentType<FieldRendererProps<K>>;

/**
 * The renderer for each kind (1.14): the Edit panel's built-in ones, and the app's own for the
 * kinds it draws (link, image) or draws its way (colour). A kind without one isn't shown.
 */
export type FieldRenderers = { readonly [K in FieldKind]?: FieldRenderer<K> };
