import { graphemes } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { LONG_NAMES } from "./fixtures.js";

describe("LONG_NAMES (#1767)", () => {
  it.each(Object.entries(LONG_NAMES))("has a %s 60 characters long", (_, name) => {
    expect(graphemes(name)).toHaveLength(60);
  });
});
