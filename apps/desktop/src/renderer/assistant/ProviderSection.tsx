import { Button, ErrorText, Input, RoomFor, useUnsavedChanges } from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import { useEffect, useId, useRef, useState } from "react";
import type { AssistantApi, AssistantStatus } from "../../shared/ipc/assistant.js";
import { callMain } from "../call-main.js";
import { useOpeningState } from "../shell/command-dialog.js";
import { KeyForm } from "./KeyForm.js";
import { createLatestPress } from "./latest-press.js";
import { SignInOutcome } from "./SignInOutcome.js";
import type { SignInStatus } from "./sign-in-words.js";
import { useStatusCall } from "./use-status-call.js";

/** The providers the person can choose (ADR 0026 §2). */
const PROVIDERS = ["openrouter", "ollama", "lmstudio", "server"] as const;
type ProviderKind = (typeof PROVIDERS)[number];

/** The names this computer goes by, where a plain http:// server is safe for a key. */
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

/** A sign-in under way: a new one each time it's started, so an earlier one's answers can tell. */
type SignIn = { readonly mode: "browser" | "code" };

/** Props of {@link ProviderSection}. */
export type ProviderSectionProps = {
  /** The opening of Assistant settings it's in, `null` while that's closed. */
  readonly opened: object | null;
  readonly status: AssistantStatus;
  readonly api: Pick<
    AssistantApi,
    "update" | "signIn" | "finishSignIn" | "cancelSignIn" | "setKey"
  >;
  readonly onStatus: (status: AssistantStatus) => void;
  /**
   * Whether a key was refused as another provider is chosen now (#3135): said here, where that is
   * chosen, as the key's own form has gone.
   */
  readonly providerChanged: boolean;
  /** A key or a sign-in is asked for, as the key's form says it. */
  readonly onKeyAsked: () => () => void;
  /** Another provider is chosen here: a key refused before is no longer said. */
  readonly onProviderChosen: () => void;
};

/**
 * Where the assistant's requests go (ADR 0026 §2–§3), in its settings: OpenRouter, signed in through
 * the browser or with a code it shows; a model on this computer (Ollama, LM Studio); or another
 * server by its address, with a key if it needs one. A provider the consent doesn't cover turns the
 * assistant off in main until the person agrees again, so nothing is sent there before that.
 */
