import type { Page } from "@playwright/test";
import { type ModelServer, STAND_IN_MODEL } from "@webforge/test-utils/model-server";

// Has the app's assistant ask the stand-in model of @webforge/test-utils/model-server (#2657), for
// it to be turned on with no key and nothing sent off the computer.

/** The assistant's settings, as its settings dialog changes them through the preload API. */
type AssistantWindow = {
  webforge: {
    assistant: {
      update(settings: {
        provider?: { kind: "openrouter" } | { kind: "lmstudio"; baseUrl: string };
        modelId?: string;
        reviewBeforeApplying?: boolean;
      }): Promise<unknown>;
      setEnabled(enabled: boolean, version: number): Promise<unknown>;
    };
  };
};

/** Has the assistant ask `server`, as choosing LM Studio and its model in its settings does. */
export async function askModelServer(
  page: Page,
  { baseUrl }: Pick<ModelServer, "baseUrl">,
): Promise<void> {
  await page.evaluate(
    ([url, modelId]) =>
      (window as unknown as AssistantWindow).webforge.assistant
        .update({ provider: { kind: "lmstudio", baseUrl: url }, modelId })
        .then(() => undefined),
    [baseUrl, STAND_IN_MODEL] as const,
  );
}

/** Turns the assistant on, asking `server`, as the person's *Turn On* does once they've agreed. */
export async function turnOnAssistant(
  page: Page,
  server: Pick<ModelServer, "baseUrl">,
): Promise<void> {
  await askModelServer(page, server);
  await page.evaluate(() =>
    (window as unknown as AssistantWindow).webforge.assistant
      .setEnabled(true, 1)
      .then(() => undefined),
  );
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
  await page.evaluate(async () => {
    const { assistant } = (window as unknown as AssistantWindow).webforge;
    await assistant.setEnabled(false, 1);
    await assistant.update({ provider: { kind: "openrouter" } });
  });
}
