import { main } from "./en/main.js";
import { lookups } from "./lookup.js";
// Types only: the lists and `refusal` in `reasons.ts` load the editor's catalogue, which main's
// start-up never does.
import type { RefusalKey, RefusalText } from "./reasons.js";
import type { MessageParams, ParamsArgIn } from "./translate.js";

/**
 * Main's strings (#1317): `@webforge/i18n`'s lookups over main's own catalogue, the messages main
 * shows and nothing else, so its start-up never loads the editor's (`main-start.spec.ts`). A key
 * main doesn't hold fails to compile; `pnpm main-strings` adds the keys main's files name.
 */

/** Main's catalogue, the English messages it shows: what `pnpm main-strings` checks. */
export { main as english } from "./en/main.js";

/** `@webforge/i18n`'s `formatNumber`. */
export { formatNumber } from "./lookup.js";

/** A key of main's catalogue. */
export type MainMessageKey = keyof typeof main;

const app = lookups(main);

/** `@webforge/i18n`'s `t`, for a key of main's catalogue. */
export function t<K extends MainMessageKey>(
  key: K,
  ...[params]: ParamsArgIn<typeof main, K>
): string {
  return app.t(key, params as MessageParams | undefined);
}

/**
 * `@webforge/i18n`'s `refusal`, for a refusal of main's catalogue (`aiApps.add.failed.off`, which
 * the AI apps' shared code says): why something tried didn't happen, from a key of `REFUSAL_KEYS`
 * only (UR-11, #2033). The one cast to a {@link RefusalText} outside `reasons.ts`: anything taken
 * from `reasons.ts` at run time would load the editor's catalogue with it.
 */
export function refusal<K extends Extract<RefusalKey, MainMessageKey>>(
  key: K,
  ...params: ParamsArgIn<typeof main, K>
): RefusalText {
  return t(key, ...params) as RefusalText;
}

/** `@webforge/i18n`'s `template`, for a key of main's catalogue. */
export function template(key: MainMessageKey): string {
  return app.template(key);
}

/** Whether `key` is in main's catalogue: for a key built at run time. */
export function isMessageKey(key: string): key is MainMessageKey {
  return app.has(key);
}
