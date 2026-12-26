import {
  type Assistant,
  type AssistantServiceOptions,
  createAssistantService,
} from "./assistant-service.js";
import { type CopilotHolder, createCopilotHolder } from "./copilot-holder.js";

/** The service and the holder of Copilot's runtime, as {@link serviceWithCopilot} joins them. */
export type ServiceWithCopilot = {
  readonly service: Assistant;
  readonly copilot: CopilotHolder;
};

/**
 * The assistant's service with a holder of Copilot's runtime that has its tokens from it, as
 * `assistantFeature` joins them. `path` is where the runtime's stand-in is: `fakeRuntime`'s.
 */
export function serviceWithCopilot(
  options: Omit<AssistantServiceOptions, "copilot">,
  path?: () => string,
): ServiceWithCopilot {
  const copilot = createCopilotHolder({
    userData: options.dir,
    ...(path === undefined ? {} : { path }),
    tokens: () => service.copilotTokens,
  });
  const service: Assistant = createAssistantService({ ...options, copilot });
  return { service, copilot };
}
