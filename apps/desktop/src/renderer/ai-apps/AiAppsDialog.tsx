import {
  BusyButton,
  Button,
  Check,
  Checkbox,
  ConfirmDialog,
  CopyButton,
  cn,
  Dialog,
  DialogCancel,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorText,
  Loading,
  TextInput,
  ToggleGroup,
  ToggleGroupItem,
  UnsavedChanges,
  useShownAfterDelay,
} from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import { useEffect, useId, useLayoutEffect, useState } from "react";
import { useStore } from "zustand";
import {
  AI_CLIENTS,
  type AiClientId,
  clientOf,
  DEFAULT_CLIENT,
} from "../../shared/ai-clients/index.js";
import {
  AI_APP_NAME_MAX,
  type McpApi,
  type McpInstallResult,
  type McpStatus,
} from "../../shared/ipc/mcp.js";
import { loadedOr } from "../editor/loaded.js";
import { UnreadLine } from "../shell/UnreadLine.js";
import { aiAppsChanged } from "./ai-apps-changed.js";
import {
  type AppStatus,
  type Copied,
  cannotListen,
  createPairingState,
  type Shown,
  shownAppIn,
} from "./pairing-state.js";

export type AiAppsDialogProps = {
  readonly open: boolean;
  readonly mcp: McpApi;
  /** Copies text, as the window's clipboard does. */
  readonly copyText: (text: string) => Promise<unknown>;
  /** Says what went wrong, in the window's toasts. */
  readonly notify: (message: string) => void;
  readonly onClose: () => void;
  /**
   * Whether a site is open in this window, which an app can be let work without asking on (UA-2,
   * UA-9): AI apps opened from the start screen offers no such choice.
   */
  readonly siteOpen?: boolean;
};

/**
 * An app's status in words. One added with a key before AIA-19 connects as *Unlisted AI app*, so
 * its row can't say whether it's connected (#2653): it says to set it up with its own address,
 * shown in its row (#2665).
 */
const statusText = (app: AppStatus) =>
  app.addedWithKey
    ? t("aiApps.status.addedWithKey")
    : app.connected
      ? t("aiApps.status.connected")
      : app.claimed
        ? t("aiApps.status.idle")
        : t("aiApps.status.waiting");

/** Whether `value` is a kind of app that can be added: one of `AI_CLIENTS` (#980). */
const isKind = (value: string): value is AiClientId =>
  AI_CLIENTS.some((client) => client.id === value);

/**
 * A row of the pairing's list: what it is, its value and a button that copies it. The button is in
 * the `dd` with the value, as a list holds only terms and values; `contents` keeps both in the
 * list's grid columns.
 */
function CopyRow({
  label,
  value,
  copyLabel,
  copied,
  copyName,
  onCopy,
}: {
  readonly label: string;
  readonly value: string;
  /** What its button says at rest; `copied`, Copied in its place. */
  readonly copyLabel: string;
  readonly copied: boolean;
  /** The button's name, where its label alone would be another row's too: the label, and more. */
  readonly copyName?: string | undefined;
  readonly onCopy: () => void;
}) {
  return (
    <>
      <dt>{label}</dt>
      <dd className="contents">
        <code className="break-all font-mono select-text">{value}</code>
        <CopyButton
          variant="outline"
          size="sm"
          aria-label={copyName}
          copied={copied}
          label={copyLabel}
          copiedLabel={t("aiApps.added.copied")}
          onClick={onCopy}
        />
      </dd>
    </>
  );
}

/**
 * A setup's steps done by hand (#1245): each numbered, with the command it runs and a button that
 * copies it.
 */
