import { render } from "@testing-library/react";
import type { WebforgeApi } from "../../../shared/webforge-api.js";
import type { Area, EditorContext, WindowContext } from "../../editor/areas.js";
import type { EditorSession } from "../../editor/editor-session.js";
import { createSettingsRegistry } from "../../editor/settings-registry.js";
import type { CommandId } from "../../shell/command-ids.js";
import { createWindowDialogs, WindowDialogs } from "../../shell/window-dialogs.js";
import { registriesForTest } from "../fixtures.js";
import { windowServicesForTest } from "../window-services.js";
import type { CallEntry } from "./call-judge.test-helper.js";

/** A window's area drawn alone, for the calls check: what it's registered with. */
type DrawnArea = {
  readonly area: Area<WindowContext> | Area<EditorContext>;
  readonly api: WebforgeApi;
  readonly session: EditorSession;
  /** The commands a menu would run, each a button named as the menu names it. */
  readonly commands?: readonly CommandId[];
  /** The panel of the area's to draw, by its id. */
  readonly panel?: string;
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
}: DrawnArea): ReturnType<CallEntry["draw"]> {
  const registries = registriesForTest();
  const windowDialogs = createWindowDialogs();
  const { commands, panels } = registries;
  const services = windowServicesForTest({ api, session, commands, panels });
  // Only what an area uses of the window's context.
  const context = {
    ...registries,
    api,
    session,
    windowDialogs,
    settings: createSettingsRegistry(),
    use: services.forArea(area),
  } as unknown as WindowContext & EditorContext;
  area.register(context);
  const Panel = panels.list().find(({ id }) => id === panel)?.component;
  render(
    <>
      {shown.map((id) => (
        <button key={id} type="button" onClick={() => void commands.run(id)}>
          {commands.get(id)?.label}
        </button>
      ))}
      {Panel === undefined ? null : <Panel />}
      <WindowDialogs registry={windowDialogs} />
    </>,
  );
  return { site: () => session.history.document.getState() };
}
