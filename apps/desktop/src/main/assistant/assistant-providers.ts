import { z } from "zod";
import {
  type AssistantApi,
  type AssistantErrorCode,
  type AssistantStatus,
  serverHost,
} from "../../shared/ipc/assistant.js";
import { assistantCredentialKey, type CredentialStore } from "../credential-store.js";
import { onLocalNetwork } from "../network-address.js";
import { type ChatEndpoint, isLoopback, keySafeAt } from "./chat-client.js";
import { type ModelList, openRouterModels, serverModels } from "./models.js";
import type { AssistantEngine, ReplyTarget } from "./reply-target.js";

/**
 * The assistant's providers (ADR 0026 §2), by kind: all the assistant does differently for
 * OpenRouter, a local server (Ollama, LM Studio) and another server (#2004). The rest of
 * `main/assistant` asks what {@link providersWith} gives and never reads a provider's kind, so what
 * a new kind does is added here: {@link PROVIDERS} won't compile without its entry, nor `KEYS`
 * without its key (or none). Its settings are also in the IPC's schemas and the assistant's file.
 * Copilot has neither entry until it's offered (6.37d): {@link providersWith} adds it.
 */

/** OpenRouter's API, up to `/api/v1`. */
export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

/** Where each provider's key is kept: only ever in the credential store. */
export const OPENROUTER_KEY = assistantCredentialKey("openrouter");
export const SERVER_KEY = assistantCredentialKey("server");
/** A GitHub sign-in's tokens, for a Copilot subscription (6.37b, `github-tokens.ts`). */
export const COPILOT_KEY = assistantCredentialKey("copilot");

/**
 * Whether Copilot is offered. Until it is (6.37d puts this on its entry in {@link PROVIDERS}), main
 * refuses its sign-in, and the IPC and the settings have no such provider to choose.
 */
export const COPILOT_OFFERED = false;

/** Each kind's key: none for a local server, which takes none. */
const KEYS = {
  openrouter: OPENROUTER_KEY,
  ollama: null,
  lmstudio: null,
  server: SERVER_KEY,
} as const satisfies { readonly [K in ProviderKind]: string | null };

/** Every key this version knows: *Turn off* deletes these, and any other of the assistant's. */
export const PROVIDER_KEYS = [
  ...Object.values(KEYS).filter((name) => name !== null),
  COPILOT_KEY,
] as const;

/** A local server's address when Settings gives none. */
const LOCAL_DEFAULTS = {
  ollama: "http://localhost:11434/v1",
  lmstudio: "http://localhost:1234/v1",
} as const;

/** Each kind's settings, as the assistant keeps them: never a key. */
type SettingsOf = {
  readonly openrouter: { readonly kind: "openrouter" };
  readonly ollama: { readonly kind: "ollama"; readonly baseUrl: string };
  readonly lmstudio: { readonly kind: "lmstudio"; readonly baseUrl: string };
  readonly server: { readonly kind: "server"; readonly baseUrl: string };
};

/** A kind of provider. */
type ProviderKind = keyof SettingsOf;

/** Where requests go, as the assistant's settings keep it. */
export type ProviderSettings = SettingsOf[ProviderKind];

/** See {@link ProviderSettings}: strict, so a damaged one isn't read as another. */
const providerSettingsSchema: z.ZodType<ProviderSettings> = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("openrouter") }),
  z.strictObject({
    kind: z.enum(["ollama", "lmstudio", "server"]),
    baseUrl: z.string().max(2000),
  }),
]);

/**
 * A provider only a newer version of the app knows (6.37a), as that version wrote it: kept as it
 * is, so going back to that version finds it, until the person chooses another here.
 */
const newerProviderSchema = z
  .looseObject({ kind: z.string().min(1).max(100) })
  .refine(({ kind }) => !Object.hasOwn(KEYS, kind));

/** The provider as the assistant's file keeps it: one of this version's, or a newer one's. */
export const keptProviderSchema = z.union([providerSettingsSchema, newerProviderSchema]);

/** See {@link keptProviderSchema}. */
export type KeptProvider = z.infer<typeof keptProviderSchema>;

/** Whether this version has the kept provider. */
const isKnown = (settings: KeptProvider): settings is ProviderSettings =>
  Object.hasOwn(KEYS, settings.kind);

/** The provider Settings chooses, its address left out for a local server's default. */
type ProviderChoice = NonNullable<Parameters<AssistantApi["update"]>[0]["provider"]>;

/** Where requests go (§4): this computer, OpenRouter, or a named server by its host. */
export type ConsentReach = NonNullable<AssistantStatus["consentReach"]>;

/** Where a model call goes, ready to make; or why there's nowhere. */
export type EndpointResult = ReplyTarget | { readonly status: AssistantErrorCode };

