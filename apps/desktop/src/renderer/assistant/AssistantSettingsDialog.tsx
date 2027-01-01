import {
  Button,
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ErrorText,
  Input,
  Loading,
  UnsavedChanges,
} from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import { useEffect, useId, useRef, useState } from "react";
import {
  ASSISTANT_CONSENT_VERSION,
  type AssistantApi,
  type AssistantStatus,
} from "../../shared/ipc/assistant.js";
import { type Loaded, loadedOr } from "../editor/loaded.js";
import { reportFailure } from "../log.js";
import { useOpeningState } from "../shell/command-dialog.js";
import { ignoreSecondClick } from "../shell/double-click.js";
import { AppConsentDialog, reachOf } from "./Consent.js";
import { ModelSection } from "./ModelSection.js";
import { MonthReadout } from "./MonthReadout.js";
import { ProviderSection } from "./ProviderSection.js";
import { useStatusCall } from "./use-status-call.js";

/** The monthly limit's bounds, in US dollars (ADR 0026 §5): as main checks them. */
const LIMIT = { min: 1, max: 1000 } as const;

/** How long a double-click's second click may come after its first, in ms: Windows' own setting. */
const DOUBLE_CLICK_MS = 500;

/** Props of {@link AssistantSettingsDialog}. */
export type AssistantSettingsDialogProps = {
  /**
   * This opening, a new one each time it's opened, or `null` while it's closed: open while it's
   * one, and what an action's answer is kept in, so one that comes after a close says nothing in
   * the next (#2528).
   */
  readonly opened: object | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly api: Pick<
    AssistantApi,
    | "status"
    | "setEnabled"
    | "deleteKeysLeft"
    | "update"
    | "onEvent"
    | "signIn"
    | "finishSignIn"
    | "cancelSignIn"
    | "setKey"
    | "models"
  >;
};

/**
 * The app's assistant status, loaded as the dialog opens and kept by main's `status` events and
 * its actions' answers while it's open, in this opening only (#2528). Forgotten as it closes:
 * events go unheard meanwhile, so a later opening loads it anew (#1005 review), and an action
 * answered after the close sets nothing in it. `failed` if it can't be read and nothing has said
 * it (#2009): not "Loading…" for good.
 */
function useStatus(api: AssistantSettingsDialogProps["api"], opened: object | null) {
  const [status, setStatus] = useOpeningState<Loaded<AssistantStatus>>(opened);
  useEffect(() => {
    if (opened === null) return;
    // StrictMode runs this twice for one opening: the first run's read sets nothing after.
    let current = true;
    const stop = api.onEvent((event) => {
      if (event.type === "status" && current) setStatus({ status: "ready", value: event.status });
    });
    void api
      .status()
      .then((loaded) => {
        if (current)
          setStatus((now) => (now?.status === "ready" ? now : { status: "ready", value: loaded }));
      })
      .catch((error: unknown) => {
        // said: assistant.settings.unreadable
        reportFailure("assistant.settings", error);
        if (current) setStatus((now) => (now?.status === "ready" ? now : { status: "failed" }));
      });
    return () => {
      current = false;
      stop();
    };
  }, [api, opened, setStatus]);
  // What an action answered, kept in the opening the action started in.
  const keep = (value: AssistantStatus) => setStatus({ status: "ready", value });
  return [status ?? { status: "loading" }, keep] as const;
}

/**
 * The assistant's settings (6.9c, AIA-6, AIA-8), opened from *Settings › Assistant* and the panel:
 * on or off, the consent shown before it's turned on (product/14 §5.3); where requests go and
 * signing in ({@link ProviderSection}); and the monthly limit, with this month's spend. Each acts at once in main, as AI apps' dialog
 * does, so it isn't a part of Settings, which saves on Save, and says beside itself when main
 * couldn't do it (#2754). *Turn Off* deletes the key from this computer; one it couldn't delete is
 * said in each opening until it's gone (#2755).
 *
 * As its controls act at once, a double-click on what opened it does nothing here (#3181): it may
 * open under the pointer, with _Turn Off_ or another provider where the second click lands.
 */
