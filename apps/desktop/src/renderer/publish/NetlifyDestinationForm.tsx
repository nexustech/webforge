import {
  Button,
  type FormField,
  FormPane,
  type FormSaveReturn,
  type FormSchema,
  type FormSpec,
  Loading,
} from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import { DESTINATION_NAME_MAX, SECRET_MAX } from "@webforge/model";
import { useEffect, useRef, useState } from "react";
import { callMain } from "../call-main.js";
import type { Loaded } from "../editor/loaded.js";
import { useLatest } from "../editor/use-latest.js";
import { useLoaded } from "../editor/use-loaded.js";
import { reportFailure } from "../log.js";
import "../shell/form-messages.js";

/**
 * Why a Netlify call did nothing, as 4.2's IPC says (`NetlifyFailure`): its message is
 * `publish.netlify.failed.<reason>`.
 */
export type NetlifyFailure =
  | "not-set-up"
  | "unauthorized"
  | "timeout"
  | "cancelled"
  | "network"
  | "rate-limited"
  | "signed-out"
  | "failed";

/** The person's words for `reason`. */
export const netlifyFailureMessage = (reason: NetlifyFailure): string =>
  t(`publish.netlify.failed.${reason}`);

/** A site of the Netlify account, as the site picker lists it (4.2's `NetlifySite`). */
export type NetlifySite = {
  readonly id: string;
  readonly name: string;
  /** Its address on Netlify (`https://shop.netlify.app`) or its own domain; none before a deploy. */
  readonly url?: string | undefined;
};

/**
 * Whose Netlify account the dialog reaches (4.2's `NetlifyAccount`): a sign-in the main process
 * holds until the destination is saved (`handle`), or the one saved for the destination being
 * edited (`saved`, its id). The token itself never reaches the renderer once it's been sent.
 */
export type NetlifyAccount = { readonly handle: string } | { readonly saved: string };

/** A sign-in's outcome: its handle, or why not. */
type SignInResult =
  | { readonly status: "signed-in"; readonly handle: string }
  | { readonly status: "failed"; readonly reason: NetlifyFailure };

/** What the dialog asks the main process to do for it (4.2's `window.webforge.netlify`). */
export type NetlifyDestinationApi = {
  /** Whether *Sign In with Netlify* can be offered: false until the app has its client ID. */
  readonly canSignIn: boolean;
  /** Signs in in the person's browser, through Netlify's page, until approved or cancelled. */
  readonly signIn: () => Promise<SignInResult>;
  /**
   * Stops waiting for the browser: the sign-in answers `cancelled`. Nothing when none waits. Fails
   * when main couldn't be asked: it's still waiting.
   */
  readonly cancelSignIn: () => Promise<void>;
  /** Checks a pasted personal access token, and holds it as a sign-in. */
  readonly signInWithToken: (token: string) => Promise<SignInResult>;
  /**
   * Drops a sign-in the dialog made and won't save, as it's cancelled or closed: main holds it no
   * longer than it needs to (4.2's `forgetSignIn`).
   */
  readonly forgetSignIn: (handle: string) => void;
  /**
   * Whether site `siteId`'s visitors must log in to Netlify (site protection, or visitor access):
   * Netlify then reports a deploy live while visitors get its log-in page (0.2's live run, ADR 0006
   * decision 6). Asked for the site chosen only (4.2 part 3).
   */
  readonly checkAccess: (
    account: NetlifyAccount,
    siteId: string,
  ) => Promise<
    | { readonly status: "checked"; readonly protected: boolean }
    | { readonly status: "failed"; readonly reason: NetlifyFailure }
  >;
  /** The account's sites. */
  readonly sites: (
    account: NetlifyAccount,
  ) => Promise<
    | { readonly status: "listed"; readonly sites: readonly NetlifySite[] }
    | { readonly status: "failed"; readonly reason: NetlifyFailure }
  >;
};

/**
 * What the dialog saves: the destination's name, the Netlify site (one of the account's, or a new
 * one to create, named or for Netlify to name), and its sign-in: the one just made, by its handle,
 * or the one saved for it.
 */
export type NetlifySaved = {
  readonly name: string;
  readonly site: NetlifySite | { readonly create: string | undefined };
  readonly signIn: { readonly handle: string } | { readonly keep: true };
};

/**
 * The form's values, as the person types them. The token too: it stays in this form, which
 * FormDialog can't clear from outside, and what's saved carries the sign-in's handle, never it.
 */
