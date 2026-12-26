import { z } from "zod";
import type { GitHubCodeResult, SignInResult } from "../../shared/ipc/assistant.js";
import { bodyOf } from "../body-of.js";
import { log } from "../log.js";
import { pause } from "../pause.js";

/**
 * Signing in to GitHub with a code (6.37b, ADR 0030 §4), GitHub's "device flow": GitHub gives a
 * short code, the person types it at github.com in their own browser, and we ask GitHub every few
 * seconds until they have. It gives a pair of tokens: one to use, for 8 hours, and one to replace
 * both with. No scope is asked for and no secret is sent: GitHub needs none for a pair that came
 * from a code. Nothing here keeps anything: `github-tokens.ts` does.
 *
 * GitHub's page (docs.github.com, "Authorizing OAuth apps", "Refreshing user access tokens") doesn't
 * say which HTTP status comes with an error, so the body is read first: the status only decides
 * when the body isn't one we know.
 */

const CODE_URL = "https://github.com/login/device/code";
const TOKEN_URL = "https://github.com/login/oauth/access_token";
/** GitHub's cheapest question to ask with a token: it counts against no limit, and holds only limits. */
const LIMITS_URL = "https://api.github.com/rate_limit";

/** How long one request may take. */
const REQUEST_MS = 30_000;

/** The longest answer read: GitHub's are under a kilobyte. */
const ANSWER_MAX_BYTES = 64 * 1024;

/** How many seconds more to wait between asks when GitHub says to slow down and gives no number. */
const SLOW_DOWN_S = 5;

const secondsSchema = z.int().positive();
const intervalSchema = secondsSchema.max(300);
const tokenSchema = z.string().min(1).max(4000);

const codeSchema = z.object({
  device_code: z.string().min(1).max(500),
  user_code: z.string().regex(/^[A-Z0-9-]{4,20}$/i),
  expires_in: secondsSchema.max(24 * 60 * 60),
  interval: intervalSchema.default(5),
});

/** Both tokens: an app whose tokens don't expire gives no second one, and isn't set up right. */
const pairSchema = z.object({
  access_token: tokenSchema,
  expires_in: secondsSchema,
  refresh_token: tokenSchema,
});

const refusalSchema = z.object({
  error: z.string(),
  interval: intervalSchema.optional().catch(undefined),
});

/** The errors GitHub's page lists, which a log may name: any other is `other`. */
const LISTED = new Set([
  "unsupported_grant_type",
  "incorrect_client_credentials",
  "incorrect_device_code",
  "device_flow_disabled",
  "bad_refresh_token",
  "access_denied",
  "expired_token",
]);

/** The two tokens, when the one to use ends (ms since 1970), and how long it lasts from new (ms). */
export type GitHubPair = {
  readonly accessToken: string;
  readonly accessEnds: number;
  readonly accessLasts: number;
  readonly refreshToken: string;
};

/** What every request needs. */
export type GitHubRequests = {
  /** Electron's `net.fetch`, for the system's proxy. */
  readonly fetchFn: typeof fetch;
  /** The app's public Client ID, a build setting (`env.d.ts`): none in a build made without one. */
  readonly clientId: string | undefined;
};

/** What came of a request: the body GitHub sent, or why there's none to read. */
type Answer =
  | { readonly status: "answered"; readonly body: unknown }
  /** No network, or no answer in time. */
  | { readonly status: "offline" }
  /** GitHub is in trouble, or asks for fewer requests. */
  | { readonly status: "unavailable" };

/**
 * One request to GitHub's sign-in. It sends no cookies, and one that's redirected fails, so a
 * token can't go anywhere else (Electron's `net.fetch` keeps to both: tried on 45.2).
 */
async function ask(
  fetchFn: typeof fetch,
  url: string,
  fields: Readonly<Record<string, string>>,
  signal?: AbortSignal,
): Promise<Answer> {
  const limit = AbortSignal.timeout(REQUEST_MS);
  try {
    const response = await fetchFn(url, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(fields).toString(),
      credentials: "omit",
      redirect: "error",
      signal: signal === undefined ? limit : AbortSignal.any([signal, limit]),
    });
    const bytes = await bodyOf(response, ANSWER_MAX_BYTES);
    const body = bytes === "too-large" ? undefined : parsed(new TextDecoder().decode(bytes));
    const inTrouble = response.status >= 500 || response.status === 429;
    if (inTrouble && refusalIn(body) === undefined) return { status: "unavailable" };
    return { status: "answered", body };
  } catch {
    return { status: "offline" };
  }
}

/** `text` as JSON, or undefined. */
export function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** GitHub's error in `body`, if it's one. */
const refusalIn = (body: unknown) => refusalSchema.safeParse(body).data;

/** Logs why GitHub's sign-in failed, by a code from a fixed list: never what GitHub sent. */
function failed(why: string): { readonly status: "failed" } {
  log.error("Webforge could not sign in to GitHub", { code: why });
  return { status: "failed" };
}

/** Logs `body`, which isn't what was asked for, and fails. */
function unexpected(body: unknown): { readonly status: "failed" } {
  const error = refusalIn(body)?.error;
  if (error === undefined) return failed("unexpected-answer");
  return failed(LISTED.has(error) ? error : "other");
}

