import { describe, expect, it } from "vitest";
import { english } from "./components.js";
import { ERROR_EXCEPTIONS, isErrorKey, NAMES_NOT_MESSAGES, saysNextStep } from "./errors.js";

const keys = Object.keys(english) as (keyof typeof english)[];
const isName = (key: string) => NAMES_NOT_MESSAGES.some((prefix) => key.startsWith(prefix));

describe("what an error says (UI rules §8.1, #1737)", () => {
  it("says what went wrong and what to do next", () => {
    const quiet = keys.filter(
      (key) =>
        isErrorKey(key) &&
        !isName(key) &&
        ERROR_EXCEPTIONS[key] === undefined &&
        !saysNextStep(english[key]),
    );
    expect(quiet.map((key) => `${key}: ${english[key]}`)).toEqual([]);
  });

  it("knows an error's key in each way the catalogue names one", () => {
    for (const key of [
      "site.openFailed.unknown",
      "diagnostics.status.folder-failed",
      "help.report.status.capture-failed",
      "publish.live.versionNotSaved",
      "fonts.browse.offline",
      "publish.keyFile.tooLarge",
      "assistant.signIn.keychain-unavailable",
      "help.missing",
      "publish.test.cancelled",
      "ui.form.fixErrors",
      "fonts.download.damaged",
      "aiApps.shown.expired",
    ]) {
      expect(isErrorKey(key), key).toBe(true);
    }
    expect(isErrorKey("publish.destinations.title")).toBe(false);
  });

  it("wants the next step after what went wrong", () => {
    expect(saysNextStep("The connection didn't work.")).toBe(false);
    // A first word that's a verb isn't a next step after a failure.
    expect(saysNextStep("Export failed.")).toBe(false);
    expect(saysNextStep("Copy failed.")).toBe(false);
    expect(saysNextStep("The connection didn't work. Check the host, then try again.")).toBe(true);
    expect(saysNextStep("Your site couldn't be saved there, so choose another folder.")).toBe(
      false,
    );
    expect(saysNextStep("Not saved. {appName} will try again.")).toBe(true);
    expect(saysNextStep("It wasn't there. It can take a while, so check again then.")).toBe(true);
    // Only what to do, under the field that's wrong.
    expect(saysNextStep("Use a whole number.")).toBe(true);
  });

  it("holds for what the check of a site's own component finds (#2166)", () => {
    // When it happens, and the other lines it's on, go after what it says, so they're no
    // messages by themselves.
    const found = keys.filter(
      (key) =>
        key.startsWith("componentCheck.") &&
        !/^componentCheck\.(when|alsoOn|mayAlsoBeOn)/.test(key),
    );
    expect(found.length).toBeGreaterThan(30);
    expect(found.filter((key) => !saysNextStep(english[key])).map((key) => english[key])).toEqual(
      [],
    );
  });

  it("excepts only keys that are there, each with its reason", () => {
    const gone = Object.keys(ERROR_EXCEPTIONS).filter((key) => !(key in english));
    expect(gone).toEqual([]);
    const unexplained = Object.entries(ERROR_EXCEPTIONS).filter(
      ([, reason]) => reason === undefined || reason.trim() === "",
    );
    expect(unexplained).toEqual([]);
    // An exception is for a key the guard would otherwise check.
    const notErrors = Object.keys(ERROR_EXCEPTIONS).filter((key) => !isErrorKey(key));
    expect(notErrors).toEqual([]);
    // Each prefix of names still names some.
    const emptyPrefixes = NAMES_NOT_MESSAGES.filter(
      (prefix) => !keys.some((key) => key.startsWith(prefix)),
    );
    expect(emptyPrefixes).toEqual([]);
  });
});
