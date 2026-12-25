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
import { sameJson } from "@webforge/model";
import { useEffect, useId, useRef, useState } from "react";
import {
  ASSISTANT_CONSENT_VERSION,
  type AssistantApi,
  type AssistantStatus,
} from "../../shared/ipc/assistant.js";
import { callMain } from "../call-main.js";
import { type Loaded, loadedOr } from "../editor/loaded.js";
import { reportFailure } from "../log.js";
import { useOpeningState } from "../shell/command-dialog.js";
import { AppConsentDialog, type ConsentReach, reachOf } from "./Consent.js";
import { ModelSection } from "./ModelSection.js";
import { MonthReadout } from "./MonthReadout.js";
import { ProviderSection } from "./ProviderSection.js";

/** The monthly limit's bounds, in US dollars (ADR 0026 §5): as main checks them. */
const LIMIT = { min: 1, max: 1000 } as const;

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
 * signing in ({@link ProviderSection}); and the monthly limit, with this month's spend. Each acts at once in main, as AI apps' dialog does, so it isn't a part of
 * Settings, which saves on Save. *Turn Off* deletes the key from this computer.
 */
export function AssistantSettingsDialog({
  opened,
  onOpenChange,
  api,
}: AssistantSettingsDialogProps) {
  const open = opened !== null;
  const [loaded, setStatus] = useStatus(api, opened);
  const status = loadedOr<AssistantStatus | undefined>(loaded, undefined);
  const [asking, setAsking] = useState(false);
  const [limit, setLimit] = useState("");
  const id = useId();
  /**
   * Where requests went when Turn Off, or Delete Key, came back failed (#2696), in this opening;
   * said until one doesn't or the assistant is on again. What it says is read from the status: off
   * means only a key couldn't be deleted, so it stays on this computer.
   */
  const [offFailed, setOffFailed] = useOpeningState<ConsentReach | null>(opened);
  // None for a provider only a newer version knows (6.37a): there's no turning that on here.
  const reach = status === undefined ? null : reachOf(status);
  // Said only while requests go where they went: a change of where they go, or of the model's
  // maker, turns the assistant off too (its consent doesn't cover them), and that off isn't Turn
  // Off's, nor is a key kept because of it.
  const failedAt = offFailed ?? null;
  const offFailedHere = failedAt !== null && reach !== null && sameJson(failedAt, reach);
  const enabled = status?.enabled;
  const wasEnabled = useRef(enabled);
  useEffect(() => {
    // Turned on again, here or in the panel: a key it couldn't delete then is the one it uses.
    // Gone elsewhere: coming back asks afresh.
    const turnedOn = wasEnabled.current === false && enabled === true;
    if (failedAt !== null && (turnedOn || !offFailedHere)) {
      setOffFailed(null);
    }
    wasEnabled.current = enabled;
  }, [enabled, failedAt, offFailedHere, setOffFailed]);
  /** Counts Turn Off's and Delete Key's asks, so only the latest one's answer is said. */
  const offAsks = useRef(0);
  /** Calls main, keeping what it answers; a failure is logged without content. */
  const act = (call: Promise<AssistantStatus>, context: string) =>
    void call.then(setStatus).catch((error: unknown) => reportFailure(context, error));
  /**
   * Turns the assistant off, deleting its keys (`setEnabled(false)`, safe to ask again). Main tells
   * the window the status before it throws (`changedAfter`), so a status saying off, with this
   * failed, means a key is still here. One saying on means the consent couldn't be cleared,
   * neither could be done, or both were and only telling the window failed: Try Again does them.
   */
  const turnOff = () => {
    const ask = ++offAsks.current;
    // Where requests went as it was asked: the status's own buttons are shown only once it's read.
    const asked = reach;
    // Cleared as it's asked again, so a second failure is said, and read out, again.
    setOffFailed(null);
    void callMain(() => api.setEnabled(false, ASSISTANT_CONSENT_VERSION), {
      context: "assistant.off",
    }).then((off) => {
      if (off !== undefined) setStatus(off);
      if (ask === offAsks.current) setOffFailed(off === undefined ? asked : null);
    });
  };
  const typed = Number(limit);
  const limitValid =
    limit !== "" && Number.isFinite(typed) && typed >= LIMIT.min && typed <= LIMIT.max;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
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
                <Button size="sm" variant="outline" unavailable={false} onClick={turnOff}>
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
              {offFailedHere ? (
                status.enabled ? (
                  <ErrorText role="alert" message={t("assistant.settings.turnOff.failed")} />
                ) : (
                  <div className="flex w-full flex-wrap items-center gap-2">
                    <ErrorText
                      role="alert"
                      message={t("assistant.settings.keyKept.failed")}
                      className="min-w-0 flex-1"
                    />
                    <Button size="sm" variant="outline" onClick={turnOff}>
                      {t("assistant.settings.deleteKey")}
                    </Button>
                  </div>
                )
              ) : null}
            </section>
            <ProviderSection status={status} api={api} onStatus={setStatus} />
            {reach === null ? null : (
              <ModelSection status={status} api={api} onStatus={setStatus} />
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
                  act(api.update({ monthlyLimitUsd: typed }), "assistant.limit");
                  setLimit("");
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
              act(api.setEnabled(true, ASSISTANT_CONSENT_VERSION), "assistant.enable");
            }}
            onCancel={() => setAsking(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