function SetupSteps({
  shown,
  copied,
  onCopy,
}: {
  readonly shown: Shown;
  readonly copied: Copied | null;
  readonly onCopy: (what: Copied, text: string) => void;
}) {
  const setup = clientOf(shown.kind).setup;
  if (setup === undefined) return null;
  return (
    <>
      {/* The address the command holds, as a value too (#1624), for an app set up by hand. */}
      <AppAddress
        className="mt-2"
        address={shown.address}
        copied={copied === "address"}
        onCopy={(address) => onCopy("address", address)}
      />
      <h4 className="mt-2 text-sm font-medium">{setup.title()}</h4>
      <ol className="mt-1 flex list-decimal flex-col gap-3 pl-5 text-sm">
        {setup.steps(shown.address).map((step, index) => {
          const what: Copied = `step${index + 1}`;
          return (
            <li key={step.text}>
              {/* Its number shows only while the item stays a list item. */}
              <div className="flex flex-col gap-1.5">
                <span>{step.text}</span>
                {step.command === undefined ? null : (
                  <span className="flex items-center gap-2">
                    <code className="min-w-0 flex-1 break-all rounded-sm bg-muted px-1.5 py-1 font-mono text-xs">
                      {step.command.value}
                    </code>
                    <CopyButton
                      variant="outline"
                      size="sm"
                      copied={copied === what}
                      label={step.command.copyLabel}
                      copiedLabel={t("aiApps.added.copied")}
                      onClick={() => onCopy(what, step.command?.value ?? "")}
                    />
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/**
 * The address AI apps reach {appName} at (#1624), whenever it listens: to see and copy, for an app
 * set up by hand or one that stopped connecting. When it has changed, it says so here, beside the
 * new one.
 */
function AddressLine({
  address,
  moved,
  copied,
  onCopy,
}: {
  readonly address: string;
  readonly moved: boolean;
  readonly copied: boolean;
  readonly onCopy: () => void;
}) {
  return (
    <section aria-label={t("aiApps.address")} className="flex flex-col gap-1">
      {/* Its label above, so the address keeps its port on one line beside its button. */}
      <dl className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 text-sm">
        <dt className="col-span-2">{t("aiApps.address")}</dt>
        <dd className="contents">
          <code className="break-all font-mono select-text">{address}</code>
          <CopyButton
            variant="outline"
            size="sm"
            copied={copied}
            label={t("aiApps.address.copy")}
            copiedLabel={t("aiApps.added.copied")}
            onClick={onCopy}
          />
        </dd>
      </dl>
      {moved ? (
        <p className="text-sm">{t("aiApps.moved")}</p>
      ) : (
        <p className="text-sm text-muted-foreground">{t("aiApps.address.hint")}</p>
      )}
    </section>
  );
}

/**
 * An added app's own address, to copy: in its setup, and in its row (#2665), to give the app again
 * if it stops connecting or was added before AIA-19. In a row, where each app has one, its button is
 * named with its app `name` too (UI rules §8.3).
 */
function AppAddress({
  name,
  address,
  copied,
  onCopy,
  className,
}: {
  readonly name?: string;
  readonly address: string;
  readonly copied: boolean;
  readonly onCopy: (address: string) => void;
  readonly className?: string;
}) {
  return (
    <dl className={cn("grid grid-cols-[auto_1fr_auto] items-center gap-2 text-sm", className)}>
      <CopyRow
        label={t("aiApps.added.address")}
        value={address}
        copyLabel={t("aiApps.added.copyAddress")}
        copied={copied}
        copyName={name === undefined ? undefined : t("aiApps.row.copyAddress", { name })}
        onCopy={() => onCopy(address)}
      />
    </dl>
  );
}

/**
 * Where a just-paired app is (#1245): waiting for its first connection, as long as it takes;
 * connected; or connected before. Nothing once it's removed. Polled with the dialog's status.
 */
function ShownState({
  shown,
  app,
}: {
  readonly shown: Shown;
  /** The app as AI apps lists it now: none once it's removed. */
  readonly app: AppStatus | undefined;
}) {
  if (app === undefined) return null;
  const name = shown.name;
  const text = app.connected
    ? t("aiApps.shown.connected", { name })
    : app.claimed
      ? t("aiApps.shown.claimed", { name })
      : t("aiApps.shown.waiting", { name });
  return (
    <p role="status" className="mt-3 text-sm font-medium" data-state={stateOf(app)}>
      {text}
    </p>
  );
}

/** A just-paired app's state, for {@link ShownState}'s `data-state`. */
const stateOf = (app: AppStatus) =>
  app.connected ? "connected" : app.claimed ? "claimed" : "waiting";

/**
 * A just-paired app's setup, as its kind has it (#980): its steps, what to copy, its install and
 * what that came to, and what an app that doesn't check it's Webforge it talks to costs.
 */
function ShownSetup({
  shown,
  copied,
  installed,
  installing,
  onCopy,
  onInstall,
}: {
  readonly shown: Shown;
  readonly copied: Copied | null;
  readonly installed: McpInstallResult["status"] | null;
  /** Whether it's being installed now. */
  readonly installing: boolean;
  readonly onCopy: (what: Copied, text: string) => void;
  readonly onInstall: () => void;
}) {
  const slow = useShownAfterDelay(installing);
  const client = clientOf(shown.kind);
  const extra = client.copy;
  // The address, as a value of its own: the generic app's only; another copies what it makes of it.
  const what = extra?.value(shown.address) === shown.address ? "address" : "command";
  // An app that doesn't check it's Webforge it talks to sends to whatever answers at its address.
  const risk = client.verifiesServer ? null : (
    <p className="mt-2 text-sm">{t("aiApps.added.risk")}</p>
  );
  const note =
    client.note === undefined ? null : (
      <p className="mt-2 text-sm text-muted-foreground">{client.note()}</p>
    );
  if (client.setup !== undefined) {
    return (
      <>
        <SetupSteps shown={shown} copied={copied} onCopy={onCopy} />
        {note}
        {risk}
      </>
    );
  }
  return (
    <>
      {client.steps === undefined ? null : (
        <>
          <h4 className="mt-2 text-sm font-medium">{client.steps.title()}</h4>
          <ol className="list-decimal pl-5 text-sm">
            {client.steps.items().map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </>
      )}
      {extra === undefined ? null : (
        <dl className="mt-2 grid grid-cols-[auto_1fr_auto] items-center gap-2 text-sm">
          <CopyRow
            label={extra.label()}
            value={extra.value(shown.address)}
            copyLabel={extra.copyLabel()}
            copied={copied === what}
            onCopy={() => onCopy(what, extra.value(shown.address))}
          />
        </dl>
      )}
      {client.install === undefined ? null : (
        <>
          <BusyButton
            className="mt-2"
            variant="outline"
            busy={slow}
            unavailable={installing && reason("aiApps.added.installing")}
            onClick={onInstall}
          >
            {client.install.label()}
          </BusyButton>
          <p role="status" className={installed === null ? "text-sm" : "mt-2 text-sm"}>
            {installed === null ? null : client.install.said(installed, shown.name)}
          </p>
        </>
      )}
      {note}
      {risk}
    </>
  );
}

/**
 * AI apps (F-AI-1, 4.9): whether they may connect, the paired ones with whether each is connected
 * now, *Add AI app* and *Remove*. Each acts at once: removing an app cuts it off. No app has a key
 * (AIA-19): a new app's setup is shown until *Done*.
 */
export function AiAppsDialog({
  open,
  mcp,
  copyText,
  notify,
  onClose,
  siteOpen = false,
}: AiAppsDialogProps) {
  // Made once, with what the dialog is first drawn with (#2010): its area gives the same `mcp`, and
  // a `notify` and copies that call the same window's toasts and clipboard, each time it draws it.
  const [pairing] = useState(() =>
    createPairingState({ mcp, copyText, notify, changed: aiAppsChanged }),
  );
  const loaded = useStore(pairing.state, (state) => state.status);
  const moved = useStore(pairing.state, (state) => state.moved);
  const lost = useStore(pairing.state, (state) => state.lost);
  const adding = useStore(pairing.state, (state) => state.adding);
  const addError = useStore(pairing.state, (state) => state.addError);
  const shown = useStore(pairing.state, (state) => state.shown);
  const copied = useStore(pairing.state, (state) => state.copied);
  const removing = useStore(pairing.state, (state) => state.removing);
  const installed = useStore(pairing.state, (state) => state.installed);
  const installing = useStore(pairing.state, (state) => state.installing);
  const isAdding = useStore(pairing.state, (state) => state.pairing);
  const slowToAdd = useShownAfterDelay(isAdding);
  const copiedLine = useStore(pairing.state, (state) => state.copiedLine);
  const notListening = useStore(pairing.state, cannotListen);
  const whichId = useId();

  // Opened: read and polled while open, with no *moved* note from last time from its first frame
  // (#990), so before it's painted. Closed (or gone while open): the title bar's sign shows what
  // changed here at once (#1615).
  useLayoutEffect(() => {
    if (!open) return undefined;
    pairing.open();
    return pairing.close;
  }, [open, pairing]);
  useEffect(() => pairing.dispose, [pairing]);

  const status = loadedOr<McpStatus | null>(loaded, null);
  const shownApp = shownAppIn(loaded, shown);
  const enabled = status?.enabled ?? false;
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      {/* `sm:`, as the primitive's own width is, so this one wins from 640 px (#1455). */}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("aiApps.title")}</DialogTitle>
          <DialogDescription>{t("aiApps.description")}</DialogDescription>
        </DialogHeader>
        {/* Where what an app reads goes, before any app is added and after (#1747, UR-7). */}
        <div className="flex flex-col gap-2 text-sm">
          <p className="m-0">{t("aiApps.sent")}</p>
          <p className="m-0">{t("aiApps.people")}</p>
          {/* No key (AIA-19): what any program on the computer can do, before it's turned on. */}
          <p className="m-0">{t("aiApps.anyProgram")}</p>
        </div>
        <Loading busy={loaded.status === "loading"}>{t("aiApps.reading")}</Loading>
        {loaded.status === "failed" ? (
          <UnreadLine message={t("aiApps.unread")} onReadAgain={pairing.readAgain} />
        ) : null}
        {status === null ? null : (
          <div className="flex flex-col gap-4">
            {lost ? <ErrorText role="alert" message={t("aiApps.lost")} /> : null}
            <Check
              label={t("aiApps.enabled")}
              hint={t("aiApps.enabledHint")}
              checked={enabled}
              onChange={pairing.setEnabled}
            />
            {/* On: where apps reach it, or, with no address, that nothing can (#1624). */}
            {!enabled ? (
              moved ? (
                <p className="text-sm">{t("aiApps.moved")}</p>
              ) : null
            ) : status.address !== null ? (
              <AddressLine
                address={status.address}
                moved={moved}
                copied={copiedLine === status.address}
                onCopy={() => pairing.copyLine(status.address ?? "")}
              />
            ) : !notListening ? null : (
              <p role="alert" className="text-sm">
                {t("aiApps.notListening")}
              </p>
            )}
            {shown !== null ? (
              <section aria-label={t("aiApps.added.title", { name: shown.name })}>
                <h3 className="font-medium">{t("aiApps.added.title", { name: shown.name })}</h3>
                <ShownSetup
                  shown={shown}
                  copied={copied}
                  installed={installed}
                  installing={installing === shown.id}
                  onCopy={pairing.copy}
                  onInstall={() => pairing.install(shown.id)}
                />
                <ShownState shown={shown} app={shownApp} />
                <Button className="mt-2 block" onClick={pairing.done}>
                  {t("aiApps.added.done")}
                </Button>
              </section>
            ) : adding !== null ? (
              // A form, so Enter in its name adds the app, as its primary does (#1744).
              <form
                aria-label={t("aiApps.add")}
                className="flex flex-col gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  pairing.add();
                }}
              >
                {/* A name of the person's own: Esc, and closing the window, ask first (#3244). */}
                <UnsavedChanges
                  changed={!["", clientOf(adding.kind).defaultName()].includes(adding.name.trim())}
                />
                <p id={whichId} className="text-sm font-medium">
                  {t("aiApps.add.which")}
                </p>
                <ToggleGroup
                  type="single"
                  aria-labelledby={whichId}
                  className="grid w-full grid-cols-2"
                  value={adding.kind}
                  onValueChange={(next) => {
                    if (isKind(next)) pairing.choose(next);
                  }}
                >
                  {AI_CLIENTS.map((client) => (
                    <ToggleGroupItem key={client.id} value={client.id}>
                      {client.label()}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <p className="text-sm text-muted-foreground">{clientOf(adding.kind).hint()}</p>
                <TextInput
                  label={t("aiApps.add.name")}
                  hint={t("aiApps.add.nameHint")}
                  value={adding.name}
                  maxLength={AI_APP_NAME_MAX}
                  onChange={pairing.rename}
                />
                <ErrorText role="alert" message={addError} />
                <p className="text-sm">{t("aiApps.add.shared")}</p>
                {/* As a dialog's footer has them (#1444): Cancel, then Add, at the right. */}
                <div className="flex justify-end gap-2">
                  <DialogCancel onClick={pairing.cancelAdd}>{t("aiApps.cancel")}</DialogCancel>
                  <BusyButton
                    type="submit"
                    busy={slowToAdd}
                    unavailable={isAdding && reason("aiApps.add.adding")}
                  >
                    {t("aiApps.add.confirm")}
                  </BusyButton>
                </div>
              </form>
            ) : null}
            <section aria-label={t("aiApps.list")}>
              {/* Lost, not never added: said above, with what to do. */}
              {status.apps.length === 0 && lost ? null : status.apps.length === 0 ? (
                <EmptyState>{t(enabled ? "aiApps.none" : "aiApps.none.off")}</EmptyState>
              ) : (
                <ul className="flex flex-col gap-1">
                  {status.apps.map((app) => (
                    <li key={app.id} className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        {/* A long name wraps, in the row and its button, rather than pushing the
                            dialog wider than the window (#2665). */}
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          <span className="font-medium">{app.name}</span>{" "}
                          <span className="text-sm text-muted-foreground">{statusText(app)}</span>
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          wrap
                          className="max-w-1/2 text-right"
                          onClick={() => pairing.askRemove(app)}
                        >
                          {t("aiApps.remove", { name: app.name })}
                        </Button>
                      </div>
                      {/* Its own address, for one that connects directly while it listens
                          (#2665); not while its setup above shows the same. */}
                      {app.address === null || shown?.id === app.id ? null : (
                        <AppAddress
                          name={app.name}
                          address={app.address}
                          copied={copiedLine === app.address}
                          onCopy={pairing.copyLine}
                        />
                      )}
                      {/* On until it's unticked, for the open site (UA-9): it follows main's
                          answer, so a tick that isn't saved leaves it as it was. */}
                      {siteOpen ? (
                        <Checkbox
                          label={t("aiApps.unasked.label")}
                          // Named with its app: each app's row has one (axe: a name is unique).
                          aria-label={t("aiApps.unasked.for", { name: app.name })}
                          checked={app.unasked}
                          onChange={(event) => pairing.setUnasked(app, event.currentTarget.checked)}
                        />
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
        {/* At the bottom right (#1444): Add AI App while nothing is being added, then Close. */}
        <DialogFooter>
          {status === null || shown !== null || adding !== null ? null : (
            // Off until AI apps may connect, saying so to the keyboard too (#1451).
            <Button
              variant="outline"
              unavailable={!enabled && reason("aiApps.add.off")}
              onClick={() => pairing.choose(DEFAULT_CLIENT)}
            >
              {t("aiApps.add")}
            </Button>
          )}
          <DialogCloseButton />
        </DialogFooter>
      </DialogContent>
      <ConfirmDialog
        open={removing !== null}
        title={t("aiApps.removeTitle", { name: removing?.name ?? "" })}
        description={t("aiApps.removeDescription", { name: removing?.name ?? "" })}
        confirm={t("aiApps.removeConfirm")}
        cancel={t("aiApps.cancel")}
        // Outside Undo: the app is cut off, and its pairing gone for good. Red (#1445).
        destructive
        onConfirm={pairing.remove}
        onCancel={pairing.cancelRemove}
      />
    </Dialog>
  );
}
