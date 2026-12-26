import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { componentKinds } from "./component-kinds.js";

describe("componentKinds", () => {
  const tempDir = tempDirFactory("webforge-component-kinds-");

  it("lists each component and its presets", () => {
    const root = tempDir();
    const button = {
      label: "Button",
      icon: "b",
      presets: [{ label: "Booking button", icon: "c" }],
    };
    mkdirSync(join(root, "packages/site-components/src"), { recursive: true });
    writeFileSync(
      join(root, "packages/site-components/src/catalogue-data.json"),
      JSON.stringify({ components: { Button: button } }),
    );

    expect(componentKinds(root).map(({ label, icon }) => [label, icon])).toEqual([
      ["Button", "b"],
      ["Booking button", "c"],
    ]);
  });
});
