import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach } from "vitest";
import { ASSISTANT_CONSENT_VERSION } from "../../shared/ipc/assistant.js";
import { MARKER } from "../log-capture.test-helper.js";
import { COPILOT_KEY } from "./assistant-providers.js";
import type { AssistantServiceOptions } from "./assistant-service.js";
import { fakeRuntime } from "./copilot/fake-runtime.test-helper.js";
import type { RuntimePlan } from "./copilot/fake-runtime-process.test-helper.js";
import { fakeGitHub, gitHubService } from "./fake-github.test-helper.js";
import { keptAs } from "./github-tokens.js";
import type { ServiceWithCopilot } from "./service-with-copilot.test-helper.js";

// Before the hook below, so each service has stopped by the time its folder goes.
const tempDir = tempDirFactory("webforge-copilot-");
const open: ServiceWithCopilot["copilot"][] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((copilot) => copilot.stop()));
});

/** The token to use of the pair {@link signInToCopilot} keeps. */
export const COPILOT_TOKEN = `${MARKER}-access-0`;

/** Keeps a GitHub sign-in's pair, its token good for `hoursLeft` more. */
export const signInToCopilot = (
  credentials: Pick<AssistantServiceOptions["credentials"], "set">,
  hoursLeft = 8,
): Promise<unknown> =>
  credentials.set(
    COPILOT_KEY,
    keptAs({
      accessToken: COPILOT_TOKEN,
      accessEnds: Date.now() + hoursLeft * 3_600_000,
      accessLasts: 28_800_000,
      refreshToken: `${MARKER}-refresh-0`,
    }),
  );

/**
 * Has the assistant of the app's data `dir`, turned on, use Copilot, as 6.37d's settings will:
 * until then its file is written here.
 */
export function chooseCopilot(dir: string, consent = true): void {
  const path = join(dir, "assistant.json");
  writeFileSync(
    path,
    JSON.stringify({
      ...JSON.parse(readFileSync(path, "utf8")),
      provider: { kind: "copilot" },
      ...(consent ? { consentReach: { reach: "server", host: "github.com" } } : {}),
    }),
  );
}

/** The service with Copilot chosen, signed in and allowed, over a stand-in runtime and GitHub. */
export async function copilotService(
  /** The app's store: a test gives it, as only it may open one. */
  store: (dir: string) => AssistantServiceOptions["credentials"],
  {
    plan = {},
    consent = true,
    signedIn = true,
    offered = true,
    hoursLeft = 8,
    replies = {},
  }: {
    readonly plan?: RuntimePlan;
    readonly consent?: boolean;
    readonly signedIn?: boolean;
    readonly offered?: boolean;
    readonly hoursLeft?: number;
    /** What its replies are built with: without it, none may be asked for. */
    readonly replies?: Parameters<typeof gitHubService>[4];
  } = {},
) {
  const root = tempDir();
  const dir = join(root, "user-data");
  mkdirSync(dir);
  const credentials = store(dir);
  const gitHub = fakeGitHub();
  const runtime = fakeRuntime(join(root, "program"), plan);
  const given = { offered, copilotPath: runtime.path };
  const { service, copilot, events } = gitHubService(dir, credentials, gitHub, given, replies);
  open.push(copilot);
  await service.setEnabled(true, ASSISTANT_CONSENT_VERSION);
  chooseCopilot(dir, consent);
  if (signedIn) await signInToCopilot(credentials, hoursLeft);
  return { service, copilot, events, credentials, gitHub, runtime, dir };
}
