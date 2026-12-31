import { app } from "electron";

/**
 * The switches the E2E tests launch Webforge with, each named once here (#1972): they weaken a
 * protection (a stand-in for the network, a global the tests reach), so the set is read in one
 * place. Each is on only in an unpackaged app launched with it set to `1`, as the tests launch it;
 * never in the installed app, nor in `pnpm dev`.
 *
 * Two more, read only in `--mode e2e` builds so normal builds don't contain them, stay with their
 * modules and aren't named here, as this module ships in every build: the native dialogs' answers
 * file (`e2e-dialogs.ts`, which only an e2e build loads; the smoke test checks its name isn't
 * shipped) and the packaged update test's feed (`updates.ts`, read behind `import.meta.env.MODE`).
 */
export const E2E_SWITCHES = {
  /** AI apps' bridge on main's globals, to ask Webforge as an AI app would (`ai-ipc.ts`). */
  ai: "WEBFORGE_E2E_AI",
  /** The tests' stand-ins for the network, for the bundles' downloads (3.9, `bundle-download.ts`). */
  bundle: "WEBFORGE_E2E_BUNDLE",
  /** A line on stderr once Webforge has closed (#534, `e2e-closed.ts`). */
  closed: "WEBFORGE_E2E_CLOSED",
  /** The phone preview on `127.0.0.1` only (#748, `network-address.ts`). */
  phone: "WEBFORGE_E2E_PHONE",
  /** The tests' stand-in for Fontsource (2.2, `site-fonts.ts`). */
  fonts: "WEBFORGE_E2E_FONTS",
  /** How long each step of opening a site takes (#1560, `step-timings.ts`). */
  stepTimings: "WEBFORGE_STEP_TIMINGS",
} as const;

/** The switches that carry a value, on the same terms as {@link E2E_SWITCHES}. */
export const E2E_VALUES = {
  /** The tests' stand-in for Netlify's API, an address (4.2, `e2e-netlify.ts`). */
  netlifyApi: "WEBFORGE_E2E_NETLIFY_API",
  /** How long each version's save waits first, in milliseconds (#1949, `versions-ipc.ts`). */
  slowVersionSave: "WEBFORGE_E2E_SLOW_VERSION_SAVE",
  /** The computer's country, `GB`, for a new site's language (#3092, `new-site.ts`). */
  country: "WEBFORGE_E2E_COUNTRY",
  /** How long an AI app's command waits for the window, in milliseconds (#1252, `ai-ipc.ts`). */
  aiCommandWait: "WEBFORGE_E2E_AI_COMMAND_WAIT",
} as const;

/**
 * Whether this is the installed app, asked when a switch is read, so a module that reads one as it
 * loads still sees it. Without Electron's `app` (a unit test), packaged: every switch off.
 */
function isPackaged(): boolean {
  return (app as typeof app | undefined)?.isPackaged ?? true;
}

/** Whether the switch `name` is on: an unpackaged app launched with it set to `1`. */
export function e2eSwitch(
  name: keyof typeof E2E_SWITCHES,
  packaged: boolean = isPackaged(),
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return !packaged && env[E2E_SWITCHES[name]] === "1";
}

/** The value of the switch `name`, in an unpackaged app; none in the installed one, or when empty. */
export function e2eValue(
  name: keyof typeof E2E_VALUES,
  packaged: boolean = isPackaged(),
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  if (packaged) return undefined;
  const value = env[E2E_VALUES[name]]?.trim();
  return value === undefined || value === "" ? undefined : value;
}
