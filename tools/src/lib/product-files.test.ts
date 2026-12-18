import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { isProductFile, listProductFiles } from "./product-files.js";

describe("the product-file rule (#2276)", () => {
  it("counts TS and TSX under packages, apps and tools", () => {
    expect(isProductFile("packages/model/src/site.ts")).toBe(true);
    expect(isProductFile("apps/desktop/src/renderer/App.tsx")).toBe(true);
    expect(isProductFile("tools/src/code-health.ts")).toBe(true);
    // A config outside src counts too, as the 10 Dec baseline counted it.
    expect(isProductFile("apps/desktop/electron.vite.config.ts")).toBe(true);
  });

  it("leaves out tests, stories, fixtures, golden and generated files, and what isn't TS", () => {
    for (const path of [
      "packages/model/src/site.test.ts",
      "e2e/app/modes.spec.ts",
      "apps/desktop/src/renderer/App.stories.tsx",
      "packages/model/dist/types/src/site.d.ts",
      "packages/model/src/test/site.ts",
      "packages/pipeline/tests/build.ts",
      "packages/pipeline/golden/index.ts",
      "packages/model/src/fixtures/site.ts",
      "apps/desktop/src/main/fake-ipc.test-helper.ts",
      "apps/desktop/src/renderer/testing/session.ts",
      "packages/x/src/__snapshots__/a.ts",
      "packages/x/src/strings.gen.ts",
      "packages/x/src/generated/strings.ts",
      "packages/x/node_modules/y/index.ts",
      "packages/model/src/site.js",
      "e2e/app/helpers.ts",
      "docs/site.ts",
    ]) {
      expect(isProductFile(path), path).toBe(false);
    }
  });

  it("lists a checkout's product files without walking into the folders it skips", () => {
    const root = tempDirForFile("product-files-");
    const write = (path: string) => {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), "export {};\n");
    };
    write("packages/model/src/site.ts");
    write("packages/model/src/site.test.ts");
    write("packages/model/node_modules/dep/index.ts");
    write("packages/model/dist/site.ts");
    write("tools/src/run.ts");
    write("apps/desktop/src/main/app.ts");
    write("packages/site-components/.storybook/preview.tsx");
    // Paths the rule itself would keep: only the walk's skipped folders leave these out.
    expect(isProductFile("packages/model/coverage/report.ts")).toBe(true);
    write("packages/model/coverage/report.ts");
    write("apps/desktop/storybook-static/index.ts");

    expect(listProductFiles(root)).toEqual([
      "apps/desktop/src/main/app.ts",
      "packages/model/src/site.ts",
      "packages/site-components/.storybook/preview.tsx",
      "tools/src/run.ts",
    ]);
  });
});
