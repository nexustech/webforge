// Electron's binary, ready before any test worker starts (#2390), at
// @webforge/test-utils/electron. Electron 45 has no install script: its `index.js` downloads and
// unpacks the binary the first time `require("electron")` runs, and nothing stops two processes
// doing it at once. Test workers that load a module importing Electron in the same few seconds
// both unpacked it, and one failed. A Vitest global setup calls this in Vitest's own process,
// once, before the workers start (apps/desktop/vitest.electron.ts).

/** What loads a module by name: the desktop app's own `require`, so its Electron is the one. */
export type Load = (name: string) => unknown;

/**
 * Loads Electron through `load`, which unpacks its binary when it's missing and does nothing
 * otherwise. Throws one error that says what it was doing and how to fix it, rather than every
 * test that loads Electron failing on its own.
 */
export function readyElectron(load: Load): void {
  try {
    load("electron");
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Couldn't get Electron's binary ready for the desktop app's tests (#2390): ${why}\n` +
        "Electron downloads it the first time it's used, so this needs the network once: run " +
        "the tests again once online, or set ELECTRON_OVERRIDE_DIST_PATH to an unpacked " +
        "Electron. If an earlier run failed part-way, delete " +
        "apps/desktop/node_modules/electron/dist once first: Electron checks only that its " +
        "executable is there. pnpm keeps Electron in the desktop app's node_modules only.",
      { cause: error },
    );
  }
}
