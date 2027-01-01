import { themesChannels } from "../shared/ipc/themes.js";
import type { AppFeature } from "./app-feature.js";
import { registerDomain } from "./ipc.js";
import type { MyThemes } from "./my-themes.js";

/** What My themes works with (#2003). */
export type MyThemesDeps = {
  readonly themes: MyThemes;
};

/**
 * My themes as a feature (2.23, A12, #2003): the person's own themes kept on this computer,
 * listed, kept and removed in `themes` (main checks each theme against the model), and their last
 * write finished before Webforge exits.
 */
export function myThemesFeature(deps: MyThemesDeps): AppFeature {
  return {
    register(ipc, isTrustedSender) {
      const { themes } = deps;
      registerDomain(ipc, isTrustedSender, themesChannels, {
        list: () => themes.list(),
        keep: (theme, closing) => themes.keep(theme, closing),
        remove: (id) => themes.remove(id),
      });
    },
    quit: () => deps.themes.idle(),
  };
}
