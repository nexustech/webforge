import { afterEach, vi } from "vitest";
import type { AssistantEvent } from "../../shared/ipc/assistant.js";
import { MARKER } from "../log-capture.test-helper.js";
import type { AssistantServiceOptions } from "./assistant-service.js";
import { serviceWithCopilot } from "./service-with-copilot.test-helper.js";

/**
 * GitHub's sign-in with a code, as its page describes it (6.37b): it hands out a code, answers each
 * ask by what the person has done so far, replaces both tokens at each refresh and refuses a
 * refresh token it has replaced. Every token and the code it gives us hold {@link MARKER}, and none
 * is shaped like a real one.
 *
 * It also holds us to the rules: an ask sooner than the interval, a cookie or a redirect let
 * through, a scope or a secret fails the test as it ends.
 */

/** The Client ID the fake knows. */
const CLIENT_ID = "made-up-client-id";
/** The code the person types. */
export const USER_CODE = "WXYZ-1234";

const broken: string[] = [];
afterEach(() => {
  const found = broken.splice(0);
  if (found.length > 0) throw new Error(`GitHub's rules were broken: ${found.join("; ")}`);
});

type Reply = () => Response | Promise<Response>;

/** An answer with an error, as GitHub sends one: with status 200. */
export const refusal = (error: string, more: object = {}): Reply => {
  return () => Response.json({ error, error_description: MARKER, ...more });
};
/** No network: what `fetch` throws, with a secret in its message. */
export const noNetwork: Reply = () => {
  throw new TypeError(`fetch failed ${MARKER}`);
};

/** GitHub's answer with a pair of tokens. */
export const pairAnswer = (accessToken: string, refreshToken: string): Response =>
  Response.json({
    access_token: accessToken,
    expires_in: 28_800,
    refresh_token: refreshToken,
    refresh_token_expires_in: 15_897_600,
    scope: "",
    token_type: "bearer",
  });

export function fakeGitHub() {
  let interval = 5;
  let person: "away" | "approved" | "refused" = "away";
  let made = 0;
  let refreshToken: string | undefined;
  let accessToken: string | undefined;
  let nextAskAt = 0;
  let endsAt = 0;
  /** Answers given in place of its own, the next first. */
  const instead: Reply[] = [];
  const asked: string[] = [];

  const pair = () => {
    made += 1;
    refreshToken = `${MARKER}-refresh-${made}`;
    accessToken = `${MARKER}-access-${made}`;
    return pairAnswer(accessToken, refreshToken);
  };

  /** The one question asked with a token: whether it's still taken (6.37c). */
  const limits = (headers: Headers): Response | Promise<Response> => {
    asked.push("limits");
    const other = instead.shift();
    if (other !== undefined) return other();
    const taken = headers.get("authorization") === `Bearer ${accessToken}`;
    return new Response(MARKER, { status: accessToken !== undefined && taken ? 200 : 401 });
  };

  const answer = (url: string, fields: URLSearchParams): Response | Promise<Response> => {
    if (fields.get("client_id") !== CLIENT_ID) return refusal("incorrect_client_credentials")();
    const grant = fields.get("grant_type");
    if (url === "https://github.com/login/device/code") {
      asked.push("code");
      person = "away";
      nextAskAt = Date.now() + interval * 1000;
      const other = instead.shift();
      if (other !== undefined) return other();
      endsAt = Date.now() + 900_000;
      return Response.json({
        device_code: `${MARKER}-device`,
        user_code: USER_CODE,
        verification_uri: "https://github.com/login/device",
        expires_in: 900,
        interval,
      });
    }
    if (url !== "https://github.com/login/oauth/access_token") {
      broken.push(`asked ${url}`);
      return new Response("", { status: 404 });
    }
    if (grant === "refresh_token") {
      asked.push("refresh");
      const other = instead.shift();
      if (other !== undefined) return other();
      return fields.get("refresh_token") === refreshToken ? pair() : refusal("bad_refresh_token")();
    }
    asked.push("poll");
    if (Date.now() < nextAskAt) broken.push(`asked ${nextAskAt - Date.now()} ms too soon`);
    nextAskAt = Date.now() + interval * 1000;
    if (fields.get("device_code") !== `${MARKER}-device`) return refusal("incorrect_device_code")();
    const other = instead.shift();
    if (other !== undefined) return other();
    if (Date.now() >= endsAt) return refusal("expired_token")();
    if (person === "refused") return refusal("access_denied")();
    return person === "approved" ? pair() : refusal("authorization_pending")();
  };

  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const fields = new URLSearchParams(String(init?.body));
    if (init?.credentials !== "omit") broken.push("cookies let through");
    if (init?.redirect !== "error") broken.push("a redirect let through");
    const headers = new Headers(init?.headers);
    if (headers.get("accept") !== "application/json") broken.push("no accept");
    if (String(url) === "https://api.github.com/rate_limit") return limits(headers);
    if (headers.has("authorization")) broken.push(`a token sent to ${url}`);
    for (const field of ["scope", "client_secret"]) if (fields.has(field)) broken.push(field);
    return answer(String(url), fields);
  });

  return {
    fetchFn: fetchFn as unknown as typeof fetch,
    /** What was asked for, in order: `code`, `poll`, `refresh`, `limits`. */
    asked,
    approve: () => {
      person = "approved";
    },
    refuse: () => {
      person = "refused";
    },
    /** Answers the next request with `reply` in place of its own. */
    once: (reply: Reply) => instead.push(reply),
    /** Says to slow down at the next ask, and holds us to it: with no number, 5 seconds more. */
    slowDown: (to?: number) =>
      instead.push(() => {
        interval = to ?? interval + 5;
        nextAskAt = Date.now() + interval * 1000;
        return refusal("slow_down", to === undefined ? {} : { interval: to })();
      }),
    /** The permission removed at GitHub: both kept tokens are refused. */
    revoke: () => {
      refreshToken = undefined;
      accessToken = undefined;
    },
    /** The token to use ended early at GitHub: the refresh token still works. */
    endAccess: () => {
      accessToken = undefined;
    },
  };
}

/**
 * The assistant's service over `gitHub` and a real folder, with Copilot offered. The test gives the
 * store: only it may open one (dependency-cruiser's `publish-secrets-only-through-publish-secrets`).
 */
export function gitHubService(
  dir: string,
  credentials: AssistantServiceOptions["credentials"],
  gitHub: Pick<ReturnType<typeof fakeGitHub>, "fetchFn">,
  {
    copilotPath,
    ...given
  }: {
    readonly offered?: boolean;
    readonly clientId?: string | undefined;
    /** Where the stand-in for Copilot's runtime is: `fakeRuntime`'s. */
    readonly copilotPath?: () => string;
  } = {},
  /** What its replies are built with: without it, none may be asked for. */
  replies: Partial<
    Pick<AssistantServiceOptions, "projectOf" | "connectTools" | "saveVersionBefore">
  > = {},
) {
  const events: AssistantEvent[] = [];
  const never = () => {
    throw new Error("Nothing of a reply is asked for here");
  };
  const made = serviceWithCopilot(
    {
      dir,
      credentials,
      fetchFn: gitHub.fetchFn,
      gitHub: { offered: true, clientId: CLIENT_ID, ...given },
      signIn: { start: never, finishWithCode: never, cancel: () => undefined },
      appName: "Webforge",
      projectOf: () => undefined,
      emit: (event) => events.push(event),
      openExternal: never,
      connectTools: never,
      cancelQuestions: () => undefined,
      saveVersionBefore: never,
      ...replies,
    },
    copilotPath,
  );
  return { ...made, events };
}