/** What a model call needs besides its provider, from the assistant's settings. */
type CallSettings = {
  readonly model: string;
  readonly allowRetaining: boolean;
  /** The app's name, OpenRouter's title header: no content. */
  readonly title: string;
};

/** A provider with its settings: what the assistant asks of it. */
type Provider = {
  /**
   * The key Settings takes for it: where it's kept, the address that checks it (null for one that
   * isn't typed: Copilot's sign-in), whether it was given for that address alone, so it's forgotten when the provider changes, and whether
   * nothing is sent without it (OpenRouter's, which one signs in for). None for a local server.
   */
  readonly key: {
    readonly name: string;
    readonly checkUrl: string | null;
    readonly forAddress: boolean;
    readonly required: boolean;
  } | null;
  /** Whether OpenRouter's sign-in gives its key: Copilot's own is `github-account.ts`. */
  readonly signsIn: boolean;
  /** Whether a key may go to it: never over plain `http:` to another computer (#976). */
  readonly keySafe: boolean;
  /**
   * Whether it lists which models keep requests (ZDR), so that with *Allow models that may keep
   * requests* off, the model chosen is one that doesn't (AIA-7).
   */
  readonly listsZdr: boolean;
  /** Where its requests go (§4). */
  readonly reach: ConsentReach;
  /** As Settings shows it: never the key, only whether there is one. */
  readonly status: (hasKey: boolean) => AssistantStatus["provider"];
  /** The models it offers. */
  readonly models: (
    fetchFn: typeof fetch,
    allowRetaining: boolean,
    credentials: Pick<CredentialStore, "get">,
  ) => Promise<ModelList>;
  /** Hears that it's the provider chosen now, or no longer is. */
  readonly chosen?: (isChosen: boolean) => void;
  /** Its endpoint for a model call, with its key if it takes one. */
  readonly endpoint: (
    credentials: Pick<CredentialStore, "get">,
    call: CallSettings,
  ) => Promise<EndpointResult>;
};

/**
 * How long a model on this computer or the local network may take to send anything (#2650): it
 * reads the whole prompt first, which took a 9B model on an M2 over a minute from cold. Once it
 * is sending, the stall rule's idle limit holds (`IDLE_MS`, in `streamChatWithin`), as for any
 * server.
 */
export const LOCAL_FIRST_MS = 5 * 60_000;

/** A call to `baseUrl`, with longer to start where it's on this computer or the local network. */
const endpointAt = (baseUrl: string, key?: string): ChatEndpoint => ({
  baseUrl,
  ...(key === undefined ? {} : { key }),
  ...(onLocalNetwork(baseUrl) ? { firstChunkMs: LOCAL_FIRST_MS } : {}),
});

/** Where requests to `baseUrl` go: this computer, or a server by its host. */
function reachAt(baseUrl: string): ConsentReach {
  if (isLoopback(baseUrl)) return { reach: "this-computer" };
  return { reach: "server", host: serverHost(baseUrl) };
}

/**
 * OpenRouter, with its key, its title header and its privacy routing: `zdr` and
 * `data_collection: "deny"` unless *Allow models that may keep requests* is on.
 */
const openRouter: Provider = {
  key: {
    name: KEYS.openrouter,
    checkUrl: `${OPENROUTER_BASE_URL}/key`,
    forAddress: false,
    required: true,
  },
  signsIn: true,
  keySafe: true,
  listsZdr: true,
  reach: { reach: "openrouter" },
  status: (hasKey) => ({ kind: "openrouter", signedIn: hasKey }),
  models: (fetchFn, allowRetaining) =>
    openRouterModels(fetchFn, OPENROUTER_BASE_URL, allowRetaining),
  endpoint: async (credentials, { model, allowRetaining, title }) => {
    const key = await credentials.get(KEYS.openrouter);
    if (key === null) return { status: "not-signed-in" };
    return {
      status: "ok",
      model,
      endpoint: { baseUrl: OPENROUTER_BASE_URL, key, openRouter: { title, allowRetaining } },
    };
  },
};

/** A local server, Ollama's or LM Studio's: no key. */
function local({ kind, baseUrl }: SettingsOf["ollama" | "lmstudio"]): Provider {
  return {
    key: null,
    signsIn: false,
    keySafe: keySafeAt(baseUrl),
    listsZdr: false,
    reach: reachAt(baseUrl),
    status: () => ({ kind, baseUrl, onLocalNetwork: onLocalNetwork(baseUrl) }),
    models: (fetchFn) => serverModels(fetchFn, baseUrl),
    endpoint: async (_credentials, { model }) => ({
      status: "ok",
      model,
      endpoint: endpointAt(baseUrl),
    }),
  };
}