export function AssistantSettingsDialog({
  opened,
  onOpenChange,
  api,
}: AssistantSettingsDialogProps) {
  const open = opened !== null;
  const openedAt = useRef(0);
  useEffect(() => {
    if (opened !== null) openedAt.current = performance.now();
  }, [opened]);
  const [loaded, setStatus] = useStatus(api, opened);
  const status = loadedOr<AssistantStatus | undefined>(loaded, undefined);
  const [asking, setAsking] = useState(false);
  /** The limit typed and not set yet, in this opening: one discarded isn't there in the next. */
  const [typedLimit, setLimit] = useOpeningState<string>(opened);
  const limit = typedLimit ?? "";
  const id = useId();
  // None for a provider only a newer version knows (6.37a): there's no turning that on here.
  const reach = status === undefined ? null : reachOf(status);
  // Turn On's and Turn Off's failures are said only while requests go where they went, as a change
  // of that turns the assistant off too (its consent doesn't cover them), and that off isn't Turn
  // Off's. Turn On's, only while it's as it was; Turn Off's stands once it's off, as a key may
  // still be here (#2755).
  const about = { enabled: status?.enabled ?? null, reach };
  const onStatus = setStatus;
  const turnOn = useStatusCall({ opened, about, onStatus, context: "assistant.enable" });
  const turnOff = useStatusCall({ opened, about: reach, onStatus, context: "assistant.off" });
  const deleting = useStatusCall({ opened, onStatus, context: "assistant.deleteKeysLeft" });
  /** Whether it has been off since Turn Off failed: on after that, it was turned on again. */
  const [wentOff, setWentOff] = useOpeningState<boolean>(opened);
  if (open && turnOff.failed && status?.enabled === false && wentOff !== true) setWentOff(true);
  /** A key was refused, as another provider is chosen now (#3135): its form may have gone. */
  const [providerChanged, setProviderChanged] = useOpeningState<boolean>(opened);
  const keysAsked = useRef(0);
  /**
   * A key, or a sign-in, is asked for: what the last one said goes. Gives back what says that its
   * provider changed, unless another has been asked for since: a server can take half a minute not
   * to answer, and by then the message would read as the newer key's.
   */
  const askKey = () => {
    keysAsked.current += 1;
    const mine = keysAsked.current;
    setProviderChanged(false);
    return () => {
      if (mine === keysAsked.current) setProviderChanged(true);
    };
  };
  const setting = useStatusCall({ opened, onStatus, context: "assistant.limit" });
  /**
   * Turns the assistant off, deleting its keys (`setEnabled(false)`, safe to ask again). Main tells
   * the window the status before it throws (`changedAfter`): one saying off means only a key may
   * still be here. One saying on means the consent couldn't be cleared, neither could be done, or
   * both were and only telling the window failed: Turn Off again does them.
   */
  const askOff = () => {
    deleting.forget();
    setWentOff(false);
    void turnOff.ask(() => api.setEnabled(false, ASSISTANT_CONSENT_VERSION));
  };
  /** Delete Key: only what Turn Off left, so a key saved since stays. */
  const askDelete = () => {
    turnOff.forget();
    void deleting.ask(() => api.deleteKeysLeft());
  };
  /**
   * What to say of a key left: that one is, or, after a failure main's status names none for, as
   * when the keys can't be read, that one may be. Nothing while it's tried, so a second failure is
   * said, and read out, again.
   */
  const keyLeft =
    status === undefined || turnOff.asking || deleting.asking
      ? undefined
      : status.keyNotDeleted
        ? t("assistant.settings.keyKept.failed")
        : deleting.failed || (!status.enabled && turnOff.failed)
          ? t("assistant.settings.keyKept.unknown")
          : undefined;
  const typed = Number(limit);
  const limitValid =
    limit !== "" && Number.isFinite(typed) && typed >= LIMIT.min && typed <= LIMIT.max;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-lg"
        onClickCapture={ignoreSecondClick}
        onInteractOutside={(event) => {
          if (performance.now() - openedAt.current < DOUBLE_CLICK_MS) event.preventDefault();
        }}
      >
        {/* A limit typed and not set yet; the sections report their own (#1439). */}
        <UnsavedChanges changed={limit !== ""} />
        <DialogHeader>
          <DialogTitle>{t("assistant.settings.title")}</DialogTitle>
          <DialogDescription>{t("assistant.settings.description")}</DialogDescription>
        </DialogHeader>
        {loaded.status === "loading" ? (
          <Loading>{t("assistant.loading")}</Loading>
        ) : status === undefined ? (
          <p role="alert" className="m-0 text-sm text-destructive-text">
            {t("assistant.settings.unreadable")}
          </p>
        ) : (
          <div className="flex flex-col gap-4 text-sm">
            <section aria-labelledby={`${id}-on`} className="flex flex-wrap items-center gap-2">
              <h3 id={`${id}-on`} className="m-0 flex-1 text-sm font-semibold">
                {t(status.enabled ? "assistant.settings.on" : "assistant.settings.off")}
              </h3>
              {status.enabled ? (
                // Never off itself: `false` keeps it the same button as Turn On…, focus and all.
                <Button size="sm" variant="outline" unavailable={false} onClick={askOff}>
                  {t("assistant.settings.turnOff")}
                </Button>
              ) : (
                <Button
                  size="sm"
                  unavailable={reach === null && reason("assistant.settings.turnOn.noProvider")}
                  onClick={() => setAsking(true)}
                >
                  {t("assistant.settings.turnOn")}
                </Button>
              )}
              <p className="m-0 w-full text-xs text-muted-foreground">
                {t(status.enabled ? "assistant.settings.onHint" : "assistant.settings.offHint")}
              </p>
              {status.enabled && turnOff.failed && wentOff !== true ? (
                <ErrorText role="alert" message={t("assistant.settings.turnOff.failed")} />
              ) : null}
              {!status.enabled && turnOn.failed ? (
                <ErrorText role="alert" message={t("assistant.settings.turnOn.failed")} />
              ) : null}
              {keyLeft === undefined ? null : (
                <div className="flex w-full flex-wrap items-center gap-2">
                  <ErrorText role="alert" message={keyLeft} className="min-w-0 flex-1" />
                  <Button size="sm" variant="outline" onClick={askDelete}>
                    {t("assistant.settings.deleteKey")}
                  </Button>
                </div>
              )}
            </section>
            <ProviderSection
              opened={opened}
              status={status}
              api={api}
              onStatus={setStatus}
              providerChanged={providerChanged === true}
              onKeyAsked={askKey}
              onProviderChosen={() => setProviderChanged(false)}
            />
            {reach === null ? null : (
              <ModelSection
                opened={opened}
                status={status}
                api={api}
                onStatus={setStatus}
                onKeyAsked={askKey}
              />
            )}
            <section aria-labelledby={`${id}-limit`} className="flex flex-col gap-2">
              <h3 id={`${id}-limit`} className="m-0 text-sm font-semibold">
                {t("assistant.settings.limit")}
              </h3>
              <MonthReadout month={status.month} />
              <form
                className="flex items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!limitValid) return;
                  void setting
                    .ask(() => api.update({ monthlyLimitUsd: typed }))
                    .then(({ changed }) => {
                      // Emptied once it's set, unless another has been typed meanwhile.
                      if (changed) setLimit((now = "") => (now === limit ? "" : now));
                    });
                }}
              >
                <label className="flex flex-col gap-1 text-xs">
                  {t("assistant.settings.limitField")}
                  <Input
                    type="number"
                    inputMode="decimal"
                    min={LIMIT.min}
                    max={LIMIT.max}
                    step={1}
                    value={limit}
                    placeholder={String(status.month.limitUsd)}
                    aria-describedby={`${id}-limit-hint`}
                    className="w-28"
                    onChange={(event) => setLimit(event.currentTarget.value)}
                  />
                </label>
                <Button
                  size="sm"
                  type="submit"
                  unavailable={!limitValid && reason("assistant.settings.setLimit.invalid")}
                >
                  {t("assistant.settings.setLimit")}
                </Button>
              </form>
              {setting.failed ? (
                <ErrorText role="alert" message={t("assistant.settings.setLimit.failed")} />
              ) : null}
              <p id={`${id}-limit-hint`} className="m-0 text-xs text-muted-foreground">
                {t("assistant.settings.limitHint")}
              </p>
            </section>
          </div>
        )}
        <DialogFooter>
          {/* Its sections act at once; Close leaves what's typed and not used yet without asking. */}
          <DialogCancel onClick={() => onOpenChange(false)}>
            {t("assistant.settings.close")}
          </DialogCancel>
        </DialogFooter>
        {reach === null ? null : (
          <AppConsentDialog
            open={asking}
            reach={reach}
            onAgree={() => {
              setAsking(false);
              void turnOn.ask(() => api.setEnabled(true, ASSISTANT_CONSENT_VERSION));
            }}
            onCancel={() => setAsking(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