type NetlifyValues = {
  readonly name: string;
  readonly token: string;
  /** A site's id, `new` for a new site, or nothing yet. */
  readonly site: string;
  readonly newSite: string;
};

/** The value of the site picker's last choice, a new site. */
const NEW_SITE = "new";

/**
 * The load given while there's no sign-in, which {@link useLoaded} never calls: it asks nothing
 * without a key. Called anyway, it would never answer, rather than log a failure that isn't one.
 */
const unasked = () => new Promise<never>(() => undefined);

/** The longest name Netlify takes for a site (its subdomain). */
const SITE_NAME_MAX = 63;

/**
 * The account's sites, once there's a sign-in to ask with: main's answer, listed or why not.
 * Nothing before signing in.
 */
type Sites = Loaded<Awaited<ReturnType<NetlifyDestinationApi["sites"]>>> | undefined;

/** What signing in is doing. */
type Signing =
  | { readonly status: "idle" }
  | {
      readonly status: "waiting";
      readonly via: "browser" | "token";
      /** Cancel Sign-In failed: it's still waiting. */
      readonly notCancelled?: true;
    }
  | { readonly status: "failed"; readonly reason: NetlifyFailure };

export type NetlifyDestinationFormProps = {
  /** The destination being edited, with its name and site; a new one when left out. */
  readonly editing?: {
    readonly id: string;
    readonly name: string;
    readonly siteId: string | undefined;
    /** Whether this computer has its sign-in. */
    readonly signedIn: boolean;
  };
  readonly netlify: NetlifyDestinationApi;
  /** Saves it; a promise holds the form's Save until it settles (#2522). */
  readonly onSave: (saved: NetlifySaved) => FormSaveReturn;
  /** Why the last Save was refused, said by the form's buttons (#1737). */
  readonly refused?: { readonly message: string } | undefined;
  /**
   * How many new sites may have been made though Netlify didn't say so (#3138), in this form or one
   * since left: each one more reads the sites again.
   */
  readonly unsureSites?: number;
  /** Back to Publish's list, which asks first when a value changed (#1456). */
  readonly onBack: () => void;
};

/**
 * Add or edit a Netlify destination (4.4b, F-PB-1): sign in, in the person's browser through
 * Netlify's own page, or with a personal access token pasted from Netlify; then choose one of the
 * account's sites, or a new one. A site whose visitors must log in to Netlify gets a warning. The
 * token is sent to the main process once and kept in the keychain for this destination only
 * (4.4a, S2), never in the site's file.
 */