/** Another server, with its key if it has one, never over plain `http:` to another computer. */
function server({ baseUrl }: SettingsOf["server"]): Provider {
  const keySafe = keySafeAt(baseUrl);
  return {
    key: { name: KEYS.server, checkUrl: `${baseUrl}/models`, forAddress: true, required: false },
    signsIn: false,
    keySafe,
    listsZdr: false,
    reach: reachAt(baseUrl),
    status: (hasKey) => ({
      kind: "server",
      baseUrl,
      hasKey,
      onLocalNetwork: onLocalNetwork(baseUrl),
    }),
    models: async (fetchFn, _allowRetaining, credentials) => {
      const key = (await credentials.get(KEYS.server)) ?? undefined;
      if (key !== undefined && !keySafe) return { status: "insecure-server" };
      return serverModels(fetchFn, baseUrl, key);
    },
    endpoint: async (credentials, { model }) => {
      const key = await credentials.get(KEYS.server);
      if (key === null) return { status: "ok", model, endpoint: endpointAt(baseUrl) };
      if (!keySafe) return { status: "insecure-server" };
      return { status: "ok", model, endpoint: endpointAt(baseUrl, key) };
    },
  };
}

/** A provider only a newer version knows: nothing is asked of it, and no key goes to it. */
const newerVersion: Provider = {
  key: null,
  signsIn: false,
  keySafe: false,
  listsZdr: false,
  reach: { reach: "newer-version" },
  status: () => ({ kind: "newer-version" }),
  models: async () => ({ status: "consent-needed" }),
  endpoint: async () => ({ status: "consent-needed" }),
};

/** What Copilot's entry asks of its runtime (`copilot-holder.ts`). */
type CopilotEntry = Required<Pick<Provider, "chosen">> & {
  readonly models: () => Promise<ModelList>;
  readonly engine: (model: string) => AssistantEngine;
};

/** Where Copilot's requests go. 6.37d gives it a reach of its own, with its own consent. */
const COPILOT_REACH: ConsentReach = { reach: "server", host: "github.com" };

/**
 * A person's own Copilot subscription (6.37c, ADR 0030), its models listed and
 * its replies and drafts run through `copilot`. In use only where it's offered ({@link providersWith}): 6.37d gives it its status, for
 * Settings to show.
 */
const copilotWith = ({ models, engine, chosen }: CopilotEntry): Provider => ({
  key: { name: COPILOT_KEY, checkUrl: null, forAddress: false, required: true },
  // OpenRouter's sign-in isn't its own: `github-account.ts` is.
  signsIn: false,
  keySafe: true,
  listsZdr: false,
  reach: COPILOT_REACH,
  status: () => ({ kind: "newer-version" }),
  models,
  chosen,
  // No price goes with it: a plan's use isn't counted in the month's spend.
  endpoint: async (_credentials, { model }) => ({ status: "ok", engine: engine(model), model }),
});

/** The provider each kept setting names. */
export type ProviderOf = (settings: KeptProvider) => Provider;

/**
 * The providers, with Copilot where it's offered. Where it isn't, `copilot` is undefined, and its
 * settings read as those of a provider only a newer version knows.
 */
export function providersWith(copilot: CopilotEntry | undefined): ProviderOf {
  if (copilot === undefined) return alwaysOffered;
  const provider = copilotWith(copilot);
  return (settings) => (settings.kind === "copilot" ? provider : alwaysOffered(settings));
}

/** Each kind's provider, from its settings. */
const PROVIDERS = {
  openrouter: () => openRouter,
  ollama: local,
  lmstudio: local,
  server,
} satisfies { readonly [K in ProviderKind]: (settings: SettingsOf[K]) => Provider };

/** The provider `settings` names, of those always offered. */
function alwaysOffered(settings: KeptProvider): Provider {
  if (!isKnown(settings)) return newerVersion;
  switch (settings.kind) {
    case "openrouter":
      return PROVIDERS.openrouter();
    case "ollama":
      return PROVIDERS.ollama(settings);
    case "lmstudio":
      return PROVIDERS.lmstudio(settings);
    case "server":
      return PROVIDERS.server(settings);
  }
}

/** The settings for the provider Settings chose: a local server's default address if it gave none. */
export function settingsOf(choice: ProviderChoice): ProviderSettings {
  switch (choice.kind) {
    case "openrouter":
      return { kind: "openrouter" };
    case "server":
      return { kind: "server", baseUrl: withoutSlash(choice.baseUrl) };
    default:
      return {
        kind: choice.kind,
        baseUrl: withoutSlash(choice.baseUrl ?? LOCAL_DEFAULTS[choice.kind]),
      };
  }
}

/** An address without the slashes it ends in. */
function withoutSlash(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}
