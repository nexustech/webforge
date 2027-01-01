import { render } from "@testing-library/react";
import { t } from "@webforge/i18n";
import type { WebforgeApi } from "../../../shared/webforge-api.js";
import type { Area, EditorContext, WindowContext } from "../../editor/areas.js";
import type { EditorSession } from "../../editor/editor-session.js";
import { createSettingsRegistry } from "../../editor/settings-registry.js";
import { CommandRegistryProvider, useCommand } from "../../shell/command-context.js";
import type { CommandId } from "../../shell/command-ids.js";
import type { PreferencesStore } from "../../shell/preferences-store.js";
import type { ShellArea, StartContext } from "../../shell/shell-context.js";
import { createWindowDialogs, WindowDialogs } from "../../shell/window-dialogs.js";
import { createRecentList } from "../../start/recent-list.js";
import { SiteOpeningNotice } from "../../start/SiteOpeningNotice.js";
import { registriesForTest } from "../fixtures.js";
import { windowServicesForTest } from "../window-services.js";
import type { CallEntry } from "./call-judge.test-helper.js";

/** What an area of the canvas's is given of it: nothing pending in it to record first. */
const CANVAS = { connection: { flush: () => undefined } };

/** The command `id` as a menu has it: there once it's registered, and off while it is. */
function Run({ id }: { readonly id: CommandId }) {
  const command = useCommand(id);
  if (command === undefined) return null;
  return (
    <button type="button" disabled={command.enabled === false} onClick={() => void command.run()}>
      {command.label}
    </button>
  );
}

/** A window's area drawn alone, for the calls check: what it's registered with. */
type DrawnArea = {
  readonly area: Area<WindowContext> | Area<EditorContext> | ShellArea<StartContext>;
  readonly api: WebforgeApi;
  readonly session: EditorSession;
  /** The commands a menu would run, each a button named as the menu names it. */
  readonly commands?: readonly CommandId[];
  /** The panel of the area's to draw, by its id. */
  readonly panel?: string;
  /** The person's preferences, for an area that changes them through main. */
  readonly preferences?: PreferencesStore;
};

/**
 * Registers `area` as the window does, on a stand-in for main, and draws its dialogs with a button
 * for each of its `commands` (#3138): so an entry tries the area's own wiring, not a part of it.
 * Answers how to read its site, as an entry's `draw` does.
 */
export function drawArea({
  area,
  api,
  session,
  commands: shown = [],
  panel,
  preferences,
}: DrawnArea): ReturnType<CallEntry["draw"]> {
  const registries = registriesForTest();
  const windowDialogs = createWindowDialogs();
  const { commands, panels } = registries;
  const services = windowServicesForTest({ api, session, commands, panels });
  // Only what an area uses of the window's context.
  const context = {
    ...registries,
    ...(preferences === undefined ? {} : { preferences }),
    api,
    session,
    windowDialogs,
    settings: createSettingsRegistry(),
    info: { name: "Webforge", version: "1.0.0" },
    siteOpen: true,
    recentSites: createRecentList(api.project, t("site.start.listUnreadable")),
    openSite: session.history.document,
    startOver: () => undefined,
    // The canvas, there from the start, for an area that waits for it.
    engine: { whileMounted: (start: (canvas: object) => () => void) => start(CANVAS) },
    use: services.forArea(area as Area<WindowContext>),
  } as unknown as WindowContext & EditorContext & StartContext;
  area.register(context);
  const Panel = panels.list().find(({ id }) => id === panel)?.component;
  render(
    <CommandRegistryProvider registry={commands}>
      {shown.map((id) => (
        <Run key={id} id={id} />
      ))}
      {Panel === undefined ? null : <Panel />}
      <WindowDialogs registry={windowDialogs} />
      <SiteOpeningNotice className="" />
    </CommandRegistryProvider>,
  );
  return { site: () => session.history.document.getState() };
}
