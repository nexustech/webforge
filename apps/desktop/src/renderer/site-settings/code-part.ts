import type { FieldRenderers, FormField, FormSchema, FormSpec } from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import {
  allowListText,
  CODE_PARTS,
  type SiteCode,
  type SiteDoc,
  sameJson,
  siteCodeSchema,
} from "@webforge/model";
import { z } from "zod";
import { disposers } from "../editor/disposers.js";
import type { EditorSession } from "../editor/editor-session.js";
import {
  type OpenSettings,
  type SettingsRegistry,
  settingsPart,
} from "../editor/settings-registry.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, type CommandRegistry } from "../shell/commands.js";
import type { PreferencesStore } from "../shell/preferences-store.js";
import { keepNewer, keepNewerEntries } from "./keep-newer.js";

/**
 * What the Custom code section edits (F-ED-15, C7, 3.9): the site's own code as typed, and the
 * outside addresses its code may load files from (C8), each a row with an id while it's open.
 */
export type CodeForm = {
  readonly css: string;
  readonly js: string;
  readonly head: string;
  readonly bodyEnd: string;
  readonly allowed: readonly { readonly id: string; readonly url: string }[];
};

/** What the section saves: the site's code, and its allowed outside addresses. */
export type SavedCode = {
  readonly code: SiteCode;
  readonly allowedExternalUrls: readonly string[];
};

/** The section's id, as the Settings dialog lists it and a step that needs it opens it on. */
const CODE_SECTION = "code";

/** The form for `site`'s code, as the dialog opens with it. */
export function toCodeForm(site: SiteDoc): CodeForm {
  const { css, js, head, bodyEnd } = site.code;
  return {
    css,
    js,
    head,
    bodyEnd,
    allowed: site.settings.allowedExternalUrls.map((url, index) => ({
      id: `allowed-${index}`,
      url,
    })),
  };
}

/**
 * An address the site's code may load from: `https://` only, since a published site is served over
 * https, where a browser blocks an `http://` script or stylesheet as mixed content.
 */
const allowedAddressSchema = z.url({ protocol: /^https$/, hostname: z.regexes.domain });

const savedCodeSchema = z.strictObject({
  code: siteCodeSchema,
  allowedExternalUrls: z.array(allowedAddressSchema),
});

/** Checks what the form describes, an allowed address that isn't a web address in its own words. */
const codeSchema: FormSchema<SavedCode> = {
  "~standard": {
    validate: (value) => {
      const parsed = savedCodeSchema.safeParse(value);
      if (parsed.success) return { value: parsed.data };
      return {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path,
          message:
            issue.path[0] === "allowedExternalUrls" ? t("site.code.error.address") : issue.message,
        })),
      };
    },
  },
};

/**
 * The section's fields: the four parts of the site's code, then the allowed addresses. Each part is
 * marked by the addresses as they're typed, before they're saved.
 */
function codeFields(values: CodeForm): FormField[] {
  const allowed = values.allowed.map((row) => row.url);
  return [
    {
      kind: "code",
      name: "css",
      language: "css",
      allowed,
      path: "code.css",
      label: t("site.code.css"),
      help: t("site.code.cssHint"),
    },
    {
      kind: "code",
      name: "js",
      language: "javascript",
      allowed,
      path: "code.js",
      label: t("site.code.js"),
      help: t("site.code.jsHint"),
    },
    {
      kind: "code",
      name: "head",
      language: "html",
      allowed,
      path: "code.head",
      label: t("site.code.head"),
      help: t("site.code.headHint"),
    },
    {
      kind: "code",
      name: "bodyEnd",
      language: "html",
      allowed,
      path: "code.bodyEnd",
      label: t("site.code.bodyEnd"),
      help: t("site.code.bodyEndHint"),
    },
    {
      kind: "list",
      name: "allowed",
      path: "allowedExternalUrls",
      label: t("site.code.allowed"),
      help: t("site.code.allowedHint"),
      itemLabel: t("site.code.allowedAddress"),
      addLabel: t("site.code.allowedAdd"),
      removeLabel: (name) => t("ui.removeNamed", { name }),
      // Each address is allowed or not; their order means nothing.
      orderless: true,
      itemFields: [
        {
          kind: "text",
          name: "url",
          label: t("site.code.allowedAddress"),
          inputType: "url",
          placeholder: "https://",
        },
      ],
      newItem: () => ({ url: "" }),
    },
  ];
}

/** The section's form, all of it in one group. */
export function codeSpec(): FormSpec<CodeForm, SavedCode> {
  return {
    groups: [{ id: CODE_SECTION, label: t("site.code.title") }],
    fields: (values) => codeFields(values).map((field) => ({ ...field, group: CODE_SECTION })),
    schema: codeSchema,
    toModel: (values) => ({
      code: { css: values.css, js: values.js, head: values.head, bodyEnd: values.bodyEnd },
      allowedExternalUrls: values.allowed.map((row) => row.url.trim()),
    }),
  };
}

