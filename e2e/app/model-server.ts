import type { Page } from "@playwright/test";
import {
  type ModelAnswer,
  type ModelServer,
  STAND_IN_MODEL,
} from "@webforge/test-utils/model-server";

// Has the app's assistant ask the stand-in model of @webforge/test-utils/model-server (#2657), for
// it to be turned on with no key and nothing sent off the computer.

/** The assistant's settings, as its settings dialog changes them through the preload API. */
type AssistantWindow = {
  webforge: {
    assistant: {
      update(settings: {
        provider?: { kind: "openrouter" } | { kind: StandInKind; baseUrl: string };
        modelId?: string;
        reviewBeforeApplying?: boolean;
      }): Promise<unknown>;
      status(): Promise<unknown>;
      setEnabled(enabled: boolean, version: number): Promise<{ readonly enabled: boolean }>;
    };
  };
};

/**
 * The version of the consent the person agrees to: `ASSISTANT_CONSENT_VERSION` in
 * apps/desktop/src/shared/ipc/assistant.ts, copied here as the tests can't import the app.
 */
const CONSENT_VERSION = 2;

/** What the stand-in is to the app: LM Studio on this computer, or a server each site is asked about. */
type StandInKind = "lmstudio" | "server";

/** Has the assistant ask `server`, as choosing LM Studio (or `kind`) and its model in settings does. */
export async function askModelServer(
  page: Page,
  { baseUrl }: Pick<ModelServer, "baseUrl">,
  kind: StandInKind = "lmstudio",
): Promise<void> {
  await page.evaluate(
    ([url, modelId, provider]) =>
      (window as unknown as AssistantWindow).webforge.assistant
        .update({ provider: { kind: provider, baseUrl: url }, modelId })
        .then(() => undefined),
    [baseUrl, STAND_IN_MODEL, kind] as const,
  );
}

/**
 * The model's answer to Words for Your Pages: as many texts as `body` asks for, as main takes no
 * other number, each the words `wordsFor` gives for its place among them, from 1, and its role
 * ("Home · Hero · Title").
 */
export function draftedTexts(
  body: unknown,
  wordsFor: (nth: number, role: string) => string,
): ModelAnswer {
  const asked = JSON.stringify(body);
  const wanted = Number(/array of (\d+) items/.exec(asked)?.[1]);
  // A text to write has a sample after its role; one already written has its words.
  const roles = [...asked.matchAll(/\\"role\\": \\"([^"\\]*)\\",\\n *\\"sample\\"/g)].map(
    ([, role = ""]) => role,
  );
  if (roles.length !== wanted) throw new Error(`${wanted} texts asked for, ${roles.length} roles`);
  return { text: JSON.stringify(roles.map((role, at) => wordsFor(at + 1, role))) };
}

/** The assistant's settings and this month's spend, as main has them. */
export const assistantStatus = (page: Page): Promise<unknown> =>
  page.evaluate(() => (window as unknown as AssistantWindow).webforge.assistant.status());

/** Turns the assistant on, asking `server`, as the person's *Turn On* does once they've agreed. */
export async function turnOnAssistant(
  page: Page,
  server: Pick<ModelServer, "baseUrl">,
  kind?: StandInKind,
): Promise<void> {
  await askModelServer(page, server, kind);
  const enabled = await page.evaluate(
    (version) =>
      (window as unknown as AssistantWindow).webforge.assistant
        .setEnabled(true, version)
        .then((status) => status.enabled),
    CONSENT_VERSION,
  );
  if (!enabled) throw new Error("The assistant didn't turn on: is CONSENT_VERSION the app's?");
}

/** Has the assistant hold its changes for review, as its settings' box does. */
export async function reviewChangesFirst(page: Page): Promise<void> {
  await page.evaluate(() =>
    (window as unknown as AssistantWindow).webforge.assistant
      .update({ reviewBeforeApplying: true })
      .then(() => undefined),
  );
}

/** Turns the assistant off, which takes its consent back, and has it ask OpenRouter again. */
export async function assistantAsNew(page: Page): Promise<void> {
  await page.evaluate(async (version) => {
    const { assistant } = (window as unknown as AssistantWindow).webforge;
    await assistant.setEnabled(false, version);
    await assistant.update({ provider: { kind: "openrouter" } });
  }, CONSENT_VERSION);
}

/**
 * A model's answer that waits until it's let go, for _Writing…_ to stay. Held anew each time it's
 * asked for: a case is made once for every round its worker runs, and an answer let go for good in
 * one came at once in the next, _Writing…_ gone before it was seen.
 */
export function heldAnswer(answer: ModelAnswer) {
  let letGo = () => {};
  return {
    answer: () =>
      new Promise<ModelAnswer>((resolve) => {
        letGo = () => resolve(answer);
      }),
    letGo: () => letGo(),
  };
}
