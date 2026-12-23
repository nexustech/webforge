import { describe, expect, it } from "vitest";
import { readyElectron } from "./electron.js";

describe("readyElectron (#2390)", () => {
  it("loads Electron once, which unpacks its binary when it's missing", () => {
    const loaded: string[] = [];
    readyElectron((name) => loaded.push(name));
    expect(loaded).toEqual(["electron"]);
  });

  it("fails once, saying what it was doing and how to fix it", () => {
    const offline = new Error("getaddrinfo ENOTFOUND github.com");
    const ready = () =>
      readyElectron(() => {
        throw offline;
      });

    expect(ready).toThrow(/Couldn't get Electron's binary ready.*ENOTFOUND github\.com/);
    expect(ready).toThrow(/needs the network once/);
    expect(ready).toThrow(/ELECTRON_OVERRIDE_DIST_PATH/);
    expect(ready).toThrow(/delete apps\/desktop\/node_modules\/electron\/dist once/);
    try {
      ready();
    } catch (error) {
      expect(error instanceof Error ? error.cause : undefined).toBe(offline);
    }
  });

  it("says what was thrown when it isn't an Error", () => {
    expect(() =>
      readyElectron(() => {
        throw "no binary for this platform";
      }),
    ).toThrow(/ready for the desktop app's tests \(#2390\): no binary for this platform/);
  });
});
