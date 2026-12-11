import { createStore } from "zustand/vanilla";
import type { Area, EditorContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { provide } from "../editor/services.js";
import type { SharedSectionNaming as Naming } from "../editor/shared-sections.js";
import { SharedSectionNamingRequest, SiteWide } from "../editor/window-services.js";
import { followLayoutLock } from "../shell/preferences-store.js";
import {
  registerSharedSectionCommands,
  sharedSectionNameOverlay,
} from "./SharedSectionCommands.js";

/**
 * The shared-section commands (1.29), after the canvas's own actions (2.20, B1), and the dialog
 * that asks for a shared section's name, which the Add panel's shared sections open too (#2006).
 */
export const sharedSectionCommandsArea: Area<EditorContext> = {
  id: "sharedSectionCommands",
  uses: [SiteWide],
  provides: [provide(SharedSectionNamingRequest, () => createStore<Naming | null>(() => null))],
  register: ({ engine, session, commands, preferences, overlays, use }) => {
    const naming = use(SharedSectionNamingRequest);
    return disposers(
      overlays.register({ id: "sharedSectionName", component: sharedSectionNameOverlay(naming) }),
      // The store outlives the editor: an editor drawn again asks for no name it didn't ask for.
      () => naming.setState(null, true),
      engine.whileMounted(({ connection }) => {
        const sharedCommands = registerSharedSectionCommands(
          commands,
          session,
          connection.flush,
          (asked) => naming.setState(asked, true),
          use(SiteWide),
        );
        const stopLock = followLayoutLock(preferences, sharedCommands.setLayoutLocked);
        return () => {
          stopLock();
          sharedCommands.remove();
        };
      }),
    ).dispose;
  },
};