export function NetlifyDestinationForm({
  editing,
  netlify,
  onSave,
  refused,
  unsureSites = 0,
  onBack,
}: NetlifyDestinationFormProps) {
  const [account, setAccount] = useState<NetlifyAccount | undefined>(
    editing?.signedIn === true ? { saved: editing.id } : undefined,
  );
  const [signing, setSigning] = useState<Signing>({ status: "idle" });
  // Gone: a sign-in that ends after it is let go, not held for a form that's gone.
  const closed = useRef(false);
  // The sign-in made here, and the calls to let it go with, as they are when the form goes: a
  // Netlify API object made again on a render mustn't end a sign-in under way.
  const last = useLatest({ account, netlify });
  // However the form goes (Back, Esc or the X closing Publish, or Save), a browser sign-in still
  // waiting stops; one made here, main lets go now, not after its 30 minutes. After a Save, the
  // destination has its own copy in the keychain (#1456: Cancel did this before).
  useEffect(() => {
    // Drawn (again, in Strict Mode's second run): its sign-ins are held.
    closed.current = false;
    return () => {
      closed.current = true;
      const { account: made, netlify: calls } = last.current;
      // silent: the form has gone, and main stops waiting after 5 minutes anyway.
      void callMain(() => calls.cancelSignIn(), { context: "publish.netlify.cancel" });
      if (made !== undefined && "handle" in made) calls.forgetSignIn(made.handle);
    };
  }, []);

  // The account's sites, once there's a sign-in to ask with. Keyed on the sign-in and `sites`, not
  // the Netlify API object, so one made again on a render asks no more. A call that fails is
  // logged (#2009). The key and the load come from the one sign-in: without it there's no key, so
  // nothing is asked.
  const { sites: listSites } = netlify;
  // Read again when a new site may have been made though Netlify didn't say so (#3138), and by Try
  // Again: its last press, and the read it was for.
  const [retry, setRetry] = useState<{
    readonly account: NetlifyAccount | undefined;
    readonly unsureSites: number;
  }>();
  const listing =
    account === undefined
      ? undefined
      : { key: [account, listSites, unsureSites, retry], load: () => listSites(account) };
  // said: publish.netlify.sites.failed
  const read = useLoaded(listing?.key, listing?.load ?? unasked, {
    context: "publish.netlify.sites",
  });
  const sites: Sites = account === undefined ? undefined : read;
  // The sites as last read with this sign-in, kept while they're read again and if that fails: the
  // picker and what's chosen in it stay on screen (#3138).
  const current = listedIn(sites);
  const [lastRead, setLastRead] = useState<{
    readonly account: NetlifyAccount | undefined;
    readonly sites: readonly NetlifySite[];
  }>();
  if (current !== undefined && lastRead?.sites !== current) {
    setLastRead({ account, sites: current });
  }
  const listed = current ?? (lastRead?.account === account ? lastRead?.sites : undefined);

  const signIn = async (via: "browser" | "token", token = "") => {
    setSigning({ status: "waiting", via });
    // A call that fails is logged, and the form says it failed (#1971).
    // said: publish.netlify.failed.failed
    const result = (await callMain(
      () => (via === "browser" ? netlify.signIn() : netlify.signInWithToken(token)),
      { context: "publish.netlify.signIn" },
    )) ?? { status: "failed" as const, reason: "failed" as const };
    if (closed.current) {
      if (result.status === "signed-in") netlify.forgetSignIn(result.handle);
      return;
    }
    if (result.status === "signed-in") {
      // Signed in again: the sign-in before it, not saved, is let go.
      if (account !== undefined && "handle" in account && account.handle !== result.handle) {
        netlify.forgetSignIn(account.handle);
      }
      setSigning({ status: "idle" });
      setAccount({ handle: result.handle });
    } else {
      // Cancelled is what the person asked for: nothing to say.
      setSigning(
        result.reason === "cancelled"
          ? { status: "idle" }
          : { status: "failed", reason: result.reason },
      );
    }
  };

  /** Cancel Sign-In: the sign-in then answers that it was cancelled, or it says it couldn't. */
  const cancelSignIn = async () => {
    // Said again, and read out, when it fails again; and only of the sign-in it was pressed in.
    const waiting: Signing = { status: "waiting", via: "browser" };
    setSigning(waiting);
    try {
      await netlify.cancelSignIn();
    } catch (error) {
      // said: publish.netlify.cancelSignIn.failed
      reportFailure("publish.netlify.cancel", error);
      setSigning((now) => (now === waiting ? { ...waiting, notCancelled: true } : now));
    }
  };

  const siteOf = (id: string) => listed?.find((site) => site.id === id);
  const status = (
    <SiteStatus
      sites={sites}
      tried={retry?.account === account && retry?.unsureSites === unsureSites}
      onTryAgain={() => setRetry({ account, unsureSites })}
    />
  );

  const spec: FormSpec<NetlifyValues, NetlifySaved> = {
    fields: (values) => fieldsFor(values, listed, editing?.signedIn === true),
    schema: outputSchema,
    toModel: (values) => toOutput(values, account, siteOf(values.site)),
    // No new site from a list that isn't up to date: the last one asked for may be there, unseen, and
    // this would make a second (#3138).
    holdSave: (values) =>
      account !== undefined &&
      values.site === NEW_SITE &&
      current === undefined &&
      (sites?.status === "loading"
        ? reason("publish.netlify.newSite.reading")
        : signInRefused(sites)
          ? reason("publish.netlify.newSite.signInAgain")
          : reason("publish.netlify.newSite.unread")),
    after: (values) => ({
      token: (
        <>
          <SignIn
            canSignIn={netlify.canSignIn}
            signing={signing}
            connected={account !== undefined && !signInRefused(sites)}
            tokenTyped={values.token.trim() !== ""}
            onSignIn={() => void signIn("browser")}
            onCancel={() => void cancelSignIn()}
            onConnect={() => void signIn("token", values.token.trim())}
          />
          {/* The picker shows once they're listed: until then, loading, or why it couldn't. */}
          {listed === undefined && status}
        </>
      ),
      // Netlify may keep a new project private: said before it's made, not as a warning.
      newSite: (
        <>
          <p className="text-sm text-muted-foreground">{t("publish.netlify.newSite.private")}</p>
          {status}
        </>
      ),
      // Read again, it's said under the last field, so no field moves as it comes and goes.
      site: (
        <>
          {account !== undefined && siteOf(values.site) && (
            <VisitorAccess check={netlify.checkAccess} account={account} siteId={values.site} />
          )}
          {values.site !== NEW_SITE && status}
        </>
      ),
    }),
  };

  return (
    <FormPane
      title={t(editing === undefined ? "publish.netlify.title" : "publish.netlify.editTitle")}
      description={t("publish.netlify.description")}
      confirm={t("publish.netlify.confirm")}
      spec={spec}
      initial={{
        name: editing?.name ?? "",
        token: "",
        site: editing?.siteId ?? "",
        newSite: "",
      }}
      onSave={(saved) => onSave(saved)}
      refused={refused}
      onBack={onBack}
    />
  );
}

