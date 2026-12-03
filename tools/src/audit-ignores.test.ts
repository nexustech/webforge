import { describe, expect, it } from "vitest";
import {
  type Advisory,
  type Copy,
  checkIgnores,
  copiesIn,
  inRange,
  parseIgnoredGhsas,
  type Run,
  readAdvisory,
} from "./audit-ignores.js";

// The check that an advisory the audit ignores for the build tools isn't in what the app ships
// (#1861): against made-up advisories, `pnpm list` output and notices.

const WORKSPACE = [
  "overrides:",
  '  "tar@>=7.5.22 <8.0.0": 7.5.21',
  "",
  "# picomatch: only the test tools (#1154).",
  "auditConfig:",
  "  ignoreGhsas:",
  "    - GHSA-fc5q-39xc-vjpf",
  "    # tar: only electron-builder and node-gyp (#1856).",
  "    - GHSA-3wwj-8j6r-q339",
  "  someOtherSetting: true",
  "    - GHSA-not-in-the-list",
  "catalog:",
  "  - GHSA-nor-this",
  "",
].join("\r\n");

const TAR: Advisory = { id: "GHSA-3wwj-8j6r-q339", affected: [{ name: "tar", range: "< 8.0.0" }] };
const PICOMATCH: Advisory = {
  id: "GHSA-fc5q-39xc-vjpf",
  affected: [{ name: "picomatch", range: ">= 4.0.0, <= 4.0.7" }],
};

const copy = (name: string, version: string, path = `@webforge/desktop > ${name}`): Copy => ({
  name,
  version,
  path,
});

describe("audit-ignores (#1861)", () => {
  it("reads the IDs auditConfig.ignoreGhsas lists, its comments and other sections left out", () => {
    expect(parseIgnoredGhsas(WORKSPACE)).toEqual(["GHSA-fc5q-39xc-vjpf", "GHSA-3wwj-8j6r-q339"]);
  });

  it("reads an advisory's npm packages and ranges, and fails naming one it can't read", () => {
    const run: Run = (command, args) => {
      expect([command, ...args]).toEqual(["gh", "api", "advisories/GHSA-3wwj-8j6r-q339"]);
      return JSON.stringify({
        ghsa_id: "GHSA-3wwj-8j6r-q339",
        vulnerabilities: [
          { package: { ecosystem: "npm", name: "tar" }, vulnerable_version_range: "< 8.0.0" },
          { package: { ecosystem: "pip", name: "tar" }, vulnerable_version_range: "< 1" },
        ],
      });
    };
    expect(readAdvisory("GHSA-3wwj-8j6r-q339", run)).toEqual(TAR);

    const failing: Run = () => {
      throw new Error("HTTP 502: Bad Gateway\nmore");
    };
    expect(() => readAdvisory("GHSA-3wwj-8j6r-q339", failing)).toThrow(
      "GHSA-3wwj-8j6r-q339: GitHub's advisory API can't be read (HTTP 502: Bad Gateway), so it isn't checked",
    );
    const none: Run = () => JSON.stringify({ ghsa_id: "GHSA-x", vulnerabilities: [] });
    expect(() => readAdvisory("GHSA-x", none)).toThrow(
      "GHSA-x: GitHub lists no npm package for it",
    );
  });

  it("reads GitHub's ranges", () => {
    expect(inRange("7.5.21", "< 8.0.0")).toBe(true);
    expect(inRange("8.0.0", "< 8.0.0")).toBe(false);
    expect(inRange("8.0.0-beta.1", "< 8.0.0")).toBe(true);
    expect(inRange("4.0.7", ">= 4.0.0, <= 4.0.7")).toBe(true);
    expect(inRange("4.0.8", ">= 4.0.0, <= 4.0.7")).toBe(false);
    expect(inRange("3.9.0", ">= 4.0.0, <= 4.0.7")).toBe(false);
    expect(inRange("1.2.3", "= 1.2.3")).toBe(true);
    expect(inRange("1.2.3", "")).toBe(true);
    expect(() => inRange("1.0.0", "~1.0")).toThrow("isn't understood");
  });

  it("finds every copy pnpm list names, with the path that brings it in", () => {
    const listed = JSON.stringify([
      {
        name: "@webforge/desktop",
        dependencies: {
          "electron-updater": {
            version: "6.6.2",
            dependencies: { tar: { version: "7.5.21" } },
          },
        },
      },
    ]);
    // A project's own devDependencies come under their own key.
    const withDev = JSON.stringify([
      {
        name: "@webforge/desktop",
        devDependencies: {
          "electron-builder": { version: "26.18.0", dependencies: { tar: { version: "7.5.21" } } },
        },
      },
    ]);
    expect(copiesIn(withDev).at(-1)).toEqual({
      name: "tar",
      version: "7.5.21",
      path: "@webforge/desktop > electron-builder > tar",
    });
    expect(copiesIn(listed)).toEqual([
      { name: "electron-updater", version: "6.6.2", path: "@webforge/desktop > electron-updater" },
      { name: "tar", version: "7.5.21", path: "@webforge/desktop > electron-updater > tar" },
    ]);
  });

  it("passes when no vulnerable copy ships, and says what it checked", () => {
    const installed = [copy("tar", "7.5.21", "@webforge/desktop > electron-builder > tar")];
    const found = checkIgnores(
      [TAR, PICOMATCH],
      [copy("ssh2", "1.17.0")],
      [],
      [...installed, copy("picomatch", "4.0.7")],
    );
    expect(found.failures).toEqual([]);
    expect(found.warnings).toEqual([]);
    expect(found.checked).toBe(
      "2 ignored advisories, about picomatch, tar: no vulnerable copy in the app's production dependencies or the 0 packages the build says it ships.",
    );
    expect(checkIgnores([TAR], [], undefined, installed).checked).toContain(
      "no --notices: its bundles weren't checked",
    );
  });

  it("fails a vulnerable copy in the app's production dependencies, naming its path", () => {
    const shipped = [copy("tar", "7.5.21", "@webforge/desktop > electron-updater > tar")];
    expect(checkIgnores([TAR], shipped, [], shipped).failures).toEqual([
      "GHSA-3wwj-8j6r-q339: tar@7.5.21 (< 8.0.0) is a production dependency of the app: @webforge/desktop > electron-updater > tar",
    ]);
  });

  it("fails a vulnerable copy the build says the app ships, from its bundles", () => {
    const bundled = [copy("picomatch", "4.0.7", "(the build's notices)")];
    expect(checkIgnores([PICOMATCH], [], bundled, bundled).failures).toEqual([
      "GHSA-fc5q-39xc-vjpf: picomatch@4.0.7 (>= 4.0.0, <= 4.0.7) is in what the build says the app ships",
    ]);
  });

  it("passes a patched copy that ships, and warns when no installed copy is vulnerable", () => {
    const patched = [copy("tar", "8.0.1")];
    const found = checkIgnores([TAR], patched, patched, patched);
    expect(found.failures).toEqual([]);
    expect(found.warnings).toEqual([
      "GHSA-3wwj-8j6r-q339: no installed copy is in its vulnerable range any more: its ignore entry can come out",
    ]);
  });
});
