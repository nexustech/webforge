import { t } from "@webforge/i18n";
import { SITE_NAME_MAX } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { fit, newSiteName, savedName, versionName } from "./version-words.js";

describe("what Version History calls things (4.6)", () => {
  it("names a version by its name, or by why it was saved", () => {
    expect(versionName({ name: "Before the menu", reason: "manual" })).toBe("Before the menu");
    expect(versionName({ name: "", reason: "daily" })).toBe(t("versionHistory.reason.daily"));
    const published = { at: "2027-01-02T10:00:00.000Z" };
    expect(versionName({ name: "", reason: "on-publish", published })).toBe(
      t("versionHistory.reason.onPublish"),
    );
  });

  it("doesn't call one sent to Netlify published until it's known to be live (#3178)", () => {
    expect(versionName({ name: "", reason: "on-publish" })).toBe("Sent, may not be live");
    expect(versionName({ name: "Spring", reason: "on-publish" })).toBe("Spring");
  });

  it("names a renamed version by the person's name, its saved name still to hand (#1484)", () => {
    const before = { name: "Before deleting 3 pages", reason: "before-site-wide" as const };
    expect(versionName({ ...before, renamed: "The old menu" })).toBe("The old menu");
    expect(savedName(before)).toBe("Before deleting 3 pages");
    expect(versionName({ name: "", reason: "daily", renamed: "Spring opening" })).toBe(
      "Spring opening",
    );
    expect(savedName({ name: "", reason: "daily" })).toBe(t("versionHistory.reason.daily"));
  });

  it("offers a new site's name that fits a site's, cutting the version's part short", () => {
    expect(newSiteName("Rosa's Bakery", "Before the menu")).toBe("Rosa's Bakery (Before the menu)");

    const long = newSiteName("Rosa's Bakery", "x".repeat(100));
    expect(long.length).toBe(SITE_NAME_MAX);
    expect(long).toMatch(/^Rosa's Bakery \(x+…\)$/);

    expect(newSiteName("s".repeat(100), "Before the menu")).toBe("s".repeat(100));
  });

  it("cuts text by the length the schemas count, never inside a character", () => {
    expect(fit("abc", 2)).toBe("ab");
    expect(fit("a😀b", 2)).toBe("a");
    expect(fit("a😀b", 3)).toBe("a😀");
  });
});