export function ProviderSection({
  opened,
  status,
  api,
  onStatus,
  providerChanged,
  onKeyAsked,
  onProviderChosen,
}: ProviderSectionProps) {
  const id = useId();
  /**
   * The provider picked here, until main has it; none picked follows where requests go now, as
   * after a change main couldn't make (#2696).
   */
  const [picked, setPicked] = useState<ProviderKind | undefined>(undefined);
  const chosen = picked ?? status.provider.kind;
  /** A change of provider main couldn't make is said (#2696) until another is asked for. */
  const change = useStatusCall({ opened, onStatus, context: "assistant.provider" });
  const [address, setAddress] = useState(
    status.provider.kind === "server" ? status.provider.baseUrl : "",
  );
  // In view as it's said, and again once the provider's own form is drawn: an OpenRouter key is pasted
  // at the foot of the settings, which can be scrolled past this (#3135).
  const changedSaid = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another provider draws another form above it
  useEffect(() => {
    if (providerChanged) changedSaid.current?.scrollIntoView?.({ block: "nearest" });
  }, [providerChanged, status.provider.kind]);
  const [pressCancel] = useState(createLatestPress);
  const [waiting, setWaiting] = useState<SignIn | undefined>(undefined);
  /** The sign-in under way, as an answer finds it. */
  const latest = useRef<SignIn>(undefined);
  /** The sign-in whose code is on its way, and the one that couldn't be cancelled (#3085). */
  const [finishing, setFinishing] = useState<SignIn | undefined>(undefined);
  const [cancelFailed, setCancelFailed] = useState<SignIn | undefined>(undefined);
  const [code, setCode] = useState("");
  const [said, setSaid] = useOpeningState<SignInStatus | undefined>(opened);
  // A code or address typed and not used yet: Assistant settings asks before losing it (#1439).
  // The address only while another server is chosen: with another provider it's put aside, not
  // waiting to be used.
  const savedAddress = status.provider.kind === "server" ? status.provider.baseUrl : "";
  useUnsavedChanges(
    (waiting?.mode === "code" && code !== "") || (chosen === "server" && address !== savedAddress),
  );
  /**
   * Changes the provider in main, keeping the status it answers. One main couldn't make leaves
   * requests going where they went (#2702): the choice goes back to it and says so (#2696), and an
   * address typed for another server stays, to use again (UI rules §2).
   */
  const use = (provider: Parameters<AssistantApi["update"]>[0]["provider"]) => {
    onProviderChosen();
    void change
      .ask(() => api.update({ provider }))
      .then(({ failed }) => {
        // Every change main made is kept; only the last one asked for moves the choice.
        if (failed) setPicked(undefined);
      });
  };
  /**
   * Starts OpenRouter's sign-in (ADR 0026 §3): it waits, in main, for the browser's callback or a
   * pasted code, and ends signed in, cancelled, timed out or failed.
   */
  const startSignIn = async (mode: SignIn["mode"]) => {
    const mine: SignIn = { mode };
    latest.current = mine;
    // A key typed for another provider has nothing more to say once this one is signed in to.
    onKeyAsked();
    setSaid(undefined);
    setWaiting(mine);
    // said: assistant.signIn.failed
    const result = await callMain(() => api.signIn(mode), { context: "assistant.signIn" });
    latest.current = undefined;
    setWaiting(undefined);
    setSaid(result?.status ?? "failed");
  };
  const cancelSignIn = async () => {
    setCancelFailed(undefined);
    const result = await pressCancel("assistant.signIn.cancel", () => api.cancelSignIn());
    if (!result.answered && result.latest) setCancelFailed(waiting);
  };
  /** Signs in with the code typed. Sign In is off meanwhile, so Enter sends it once too. */
  const finish = async () => {
    if (code.trim() === "") return;
    setSaid(undefined);
    setFinishing(waiting);
    // said: assistant.signIn.failed
    const result = await callMain(() => api.finishSignIn(code.trim()), {
      context: "assistant.signIn",
    });
    // The sign-in ended, or was cancelled, meanwhile: it has said how, and another may be under way.
    if (latest.current !== waiting) return;
    setFinishing(undefined);
    // A wrong code leaves the sign-in waiting, for the person to paste it again.
    const status = result?.status ?? "failed";
    if (status !== "signed-in") setSaid(status);
  };
  // Only a web address: main refuses any other (#1020 review).
  const parsed = URL.canParse(address) ? new URL(address) : undefined;
  const url = parsed !== undefined && /^https?:$/.test(parsed.protocol) ? parsed : undefined;
  /** Plain http to another computer: a key isn't sent there (insecure-server). */
  const unencrypted = url?.protocol === "http:" && !LOCAL_HOSTS.includes(url.hostname);
  const sendingCode = finishing === waiting;
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-2">
      <h3 id={`${id}-title`} className="m-0 text-sm font-semibold">
        {t("assistant.provider.title")}
      </h3>
      <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
        <legend className="sr-only">{t("assistant.provider.title")}</legend>
        {PROVIDERS.map((kind) => (
          <label key={kind} className="flex items-start gap-2">
            <input
              type="radio"
              name={`${id}-provider`}
              checked={chosen === kind}
              className="mt-0.5 accent-primary"
              onChange={() => {
                setPicked(kind);
                setSaid(undefined);
                if (kind !== "server") use({ kind });
                // Asked for once its address is used: a change still on its way no longer moves the
                // choice off it.
                else change.forget();
              }}
            />
            <span className="flex flex-col">
              {t(`assistant.provider.${kind}`)}
              <span className="text-xs text-muted-foreground">
                {t(`assistant.provider.${kind}.hint`)}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      {chosen === "newer-version" ? (
        <p className="m-0 text-xs">{t("assistant.provider.newerVersion")}</p>
      ) : null}
      {change.failed ? <ErrorText role="alert" message={t("assistant.provider.failed")} /> : null}
      {chosen === "server" ? (
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (url !== undefined) use({ kind: "server", baseUrl: url.href });
          }}
        >
          <label className="flex flex-1 flex-col gap-1 text-xs">
            {t("assistant.provider.address")}
            <Input
              type="url"
              value={address}
              placeholder={t("assistant.provider.addressPlaceholder")}
              onChange={(event) => setAddress(event.currentTarget.value)}
            />
          </label>
          <Button
            size="sm"
            type="submit"
            unavailable={
              url === undefined &&
              reason(
                address.trim() === ""
                  ? "assistant.provider.save.noAddress"
                  : "assistant.provider.save.badAddress",
              )
            }
          >
            {t("assistant.provider.useServer")}
          </Button>
        </form>
      ) : null}
      {chosen === "server" && address !== "" && url === undefined ? (
        <p className="m-0 text-xs text-muted-foreground">{t("assistant.provider.addressHint")}</p>
      ) : null}
      {chosen === "server" && unencrypted ? (
        <p className="m-0 text-xs text-muted-foreground">{t("assistant.provider.unencrypted")}</p>
      ) : null}
      {status.provider.kind === "openrouter" && chosen === "openrouter" ? (
        status.provider.signedIn ? (
          <p className="m-0 text-xs">{t("assistant.signIn.done")}</p>
        ) : waiting === undefined ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void startSignIn("browser")}>
              {t("assistant.signIn.browser")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void startSignIn("code")}>
              {t("assistant.signIn.code")}
            </Button>
          </div>
        ) : (
          <>
            {waiting.mode === "browser" ? (
              <div className="flex items-center gap-2">
                <p role="status" className="m-0 flex-1 text-xs">
                  {t("assistant.signIn.waiting")}
                </p>
                <Button size="sm" variant="ghost" onClick={() => void cancelSignIn()}>
                  {t("assistant.signIn.cancel")}
                </Button>
              </div>
            ) : (
              <form
                className="flex items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void finish();
                }}
              >
                <label className="flex flex-1 flex-col gap-1 text-xs">
                  {t("assistant.signIn.codeField")}
                  <Input
                    value={code}
                    autoComplete="off"
                    onChange={(event) => setCode(event.currentTarget.value)}
                  />
                </label>
                <Button
                  size="sm"
                  type="submit"
                  unavailable={
                    (sendingCode && reason("assistant.signIn.finishing.reason")) ||
                    (code.trim() === "" && reason("assistant.signIn.finish.empty"))
                  }
                >
                  {/* As wide as the longer label, whichever it shows, so nothing beside it moves. */}
                  <RoomFor
                    room={
                      sendingCode ? t("assistant.signIn.finish") : t("assistant.signIn.finishing")
                    }
                    className="text-center"
                  >
                    {sendingCode ? t("assistant.signIn.finishing") : t("assistant.signIn.finish")}
                  </RoomFor>
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void cancelSignIn()}>
                  {t("assistant.signIn.cancel")}
                </Button>
              </form>
            )}
            {/* Under Cancel, until it's pressed again or the sign-in ends (#3085). */}
            {cancelFailed === waiting ? (
              <ErrorText role="alert" message={t("assistant.signIn.cancel.failed")} />
            ) : null}
          </>
        )
      ) : null}
      {status.provider.kind === "server" ? (
        // Out of sight, not taken away, until main has made a change of provider: one it couldn't
        // make comes back here, with the key still in its field (#3085).
        <div className={chosen === "server" ? "flex flex-col gap-2" : "hidden"}>
          <KeyForm
            // A server of its own each: a key pasted for one is never saved for another.
            key={status.provider.baseUrl}
            opened={opened}
            label={t(
              status.provider.hasKey ? "assistant.provider.keyReplace" : "assistant.provider.key",
            )}
            api={api}
            provider={status.provider}
            onKeyAsked={onKeyAsked}
          />
        </div>
      ) : null}
      {providerChanged ? (
        <div ref={changedSaid}>
          <SignInOutcome said="provider-changed" />
        </div>
      ) : null}
      <SignInOutcome said={said} />
    </section>
  );
}
