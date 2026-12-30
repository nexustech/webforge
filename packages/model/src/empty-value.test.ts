import { expect, it } from "vitest";
import { isEmptyValue } from "./empty-value.js";

it("takes empty text, an empty list and no value as nothing, and an Off or a zero as something", () => {
  expect(["", [], null, undefined].every(isEmptyValue)).toBe(true);
  expect([" ", [""], {}, false, 0].some(isEmptyValue)).toBe(false);
});
