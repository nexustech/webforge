import type { Guide } from "../shared/ipc/app.js";
import { appChannels } from "../shared/ipc/app.js";
import type { CallsFeature } from "./app-feature.js";
import { registerDomain } from "./ipc.js";

/**
 * Where each guide goes: Site Check's to Google's own pages for a Business Profile and for Search
 * Console (3.17, SEO-7), and the assistant's to OpenRouter's page for adding credit (5.20). Fixed
 * here, so the renderer names a guide, never an address.
 */
export const GUIDE_ADDRESSES: Readonly<Record<Guide, string>> = {
  businessProfile: "https://www.google.com/business/",
  searchConsole: "https://search.google.com/search-console",
  openRouterCredits: "https://openrouter.ai/settings/credits",
};

/** What the guides' calls work with (#2003). */
export type GuidesDeps = {
  readonly openExternal: (url: string) => Promise<void>;
};

/**
 * The guides' call as a feature (#2003), `app:open-guide`: opens a guide's page in the default
 * browser (`shell.openExternal`), answering `false` when it couldn't.
 */
export function guidesFeature(deps: GuidesDeps): CallsFeature {
  return {
    register(ipc, isTrustedSender) {
      const { openExternal } = deps;
      registerDomain(
        ipc,
        isTrustedSender,
        { openGuide: appChannels.openGuide },
        {
          openGuide: async (guide) => {
            try {
              await openExternal(GUIDE_ADDRESSES[guide]);
              return true;
            } catch {
              return false;
            }
          },
        },
      );
    },
  };
}
