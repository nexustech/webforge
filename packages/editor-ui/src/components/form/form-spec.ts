import type { DisabledReasonText } from "@webforge/i18n";
import type { ReactNode } from "react";
import type { FieldAvailability, FieldSpec } from "../edit/field-spec.js";

/** A form's values by field name, as the person edits them: text as typed, lists with ids. */
export type FormValues = Readonly<Record<string, unknown>>;

/** One field of a form (2.21): what it is, as an Edit panel field is, and where its value lives. */
export type FormField = FieldSpec &
  FieldAvailability & {
    /** Its value's key in the form's values. */
    readonly name: string;
    /**
     * Where the schema checks it, dotted, with `*` for a list's position (`social.profiles.*.url`);
     * its name when left out. The schema's issues at this path are the field's.
     */
    readonly path?: string;
    /** The group (tab) it shows in, one of the form's `groups`; none when the form has none. */
    readonly group?: string;
    /** How wide its control is: a few characters, half the form, or the form's width (the default). */
    readonly width?: "sm" | "md" | "full";
    /**
     * Under the form's **More Options**, folded until the person opens it, or a check finds a problem
     * in it: what most people can leave as it is (#1172).
     */
    readonly more?: boolean;
    /**
     * Whether it may be left empty, marked so after its label (UR-4, #1757), as it says each time
     * the fields are drawn. Left out, the form finds it from the schema for a field you type in
     * ({@link optionalOf}), once, from the values it's first drawn with. Set it where that can't
     * tell: when it's needed or not by what other fields hold, or for a field whose `path` is `""`
     * (the whole value), which every problem is about. A disabled field is never marked.
     */
    readonly optional?: boolean;
    /** A list's new item's values, when the person adds one (an id is added). */
    readonly newItem?: () => FormValues;
  };

/**
 * Why a value isn't acceptable: the schema path it is about, and a translated message. A text
 * longer than the schema allows also says its limit (`maxLength`), so a held Save can say "too
 * long" from the schema's own number (#2231). A schema that rewrites its issues (a message of the
 * form's own) keeps the rest of each, as `{ ...issue, message }`: without its `code` and `maximum`
 * the limit is lost, and Save falls back to the form's own reason.
 */
export type FormIssue = {
  readonly path: readonly PropertyKey[];
  readonly message: string;
  readonly maxLength?: number;
};

/** What a schema's check gives: the checked value, or what is wrong with it. */
export type FormSchemaResult<Out> =
  | { readonly value: Out; readonly issues?: undefined }
  | {
      readonly issues: readonly {
        readonly message: string;
        readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] | undefined;
      }[];
    };

/**
 * The schema a form's values are checked against, as a Standard Schema (standardschema.dev): the
 * model's zod schemas are, so limits and messages come from one place (B3), and editor-ui needs
 * neither zod nor the model. Checks must be synchronous.
 */
export type FormSchema<Out> = {
  readonly "~standard": {
    readonly validate: (value: unknown) => FormSchemaResult<Out> | Promise<FormSchemaResult<Out>>;
  };
};

/**
 * A form (2.21, B3): its fields, drawn by the field renderers as the Edit panel's are, and the
 * schema its values must pass. Dialogs declare one instead of drawing their own fields.
 */
export type FormSpec<V extends FormValues, Out> = {
  /**
   * Its tabs, in order; none for a form on one page. Groups with a `heading` are listed down the
   * side instead, under their headings (LF-12's Settings: "App", "This site").
   */
  readonly groups?: readonly {
    readonly id: string;
    readonly label: string;
    readonly heading?: string;
  }[];
  /** Its fields, in order: fixed, or as the values ask (a form service's one value). */
  readonly fields: readonly FormField[] | ((values: V) => readonly FormField[]);
  readonly schema: FormSchema<Out>;
  /** The values as the schema takes them: trimmed, in the model's shape. */
  readonly toModel: (values: V) => unknown;
  /** Problems the schema can't see (a name that's taken), with the field's path. */
  readonly check?: (values: V) => readonly FormIssue[];
  /** The values after a change, made consistent (a new form service clears the old one's value). */
  readonly adjust?: (next: V, previous: V) => V;
  /**
   * Whether **More Options** starts open, from the values the form starts from: when something
   * folded there needs a look at once (plain FTP's warning, #1172). Folded when left out.
   */
  readonly moreOpen?: (values: V) => boolean;
  /**
   * Beside **More Options** while it is folded: what its fields hold, in a few words ("SFTP · port
   * 2222 · /site"), so nothing set there goes unseen; already translated. By the tab's group, in a
   * form with tabs.
   */
  readonly moreSummary?: (values: V, group: string | undefined) => string | undefined;
  /**
   * Why Save is off while the values can't be saved, from `reason(key)` (UR-11), or `false` while
   * they can (#1756): given `problems`, every problem the values have now, shown or not, so it
   * names the first. A first problem that is a text too long, of a field the form shows, is
   * said by the form itself, from the schema's limit, and this isn't asked (#2231): a form says
   * only what's its own. Only a small dialog holds Save (the Link, Device, canvas width, Name and
   * own theme dialogs), or one that waits on something outside its values (Netlify's sites, #3138);
   * every other form lets Save be pressed and shows what's wrong.
   * A field's own problem shows as the focus leaves it, whichever kind.
   */
  readonly holdSave?: (values: V, problems: readonly FormIssue[]) => false | DisabledReasonText;
  /**
   * What the form shows after a field besides it, by the field's name, from the values as typed:
   * Page Settings' search result under its title and description (3.16), or a button that checks
   * the form first (`form.validate`: Test Connection, #1014). Drawn in the form only; a part of
   * Settings (`combineForms`) has none.
   */
  readonly after?: (values: V, form: FormActions) => Readonly<Partial<Record<string, ReactNode>>>;
  /**
   * Whether each field but an on/off one keeps a line for its error while it has none, so Save
   * showing errors moves nothing under the pointer (#1441): for a form whose errors are likely, as
   * the web host's. Left out, a field's error adds its line when it shows.
   */
  readonly reserveErrorRoom?: boolean;
};

/** What a form's own content (`after`) can ask of the form. */
export type FormActions = {
  /**
   * Checks the values as Save does, and shows the problems `counts` keeps (all of them when left
   * out), the first field with one focused: those problems, none when the values pass.
   */
  readonly validate: (counts?: (issue: FormIssue) => boolean) => readonly FormIssue[];
  /**
   * Shows field `name` and puts the focus on it: its tab chosen and its **More Options** opened.
   * For a problem the form's own content found (a test of the connection, #1172).
   */
  readonly show: (name: string) => void;
};
