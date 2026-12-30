import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sampleSite } from "@webforge/test-utils";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCodeTrust, withTrustedCode } from "./code-trust.js";

const tempDir = tempDirFactory("webforge-code-trust-");
let dir: string;
beforeEach(() => {
  dir = tempDir();
});

const SITE = "8f7c2a9e-1b3d-4e5f-9a7b-2c4d6e8f0a1b";
const OTHER = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";

/** `text` as code that goes into the website. */
const site = (text: string) => ({ text, kind: "site" as const });

describe("code trust (#649)", () => {
  it("trusts what was trusted for that site only, from now on and in the next run", async () => {
    const trust = createCodeTrust({ dir });
    expect((await trust.trusted(SITE))("<script>mine()</script>", "site")).toBe(false);

    await trust.trust(SITE, [site("<script>mine()</script>"), site("go()")]);

    const now = await trust.trusted(SITE);
    expect(now("<script>mine()</script>", "site")).toBe(true);
    expect(now("go()", "site")).toBe(true);
    expect(now("go() ", "site")).toBe(false);
    expect((await trust.trusted(OTHER))("go()", "site")).toBe(false);
    expect((await createCodeTrust({ dir }).trusted(SITE))("go()", "site")).toBe(true);
  });

  it("keeps hashes, never the code, and the newest when a site has its most", async () => {
    const trust = createCodeTrust({ dir, max: 2 });
    await trust.trust(SITE, [site("first")]);
    await trust.trust(SITE, [site("second"), site("third")]);
    await trust.trust(SITE, [site("second")]);
    await trust.idle();

    const file = readFileSync(join(dir, "code-trust.json"), "utf8");
    expect(file).not.toContain("second");
    const trusted = await createCodeTrust({ dir, max: 2 }).trusted(SITE);
    expect(["first", "second", "third"].map((text) => trusted(text, "site"))).toEqual([
      false,
      true,
      true,
    ]);
  });

  it("trusts code as the kind it was kept as alone, now and in the next run (#2165)", async () => {
    const trust = createCodeTrust({ dir });
    await trust.trust(SITE, [{ text: "<b>card</b>", kind: "component" }, site("<b>mine</b>")]);
    for (const record of [trust, createCodeTrust({ dir })]) {
      const trusted = await record.trusted(SITE);
      expect(trusted("<b>card</b>", "component")).toBe(true);
      expect(trusted("<b>card</b>", "site")).toBe(false);
      expect(trusted("<b>mine</b>", "site")).toBe(true);
      expect(trusted("<b>mine</b>", "component")).toBe(false);
    }
  });

  it("reads a record from before the kinds as a site's code, never a component's (#2165)", async () => {
    const hash = createHash("sha256").update("go()").digest("hex");
    writeFileSync(
      join(dir, "code-trust.json"),
      JSON.stringify({ version: 1, sites: { [SITE]: [hash] } }),
    );
    const trusted = await createCodeTrust({ dir }).trusted(SITE);
    expect(trusted("go()", "site")).toBe(true);
    expect(trusted("go()", "component")).toBe(false);
  });

  it("trusts nothing in a damaged file, and keeps working", async () => {
    writeFileSync(join(dir, "code-trust.json"), "{ not json");
    const trust = createCodeTrust({ dir });

    expect((await trust.trusted(SITE))("go()", "site")).toBe(false);
    await trust.trust(SITE, [site("go()")]);
    expect((await createCodeTrust({ dir }).trusted(SITE))("go()", "site")).toBe(true);
  });
});

describe("withTrustedCode (#649)", () => {
  const snapshot = () => ({
    ...sampleSite(),
    code: { css: ".x {}", js: "skim()", head: "<b>mine</b>", bodyEnd: "" },
  });

  it("leaves out of a build the code the site's owner hasn't trusted", async () => {
    const trust = createCodeTrust({ dir });
    await trust.trust(SITE, [site("<b>mine</b>")]);

    const built = await withTrustedCode(snapshot(), SITE, trust);

    expect(built.code).toEqual({ css: ".x {}", js: "", head: "<b>mine</b>", bodyEnd: "" });
  });

  it("leaves all of it out with no site open, or when the record can't be read", async () => {
    const broken = { trusted: async () => Promise.reject(new Error("locked")) };
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(
      (await withTrustedCode(snapshot(), undefined, createCodeTrust({ dir }))).code?.head,
    ).toBe("");
    expect((await withTrustedCode(snapshot(), SITE, broken)).code?.js).toBe("");
    quiet.mockRestore();
  });
});
