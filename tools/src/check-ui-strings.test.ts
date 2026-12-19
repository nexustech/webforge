import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { scaledTestTimeout, tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { folderMaker } from "./ui-strings/folders.test-helper.js";

// Each check's tests are beside its module, in ui-strings/; these run the command itself.
describe("pnpm ui-strings", () => {
  const folderOf = folderMaker(tempDirFactory("ui-strings-"));

  /** What `pnpm ui-strings` prints, run from the root with `args`. It must fail. */
  const uiStringsFailure = (args: readonly string[]) => {
    try {
      execFileSync(process.execPath, ["tools/src/check-ui-strings.ts", ...args], {
        cwd: join(import.meta.dirname, "../.."),
        stdio: "pipe",
      });
    } catch (error) {
      return String(error);
    }
    throw new Error(`pnpm ui-strings passed, given ${args.join(" ")}`);
  };

  // The whole repository is checked by `pnpm ui-strings`, once a run and with no worker's
  // timeout; here, that it refuses a folder it would find nothing in for every option, before any
  // pass runs (#2423, #2427). One run, so the test stays quick under load.
  it(
    "fails pnpm ui-strings for a folder with nothing to check, naming each option given it",
    () => {
      const bare = folderOf({ "a.test.ts": "" });
      const options = ["--catalogue", "--no-title", "--no-title-property", "--class-rules"];
      const message = uiStringsFailure([
        ...options.flatMap((option) => [option, bare]),
        "--empty-states",
        bare,
        bare,
      ]);
      expect(message).toContain("Nothing to check in 6 folder(s) given to pnpm ui-strings");
      for (const option of [...options, "--empty-states", "(folder)"]) {
        expect(message).toContain(`  ${option} ${bare}`);
      }
    },
    scaledTestTimeout(30_000),
  );

  it(
    "fails pnpm ui-strings for one let through that the list doesn't pin",
    () => {
      const folder = folderOf({
        "site/A.tsx": [
          "export const A = () => (",
          "  // empty state: a hint, not a panel",
          '  <p className="text-muted-foreground">{t("pages.none")}</p>',
          ");",
        ].join("\n"),
      });
      const message = uiStringsFailure(["--empty-states", folder, folder]);
      expect(message).toContain("The empty states let through have changed (#2427)");
      expect(message).toMatch(/added: .*site\/A\.tsx:3 {2}pages\.none: a hint, not a panel/);
    },
    scaledTestTimeout(30_000),
  );
});
