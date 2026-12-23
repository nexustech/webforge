import { helpChannels, helpWindowChannels } from "../shared/ipc/help.js";
import type { CallsFeature } from "./app-feature.js";
import type { HelpWindows } from "./help-window.js";
import { registerDomain } from "./ipc.js";
import { logFailure } from "./log.js";

/** What Help's calls work with (#2003). */
export type HelpDeps = {
  readonly help: Pick<HelpWindows, "open" | "isHelpPage">;
  readonly openExternal: (url: string) => Promise<void>;
};

/**
 * The `help` calls as a feature (5.4b, #2003), each from its own window only: the editor's opens
 * Help, and the Help window's page opens a page on the web in the browser. The Help window can call
 * nothing else, as every other call checks for the editor's page.
 */
export function helpFeature(deps: HelpDeps): CallsFeature {
  return {
    register(ipc, isEditorPage) {
      const { help, openExternal } = deps;
      registerDomain(ipc, isEditorPage, helpChannels, {
        open: (target) => {
          help.open(target);
          return true;
        },
      });
      // The Help window's own calls, from its page only.
      registerDomain(ipc, help.isHelpPage, helpWindowChannels, {
        openExternal: async (url) => {
          try {
            await openExternal(url);
            return true;
          } catch (error) {
            logFailure("Webforge could not open a help page's link", error);
            return false;
          }
        },
      });
    },
  };
}