/** The pair in `body`, its end counted from `now`. */
function pairIn(body: unknown, now: number): GitHubPair | undefined {
  const { data } = pairSchema.safeParse(body);
  if (data === undefined) return undefined;
  const accessLasts = data.expires_in * 1000;
  return {
    accessToken: data.access_token,
    accessEnds: now + accessLasts,
    accessLasts,
    refreshToken: data.refresh_token,
  };
}

/** How waiting for the person ended: the pair, which the caller keeps, or why there's none. */
type WaitOutcome =
  | { readonly status: "signed-in"; readonly pair: GitHubPair }
  | { readonly status: Exclude<SignInResult["status"], "signed-in"> };

/** A code to show, and the waiting that goes with it; or why there's none. */
export type CodeOutcome =
  | {
      readonly shown: Extract<GitHubCodeResult, { status: "waiting" }>;
      /** Asks GitHub until the person has answered, the code has ended or `signal` aborts. */
      readonly answered: () => Promise<WaitOutcome>;
    }
  | { readonly status: "cancelled" | "offline" | "failed" };

/** Asks GitHub for a code for the person to type there. `signal` ends the whole sign-in. */
export async function askForCode(
  { fetchFn, clientId }: GitHubRequests,
  signal: AbortSignal,
): Promise<CodeOutcome> {
  if (signal.aborted) return { status: "cancelled" };
  if (clientId === undefined || clientId === "") return failed("no-client-id");
  const answer = await ask(fetchFn, CODE_URL, { client_id: clientId }, signal);
  if (signal.aborted) return { status: "cancelled" };
  if (answer.status === "offline") return answer;
  if (answer.status === "unavailable") return failed("unavailable");
  const { data } = codeSchema.safeParse(answer.body);
  if (data === undefined) return unexpected(answer.body);
  const endsAt = Date.now() + data.expires_in * 1000;
  return {
    shown: { status: "waiting", code: data.user_code, endsAt },
    answered: () =>
      waitForPerson(
        () =>
          ask(
            fetchFn,
            TOKEN_URL,
            {
              client_id: clientId,
              device_code: data.device_code,
              grant_type: "urn:ietf:params:oauth:grant-type:device_code",
            },
            signal,
          ),
        { interval: data.interval, endsAt, signal },
      ),
  };
}

/** See `answered` in {@link CodeOutcome}: `askNow` is one ask. */
async function waitForPerson(
  askNow: () => Promise<Answer>,
  code: { readonly interval: number; readonly endsAt: number; readonly signal: AbortSignal },
): Promise<WaitOutcome> {
  let { interval } = code;
  for (;;) {
    await pause(Math.min(interval * 1000, Math.max(0, code.endsAt - Date.now())), code.signal);
    if (code.signal.aborted) return { status: "cancelled" };
    // By the clock, not by counting: the computer may have slept.
    if (Date.now() >= code.endsAt) return { status: "timed-out" };
    const answer = await askNow();
    // Ended while GitHub was answering: a pair that came is dropped.
    if (code.signal.aborted) return { status: "cancelled" };
    // A break in the network doesn't cost the person their code: they're away, typing it.
    if (answer.status !== "answered") continue;
    const pair = pairIn(answer.body, Date.now());
    if (pair !== undefined) return { status: "signed-in", pair };
    const refusal = refusalIn(answer.body);
    switch (refusal?.error) {
      case "authorization_pending":
        break;
      case "slow_down":
        // For the rest of this sign-in, as GitHub asks.
        interval = Math.max(refusal.interval ?? 0, interval + SLOW_DOWN_S);
        break;
      case "access_denied":
        return { status: "refused" };
      case "expired_token":
        return { status: "timed-out" };
      default:
        return unexpected(answer.body);
    }
  }
}

/** What came of replacing a pair. `refused`: GitHub no longer takes it, so signing in is needed. */
export type RefreshOutcome =
  | { readonly status: "refreshed"; readonly pair: GitHubPair }
  | { readonly status: "refused" | "offline" | "failed" };

/**
 * Asks GitHub for a new pair in place of the one `refreshToken` came with, both of whose tokens
 * end as it answers.
 */
export async function refreshPair(
  { fetchFn, clientId }: GitHubRequests,
  refreshToken: string,
): Promise<RefreshOutcome> {
  if (clientId === undefined || clientId === "") return failed("no-client-id");
  const answer = await ask(fetchFn, TOKEN_URL, {
    client_id: clientId,
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  if (answer.status === "offline") return answer;
  if (answer.status === "unavailable") return failed("unavailable");
  const pair = pairIn(answer.body, Date.now());
  if (pair !== undefined) return { status: "refreshed", pair };
  if (refusalIn(answer.body)?.error === "bad_refresh_token") return { status: "refused" };
  return unexpected(answer.body);
}

/**
 * Whether GitHub still takes `token` (6.37c): `refused` only for its 401, which is what an ended or
 * removed one gets. Any other answer says nothing of the token, so it's `taken`. Only the status is
 * read.
 */
export async function askIfTaken(
  { fetchFn }: Pick<GitHubRequests, "fetchFn">,
  token: string,
): Promise<"taken" | "refused" | "offline"> {
  try {
    const response = await fetchFn(LIMITS_URL, {
      headers: { accept: "application/json", authorization: `Bearer ${token}` },
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_MS),
    });
    await response.body?.cancel().catch(() => undefined);
    return response.status === 401 ? "refused" : "taken";
  } catch {
    return "offline";
  }
}
