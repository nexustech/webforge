import { describe, expect, expectTypeOf, it } from "vitest";
import {
  formatNumber,
  isMessageKey,
  isPluralKey,
  type MessageKey,
  messageFor,
  messageParts,
  type ParamsOf,
  type PluralKey,
  plural,
  t,
  template,
} from "./translate.js";

describe("t", () => {
  it("returns the English message for a key", () => {
    expect(t("app.name")).toBe("Webforge");
  });

  it("fills in the app's name for {appName}, which no caller passes (#450)", () => {
    expect(t("command.about")).toBe("About Webforge");
    expect(t("storage.recovery.detail", { when: "today" })).toMatch(/^Webforge keeps backups/);
    expect(template("site.fileType")).toBe("Webforge site");
    expectTypeOf<ParamsOf<"command.about">>().toEqualTypeOf<never>();
  });

  it("substitutes placeholders when params are given", () => {
    expect(t("app.version", { version: "1.2.0" })).toBe("Version 1.2.0");
  });

  it("leaves a placeholder visible when its param is missing at run time", () => {
    // @ts-expect-error: a missing param is a type error (B10); at run time it stays visible.
    expect(t("app.version", {})).toBe("Version {version}");
  });

  it("checks params against the message's placeholders as the code compiles (B10)", () => {
    expectTypeOf<ParamsOf<"app.version">>().toEqualTypeOf<"version">();
    expectTypeOf<ParamsOf<"app.name">>().toEqualTypeOf<never>();
    // These lines only type-check; they would fail the build if the checks broke.
    const checks = () => {
      // @ts-expect-error: the message needs {version}.
      t("app.version");
      // @ts-expect-error: a param of another name doesn't do.
      t("app.version", { release: "1" });
      // @ts-expect-error: a message without placeholders takes no params.
      t("app.name", { version: "1" });
      // A key chosen at run time from the whole catalogue can't be checked, so it takes any.
      const any = "app.version" as MessageKey;
      t(any);
      t(any, { version: "1" });
    };
    expect(checks).toBeTypeOf("function");
  });
});

describe("messageFor", () => {
  it("gives a key built from data its message, and none for one the catalogue hasn't", () => {
    expect(messageFor("theme.preset.bistro")).toBe("Bistro");
    expect(messageFor("theme.preset.nonexistent")).toBeUndefined();
  });
});

describe("isMessageKey", () => {
  it("tells a key the catalogue has from one built from data that it doesn't", () => {
    expect(isMessageKey("app.version")).toBe(true);
    expect(isMessageKey("theme.preset.nonexistent")).toBe(false);
    // Only the catalogue's own keys, never the prototype's.
    expect(isMessageKey("toString")).toBe(false);
  });
});

describe("template", () => {
  it("gives the message with its placeholders left in, for code that fills them itself", () => {
    expect(template("app.version")).toBe("Version {version}");
  });
});

describe("plural (B10)", () => {
  it("picks the message for the count, filling in {count}", () => {
    expect(plural("ui.picker.match", 1)).toBe("1 match");
    expect(plural("ui.picker.match", 0)).toBe("0 matches");
    expect(plural("ui.picker.match", 3)).toBe("3 matches");
  });

  it("writes the count as the catalogue's language does, whatever the computer's (#1754)", () => {
    // Before, a caller that wanted "10,000" formatted it itself and passed it again by another
    // name, in the computer's language rather than the catalogue's.
    expect(plural("ui.picker.match", 12500)).toBe("12,500 matches");
    expect(plural("assistant.rewrite.tooLong", 10000)).toBe(
      "Select less text: the assistant rewrites up to 10,000 characters at a time.",
    );
  });

  it("writes another number in the message as it writes the count (AS-1, 5.54)", () => {
    expect(formatNumber(1847)).toBe("1,847");
    expect(plural("form.count", 2000, { length: formatNumber(1847) })).toBe(
      "1,847 of 2,000 characters",
    );
  });

  it("takes only keys with a message for one and for other", () => {
    expectTypeOf<"ui.picker.match">().toExtend<PluralKey>();
    const checks = () => {
      // @ts-expect-error: no "app.name.one" and "app.name.other".
      plural("app.name", 2);
    };
    expect(checks).toBeTypeOf("function");
  });
});

describe("isPluralKey (#1754)", () => {
  it("tells a plural's base built from data from a key that isn't one", () => {
    expect(isPluralKey("siteCheck.rule.deviceNames.fail")).toBe(true);
    // A key of its own, with no forms.
    expect(isPluralKey("siteCheck.rule.deviceNames")).toBe(false);
    expect(isPluralKey("siteCheck.rule.nonexistent.fail")).toBe(false);
  });

  it("lets a base it has told apart be counted with any params", () => {
    const base: string = "siteCheck.rule.deviceNames.fail";
    if (!isPluralKey(base)) throw new Error("not a plural");
    expect(plural(base, 2)).toBe("2 pages have a name Windows can't use as a file name");
  });
});

describe("messageParts (#1754)", () => {
  it("splits a message at its placeholders, in the message's own order", () => {
    expect(messageParts("theme.studio.sample")).toEqual([
      { text: "See " },
      { placeholder: "link" },
      { text: " before you visit." },
    ]);
  });

  it("leaves out empty text, where a placeholder starts or ends the message or meets another", () => {
    expect(messageParts("ui.withAside")).toEqual([
      { placeholder: "label" },
      { text: " (" },
      { placeholder: "aside" },
      { text: ")" },
    ]);
    expect(messageParts("ui.close")).toEqual([{ text: "Close" }]);
  });
});
