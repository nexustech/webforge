import { assistantChannels } from "../shared/ipc/assistant.js";
import type { AppFeature } from "./app-feature.js";
import type { AssistantFeatureDeps, AssistantPart } from "./assistant/assistant-part.js";
import { createCopilotHolder } from "./assistant/copilot-holder.js";
import { firstUse } from "./first-use.js";
import { registerDomainAtFirstUse } from "./ipc.js";

/**
 * The assistant (6.9a, ADR 0026, #985): its calls, registered once Electron is ready, its service
 * loaded at the first of them (#2884). What a start and a quit do is Copilot's holder's, and loads
 * no service. `load` is a test's own.
 */
export function assistantFeature(
  deps: AssistantFeatureDeps,
  load = () => import("./assistant/assistant-part.js"),
): AppFeature {
  const copilot = createCopilotHolder({
    userData: deps.userData,
    tokens: () => assistant.loaded()?.copilotTokens,
  });
  const assistant = firstUse<AssistantPart>(async () =>
    (await load()).assistantPart(deps, copilot),
  );
  /**
   * Whatever is under way ends: no Cancel or Stop will come from a page that's gone (#2671). What
   * was asked for while the service loads ends once it has begun, and nothing asked for since does.
   */
  const endAll = () => assistant.runIfAsked((part) => part.endAll());
  /** The page showing GitHub's code goes with the window's page: no site's, so no site ends it. */
  const pageGone = () =>
    assistant.runIfAsked((part) => {
      part.endAll();
      part.endGitHubSignIn();
    });
  return {
    // The folders a crash left of Copilot's runtime (6.37c), at every start.
    started: () => void copilot.sweep(),
    // The runtime itself: told to stop first, and waited for once the site has closed, so a slow
    // one holds nothing else up.
    closing: async () => void copilot.stop(),
    quit: () => copilot.stop(),
    // A site closed, or another opened over it: its drafts and replies end with it.
    site: { closed: endAll },
    // The window's page going (a reload, a hand-off's, the window closed): its own end (#2682).
    page: { loading: pageGone, gone: pageGone },
    register: (ipc, isTrustedSender) =>
      registerDomainAtFirstUse(ipc, isTrustedSender, assistantChannels, {
        run: (work) => assistant.run(({ calls }) => work(calls)),
      }),
  };
}
