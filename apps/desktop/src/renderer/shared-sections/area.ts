import type { Area, EditorContext } from "../editor/areas.js";
import { SiteWide } from "../editor/window-services.js";
import { followLayoutLock } from "../shell/preferences-store.js";
import { registerSharedSectionCommands } from "./SharedSectionCommands.js";

/** The shared-section commands (1.29), after the canvas's own actions (2.20, B1). */
export const sharedSectionCommandsArea: Area<EditorContext> = {
  id: "sharedSectionCommands",
  uses: [SiteWide],
  register: ({ engine, session, commands, preferences, dialogs, use }) =>
    engine.whileMounted(({ connection }) => {
      const sharedCommands = registerSharedSectionCommands(
        commands,
        session,
        connection.flush,
        dialogs.nameSharedSection,
        use(SiteWide),
      );
      const stopLock = followLayoutLock(preferences, sharedCommands.setLayoutLocked);
      return () => {
        stopLock();
        sharedCommands.remove();
      };
    }),
};