/**
 * Saves the site's code and allowed addresses as one undo step, or nothing when neither changed:
 * only what differs from `opened`, the site as the section opened with it, so a part an AI app
 * changed meanwhile stays (#3126). What the owner wrote in its running parts and its addresses is
 * theirs (#649), and only that: a part they left alone may be newer than what they saw.
 */
export function saveSiteCode(
  session: Pick<EditorSession, "edit" | "codeWritten"> & {
    readonly history: Pick<EditorSession["history"], "document">;
  },
  saved: SavedCode,
  opened: SiteDoc,
): boolean {
  const site = session.history.document.getState();
  const { bundled, ...now } = site.code;
  const { bundled: _, ...before } = opened.code;
  const code = keepNewer<SiteCode>(before, saved.code, now);
  const allowedNow = site.settings.allowedExternalUrls;
  const allowed = keepNewerEntries(
    // As the form gives them back untouched, so a space it trims isn't a change.
    opened.settings.allowedExternalUrls.map((url) => url.trim()),
    saved.allowedExternalUrls,
    allowedNow,
    (url) => url,
  );
  if (sameJson(now, code) && sameJson(allowedNow, allowed)) return false;
  session.edit("props", t("site.code.history"), (draft) => {
    // The files kept with the site (Download and bundle) aren't the form's: they stay.
    draft.code = {
      ...code,
      ...(bundled === undefined ? {} : { bundled: draft.code.bundled }),
    };
    draft.settings.allowedExternalUrls = [...allowed];
  });
  // Written over what the part opened with: by the site's now, someone else's code undone meanwhile
  // would come back as theirs. One left alone is written over itself, which says nothing.
  for (const part of CODE_PARTS) session.codeWritten(before[part], saved.code[part]);
  // The addresses are one list, which newer ones stay in: theirs only if the list now is.
  session.codeWritten(allowListText(allowedNow), allowListText(allowed));
  return true;
}

/** The site's code as a part of Settings, under *This site*, saving with `save`. */
export function siteCodePart(
  site: SiteDoc,
  save: (saved: SavedCode) => void,
  renderers?: FieldRenderers,
): OpenSettings {
  return settingsPart({
    id: CODE_SECTION,
    heading: "site",
    label: t("site.code.title"),
    spec: codeSpec(),
    initial: toCodeForm(site),
    save,
    renderers,
  });
}

/** Whether `site` has code of its own, or addresses its code may load from. */
const hasOwnCode = ({ code, settings }: SiteDoc) =>
  [code.css, code.js, code.head, code.bodyEnd].some((part) => part.trim() !== "") ||
  settings.allowedExternalUrls.length > 0;

/** What registering Custom Code takes besides Settings and the session. */
type SiteCodeDeps = {
  /** The editor level: Advanced mode shows Custom Code (T2). */
  readonly preferences: Pick<PreferencesStore, "getState" | "subscribe">;
  /** The command palette and menus. */
  readonly commands: Pick<CommandRegistry, "register" | "update">;
  /** How its code is drawn (#1223). */
  readonly renderers: FieldRenderers;
};

/**
 * The open site's Custom Code in Settings, after Site Settings: shown in Advanced mode (T2), as
 * technical words are, and in Simple mode too once the site has code of its own, so a Site Check
 * finding in it can be shown and fixed (3.9). Saved as one undo step.
 */
export function registerSiteCode(
  registry: SettingsRegistry,
  session: EditorSession,
  { preferences, commands, renderers }: SiteCodeDeps,
): () => void {
  /** Whether Settings shows Custom Code: in Advanced mode, or once the site has code of its own. */
  const shown = () =>
    preferences.getState().preferences.editorLevel === "advanced" ||
    hasOwnCode(session.history.document.getState());
  // *Custom Code…* (3.14): where the CSS tab sends CSS of the person's own, and the palette too.
  // On only while Settings shows it, as the mode or the site's code changes.
  let enabled = shown();
  const state = () => availability(enabled ? undefined : reason("site.code.open.advanced"));
  const removeCommand = commands.register({
    id: COMMAND_IDS.customCode,
    label: t("site.code.open"),
    ...state(),
    run: async () => {
      await registry.show(CODE_SECTION, CODE_SECTION);
    },
  });
  const follow = () => {
    if (shown() === enabled) return;
    enabled = !enabled;
    commands.update(COMMAND_IDS.customCode, state());
  };
  const stops = disposers(
    preferences.subscribe(follow),
    session.history.document.subscribe(follow),
  );
  const removePart = registry.register({
    id: CODE_SECTION,
    heading: "site",
    order: 1,
    open: () => {
      const opened = session.history.document.getState();
      return shown()
        ? siteCodePart(
            opened,
            (saved) => {
              saveSiteCode(session, saved, opened);
            },
            renderers,
          )
        : undefined;
    },
  });
  return () => {
    stops.dispose();
    removeCommand();
    removePart();
  };
}
