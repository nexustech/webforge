import type { TestCase } from "@playwright/test/reporter";

/** A test as the list reporter names it: its project and its titles. */
export function nameOf(test: TestCase): string {
  return test
    .titlePath()
    .filter((part) => part !== "")
    .join(" › ");
}
