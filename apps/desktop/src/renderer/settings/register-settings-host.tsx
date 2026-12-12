import { reason, t } from "@webforge/i18n";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { disposers } from "../editor/disposers.js";
import type { OpenSettings, SettingsRegistry } from "../editor/settings-registry.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, type CommandRegistry } from "../shell/commands.js";
import type { WindowDialogRegistry } from "../shell/window-dialogs.js";
import { SettingsDialog } from "./SettingsDialog.js";

/**
 * The dialog as it was opened: its parts then (R9), the section it opened on, and who to tell when
 * it closes, for a step that opened it ({@link SettingsRegistry.show}).
 */
type Shown = {
  readonly open: boolean;
  readonly parts: readonly OpenSettings[];
  readonly group?: string;
  readonly closed?: (saved: boolean) => void;
};

/** Where Settings… registers, and what it opens. */
type SettingsHostContext = {
  readonly commands: Pick<CommandRegistry, "register" | "update">;
  readonly windowDialogs: Pick<WindowDialogRegistry, "register">;
  readonly settings: SettingsRegistry;
  /**
   * Whether a site is open, with Site › Site Settings… for it; not on the start screen, where
   * Settings… shows the app's parts alone (#1016).
   */
  readonly siteOpen: boolean;
};

/**
 * File › Settings… and Site › Site Settings… (LF-12, F-SET-1, #1016), also in the command box:
 * both open the one {@link SettingsDialog}, drawn by the window, on App's first section or on This
 * site's. Without a site (the start screen), Settings… alone. A step that needs a setting opens it
 * on its section ({@link SettingsRegistry.show}). Returns what removes them.
 */
export function registerSettingsHost({
  commands,
  windowDialogs,
  settings,
  siteOpen,
}: SettingsHostContext): () => void {
  const shown = createStore<Shown>(() => ({ open: false, parts: [] }));
  const hasSite = () => settings.list().some((entry) => entry.heading === "site");
  // Site Settings… is on while a site's part is there, and says why not otherwise (#2187).
  const siteAvailability = () =>
    availability(hasSite() ? undefined : reason("shell.disabled.noSite"));
  /** Opens the dialog on the first section of `heading`'s first part. */
  const open = (heading: "app" | "site") => {
    const entries = settings.list();
    const parts = entries.flatMap((entry) => entry.open() ?? []);
    const first = entries.find((entry) => entry.heading === heading);
    const part = parts.find((each) => each.form.id === first?.id);
    // Site Settings… with no site's part to show: nothing to open (its command is off then).
    if (heading === "site" && part === undefined) return;
    const group = part?.form.spec.groups?.[0]?.id ?? "";
    shown.setState(
      { open: true, parts, ...(part === undefined ? {} : { group: `${part.form.id}:${group}` }) },
      true,
    );
  };
  const close = (saved: boolean) => {
    shown.getState().closed?.(saved);
    shown.setState(({ parts }) => ({ open: false, parts }), true);
  };

  function Settings() {
    const { open: isOpen, parts, group } = useStore(shown);
    return (
      <SettingsDialog
        open={isOpen}
        parts={parts}
        initialGroup={group}
        onSaved={() => close(true)}
        onCancel={() => close(false)}
      />
    );
  }

  return disposers(
    windowDialogs.register({ id: "settings", component: Settings, close: () => close(false) }),
    commands.register({
      id: COMMAND_IDS.settings,
      label: t("settings.command"),
      menu: "file",
      run: () => open("app"),
    }),
    ...(siteOpen
      ? [
          commands.register({
            id: COMMAND_IDS.siteSettings,
            label: t("site.settings.command"),
            // Site › Site Settings…, with the theme (#1016).
            menu: "site",
            ...siteAvailability(),
            run: () => open("site"),
          }),
          // Site Settings… is on while a site's part is there, as other site-only commands are.
          settings.subscribe(() => commands.update(COMMAND_IDS.siteSettings, siteAvailability())),
        ]
      : []),
    // A step that needs a setting opens the dialog on its section, and hears how it closed.
    settings.onShow(({ part, group, closed }) => {
      const parts = settings.list().flatMap((entry) => entry.open() ?? []);
      if (!parts.some((each) => each.form.id === part)) {
        closed(false);
        return;
      }
      shown.setState({ open: true, parts, group: `${part}:${group}`, closed }, true);
    }),
  ).dispose;
}
