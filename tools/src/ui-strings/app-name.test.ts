import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkCatalogue, findAppNames, formatAppNameViolations } from "./app-name.js";

const FIXTURES = join(import.meta.dirname, "../../test/fixtures/ui-strings");

describe("the app's name in the string catalogue (#450)", () => {
  const CATALOGUE = join(import.meta.dirname, "../../../packages/i18n/src/en");

  it("reports a message that spells the name out, but not app.name or one that takes {appName}", () => {
    const source = [
      "export const shell = {",
      '  "app.name": "Webforge",',
      '  "command.about": "About {appName}",',
      '  "site.openFailed.unknown": "Webforge couldn\'t open the site.",',
      "} as const;",
    ].join("\n");

    expect(findAppNames(source, "en/shell.ts", "Webforge")).toEqual([
      {
        file: "en/shell.ts",
        line: 4,
        where: "site.openFailed.unknown",
        text: "Webforge couldn't open the site.",
      },
    ]);
  });

  it("finds none in the catalogue: each message takes {appName}, so a rename changes app.name alone", () => {
    expect(checkCatalogue(CATALOGUE, CATALOGUE)).toEqual([]);
  });

  it("says so for a catalogue without app.name, rather than check for nothing", () => {
    expect(() => checkCatalogue(join(FIXTURES, "pass"), FIXTURES)).toThrow(/No "app.name" message/);
  });

  it("formats one line per message", () => {
    const message = formatAppNameViolations([
      { file: "en/site.ts", line: 3, where: "site.fileType", text: "Webforge site" },
    ]);
    expect(message).toContain("Write {appName} instead");
    expect(message).toContain('en/site.ts:3  site.fileType: "Webforge site"');
  });
});
