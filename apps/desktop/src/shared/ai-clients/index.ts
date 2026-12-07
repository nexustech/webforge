import { claudeCode } from "./claude-code.js";
import { claudeDesktop } from "./claude-desktop.js";
import { otherApp } from "./other.js";
import type { AiClient } from "./types.js";
import { vsCode } from "./vscode.js";

export type { AiClient } from "./types.js";

/**
 * The kinds of AI app the person can pair, in *Which app?*'s order (#980). Adding one is a module
 * in this folder and its entry here, with its strings under `aiApps.client.*`; and, if main
 * installs it, its install in `main/ai-clients/` (`docs/extending.md`).
 */
const CLIENTS = [claudeDesktop, claudeCode, vsCode, otherApp] as const;

export const AI_CLIENTS: readonly AiClient<AiClientId>[] = CLIENTS;

/**
 * Every kind's id, as a paired app stores it: derived from the list above, so the two can't drift
 * (#1972). The tuple's type is spelled out for `z.enum`, which `map` alone would widen to
 * `string[]`.
 */
export const AI_CLIENT_IDS = CLIENTS.map((client) => client.id) as unknown as IdsOf<typeof CLIENTS>;

/** The ids of a tuple of clients, as a tuple: mapped over a type parameter, so it stays one. */
type IdsOf<Clients extends readonly { readonly id: string }[]> = {
  readonly [At in keyof Clients]: Clients[At]["id"];
};

/** One of {@link AI_CLIENT_IDS}. */
export type AiClientId = (typeof AI_CLIENT_IDS)[number];

/** The kind an app pairs as unless the person picks another. */
export const DEFAULT_CLIENT: AiClientId = claudeDesktop.id;

/** The kind with id `id`; an app paired before kinds were kept is the generic one (#794). */
export const clientOf = (id: AiClientId | undefined): AiClient<AiClientId> =>
  AI_CLIENTS.find((client) => client.id === id) ?? otherApp;