/** The fields: the name, the token, and once there's a sign-in, the site picker. */
function fieldsFor(
  values: NetlifyValues,
  listed: readonly NetlifySite[] | undefined,
  savedSignIn: boolean,
): FormField[] {
  const picker: FormField[] =
    listed !== undefined
      ? [
          {
            kind: "select",
            name: "site",
            label: t("publish.netlify.site"),
            help: t("publish.netlify.site.help"),
            options: [
              // Nothing chosen yet: a select shows its first option, so it says so.
              { value: "", label: t("publish.netlify.site.choose") },
              ...listed.map((site) => ({
                value: site.id,
                label:
                  site.url === undefined
                    ? site.name
                    : t("publish.netlify.site.option", { name: site.name, url: site.url }),
              })),
              { value: NEW_SITE, label: t("publish.netlify.site.new") },
            ],
          },
          ...(values.site === NEW_SITE
            ? [
                {
                  kind: "text",
                  name: "newSite",
                  label: t("publish.netlify.newSite"),
                  help: t("publish.netlify.newSite.help"),
                  maxLength: SITE_NAME_MAX,
                  width: "md",
                } as const,
              ]
            : []),
        ]
      : [];
  return [
    {
      kind: "text",
      name: "name",
      label: t("publish.netlify.name"),
      help: t("publish.netlify.name.help"),
      maxLength: DESTINATION_NAME_MAX,
      width: "md",
    },
    {
      kind: "text",
      inputType: "password",
      // Shown with "Show token" (#1735).
      secret: "token",
      name: "token",
      label: t("publish.netlify.token"),
      help: t(savedSignIn ? "publish.netlify.token.saved" : "publish.netlify.token.help"),
      maxLength: SECRET_MAX,
    },
    ...picker,
  ];
}

/** What the values make, before the schema checks it. */
function toOutput(
  values: NetlifyValues,
  account: NetlifyAccount | undefined,
  chosen: NetlifySite | undefined,
) {
  const newName = values.newSite.trim();
  const site: NetlifySaved["site"] | undefined =
    values.site === NEW_SITE ? { create: newName === "" ? undefined : newName } : chosen;
  const name =
    values.name.trim() !== ""
      ? values.name.trim()
      : (chosen?.name ?? (newName || t("publish.netlify.defaultName")));
  const signIn =
    account === undefined
      ? undefined
      : "handle" in account
        ? { handle: account.handle }
        : { keep: true as const };
  return { name, site, signIn };
}

/** Checks there's a sign-in and a site, with the form's words for what's missing. */
const outputSchema: FormSchema<NetlifySaved> = {
  "~standard": {
    validate: (value) => {
      const { name, site, signIn } = value as ReturnType<typeof toOutput>;
      const issues: { path: PropertyKey[]; message: string }[] = [];
      if (signIn === undefined) {
        issues.push({ path: ["token"], message: t("publish.netlify.error.signIn") });
      } else if (site === undefined) {
        issues.push({ path: ["site"], message: t("publish.netlify.error.site") });
      }
      if (signIn === undefined || site === undefined || issues.length > 0) return { issues };
      return { value: { name, site, signIn } };
    },
  },
};

