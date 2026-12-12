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
 * Lets through the one error a test causes on purpose (a refusal it checks for): the error in
 * `errors` that starts with `expected`, which names what it is (the refusal's directive and its
 * source), never a loose pattern. It waits for that error and takes it out. It fails if none comes,
 * showing what came instead, or if two like it have come by then; one that comes after stays in
 * `errors`, as does any other error, for the test's own check to fail on.
 */
export async function letThroughOnce(errors: string[], expected: string): Promise<void> {
  const matches = (text: string) => text.startsWith(expected);
  // The errors so far, each like it shortened to `expected`: a miss shows them all.
  const seen = () => errors.map((text) => (matches(text) ? expected : text));
  await expect.poll(seen, `the errors, one starting "${expected}"`).toContain(expected);
  expect(errors.filter(matches), `the errors starting "${expected}"`).toHaveLength(1);
  errors.splice(errors.findIndex(matches), 1);
}
