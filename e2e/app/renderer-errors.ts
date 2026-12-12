import { expect, type Page } from "@playwright/test";

/**
 * Keeps in `errors` what `page`'s renderer reports as errors from now on, as they come: its uncaught
 * exceptions' messages and its console's errors, a Content Security Policy's refusals among them.
 * `smoke`'s, `security`'s and `canvas-history`'s tests fail if their renderer reported any, with
 * {@link expectNoRendererErrors} (#2375).
 */
export function watchRendererErrors(page: Page, errors: string[]): void {
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
}

/** Fails, naming each, if the renderer reported errors: what `watchRendererErrors` kept. */
export function expectNoRendererErrors(errors: readonly string[]): void {
  expect(errors, "what the renderer reported as errors").toEqual([]);
}

/**
 * Lets through the one error a test causes on purpose (a refusal it checks for), once it has come:
 * the error in `errors` that starts with `expected`, which names what it is (the refusal's
 * directive and its source), never a loose pattern. It waits for exactly one and takes it out; any
 * other error, a second like it included, stays for the test's own check to fail on.
 */
export async function letThroughOnce(errors: string[], expected: string): Promise<void> {
  const matching = () => errors.filter((text) => text.startsWith(expected));
  await expect.poll(matching, `the error starting "${expected}"`).toHaveLength(1);
  errors.splice(
    errors.findIndex((text) => text.startsWith(expected)),
    1,
  );
}