/** Signing in: *Sign in with Netlify* when the app can, *Connect* for a pasted token, and how it went. */
function SignIn({
  canSignIn,
  signing,
  connected,
  tokenTyped,
  onSignIn,
  onCancel,
  onConnect,
}: {
  readonly canSignIn: boolean;
  readonly signing: Signing;
  readonly connected: boolean;
  readonly tokenTyped: boolean;
  readonly onSignIn: () => void;
  /** Stops waiting for the browser. */
  readonly onCancel: () => void;
  readonly onConnect: () => void;
}) {
  const waiting = signing.status === "waiting";
  return (
    <div className="space-y-2 pt-1 text-sm">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          // Off while it signs in, which its status line says too, and with no token typed.
          unavailable={
            (waiting && reason("publish.netlify.signingIn")) ||
            (!tokenTyped && reason("publish.netlify.connect.noToken"))
          }
          onClick={onConnect}
        >
          {t("publish.netlify.connect")}
        </Button>
        {canSignIn && (
          <Button
            size="sm"
            variant="outline"
            unavailable={waiting && reason("publish.netlify.signingIn")}
            onClick={onSignIn}
          >
            {t("publish.netlify.signIn")}
          </Button>
        )}
        {waiting && signing.via === "browser" && (
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            {t("publish.netlify.cancelSignIn")}
          </Button>
        )}
      </div>
      <p role="status" aria-live="polite">
        {waiting && (
          <span>
            {t(
              signing.via === "browser"
                ? "publish.netlify.waitingBrowser"
                : "publish.netlify.connecting",
            )}
          </span>
        )}
        {waiting && signing.notCancelled === true && (
          <span className="block text-destructive-text">
            {t("publish.netlify.cancelSignIn.failed")}
          </span>
        )}
        {signing.status === "failed" && (
          <span className="text-destructive-text">{netlifyFailureMessage(signing.reason)}</span>
        )}
        {signing.status === "idle" && connected && (
          <span className="text-success">{t("publish.netlify.connected")}</span>
        )}
      </p>
    </div>
  );
}

/** The account's sites, once listed. */
function listedIn(sites: Sites): readonly NetlifySite[] | undefined {
  return sites?.status === "ready" && sites.value.status === "listed"
    ? sites.value.sites
    : undefined;
}

/** Whether the sites couldn't be read as Netlify no longer takes the sign-in: only another can. */
const signInRefused = (sites: Sites) =>
  sites?.status === "ready" &&
  sites.value.status === "failed" &&
  (sites.value.reason === "signed-out" || sites.value.reason === "unauthorized");

/**
 * How reading the sites goes: under way, or why it failed (main's reason, or a call that failed),
 * beside *Try Again*, which only signing in again takes the place of. Once pressed, the button
 * stays where it is while they're read, off, so the focus isn't lost.
 */
function SiteStatus({
  sites,
  tried,
  onTryAgain,
}: {
  readonly sites: Sites;
  /** Whether this read is Try Again's. */
  readonly tried: boolean;
  readonly onTryAgain: () => void;
}) {
  const reading = sites?.status === "loading";
  const failed =
    sites?.status === "failed"
      ? "failed"
      : sites?.status === "ready" && sites.value.status === "failed"
        ? sites.value.reason
        : undefined;
  // In the smallest window it's under the last field shown: brought into view, buttons and all.
  const said = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (failed !== undefined) said.current?.scrollIntoView({ block: "nearest" });
  }, [failed]);
  const loading = (
    <Loading busy={reading} className="items-start">
      {t("publish.netlify.loadingSites")}
    </Loading>
  );
  if (failed === undefined && !(reading && tried)) return loading;
  return (
    <div ref={said} className="flex items-center gap-3">
      {!signInRefused(sites) && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="shrink-0"
          unavailable={reading && reason("publish.netlify.newSite.reading")}
          onClick={onTryAgain}
        >
          {t("publish.netlify.sites.tryAgain")}
        </Button>
      )}
      {loading}
      {failed !== undefined && (
        <p role="alert" className="text-sm text-destructive-text">
          {failed === "timeout" ? t("publish.netlify.sites.failed") : netlifyFailureMessage(failed)}
        </p>
      )}
    </div>
  );
}

/**
 * The chosen site's visitor-access warning: checked when it's chosen, and shown only when its
 * visitors must log in to Netlify. A check that fails says nothing: it's a warning, not a block.
 */
function VisitorAccess({
  check,
  account,
  siteId,
}: {
  readonly check: NetlifyDestinationApi["checkAccess"];
  readonly account: NetlifyAccount;
  readonly siteId: string;
}) {
  // silent: a warning in advance only (#2009); a publish checks again, and says it.
  const checked = useLoaded([check, account, siteId], () => check(account, siteId), {
    context: "publish.netlify.checkAccess",
  });
  if (
    checked.status !== "ready" ||
    checked.value.status !== "checked" ||
    !checked.value.protected
  ) {
    return null;
  }
  return (
    <div
      role="alert"
      className="space-y-1 rounded-md border border-warning bg-warning/10 p-3 text-sm"
    >
      <p className="font-medium">{t("publish.netlify.protected.title")}</p>
      <p>{t("publish.netlify.protected.body")}</p>
    </div>
  );
}
