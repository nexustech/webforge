import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Check,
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
  TextInput,
  ToggleGroup,
  ToggleGroupItem,
} from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import { useEffect, useId, useRef, useState } from "react";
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
  UNCLAIMED_KEY_MS,
} from "../../shared/ipc/mcp.js";
import { type ShellKind, shellOf } from "../../shared/mcp-setup.js";
import { reportFailure } from "../log.js";
import { aiAppsChanged } from "./ai-apps-changed.js";
import { UnaskedChoice } from "./UnaskedChoice.js";

/** How often the dialog asks for the apps' status while open, so *Connected* follows them. */
export const STATUS_EVERY_MS = 2_000;

/**
 * How many statuses in a row, on with no address, before the dialog says nothing can connect: at
 * launch {appName} turns AI apps on without waiting, so the first may come while it's still
 * opening its port. One that a turning on answers counts as all of them: it has finished trying.
 */
const NO_ADDRESS_POLLS = 2;

export type AiAppsDialogProps = {
  readonly open: boolean;
  readonly mcp: McpApi;
  /** Copies text, as the window's clipboard does. */
  readonly copyText: (text: string) => Promise<unknown>;
  /** Copies the key: out of clipboard history, and cleared from the clipboard in a minute. */
  readonly copySecret: (secret: string) => Promise<unknown>;
  /** Says what went wrong, in the window's toasts. */
  readonly notify: (message: string) => void;
  readonly onClose: () => void;
  /** The shell of this computer's terminals, for the commands it shows (#1245); from the browser. */
  readonly shell?: ShellKind;
  /** The time now, in ms; injectable for tests and stories. */
  readonly now?: () => number;
  /**
   * Whether a site is open in this window, which an app can be let work without asking on (5.35,
   * UA-2): AI apps opened from the start screen offers no such choice.
   */
  readonly siteOpen?: boolean;
};

type AppStatus = McpStatus["apps"][number];

/** An app's status in words. */
const statusText = (app: AppStatus) =>
  app.connected
    ? t("aiApps.status.connected")
    : app.claimed
      ? t("aiApps.status.idle")
      : t("aiApps.status.waiting");

/** Which kind of app is added: one of `AI_CLIENTS` (#980), each with its own setup. */
type Kind = AiClientId;

const isKind = (value: string): value is Kind => AI_CLIENTS.some((client) => client.id === value);

/** An app being added: its kind, and the name typed so far. */
type Adding = { readonly kind: Kind; readonly name: string };

/** A pairing just made: shown once, then gone. */
type Shown = {
  readonly id: string;
  readonly kind: Kind;
  readonly name: string;
  readonly key: string;
  readonly address: string;
  /** When it was paired, in ms: its key works for {@link UNCLAIMED_KEY_MS} from then, unused. */
  readonly pairedAt: number;
};

/** What a button copied: the key, the address, a command, or a setup step's command by its number. */
type Copied = "key" | "address" | "command" | `step${number}`;

/** `ms` as minutes and seconds, as a countdown shows it: "4:05". */
const minutesAndSeconds = (ms: number) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/**
 * A row of the pairing's list: what it is, its value and a button that copies it. The button is in
 * the `dd` with the value, as a list holds only terms and values; `contents` keeps both in the
 * list's grid columns.
 */
function CopyRow({
  label,
  value,
  copyLabel,
  onCopy,
}: {
  readonly label: string;
  readonly value: string;
  readonly copyLabel: string;
  readonly onCopy: () => void;
}) {
  return (
    <>
      <dt>{label}</dt>
      <dd className="contents">
        <code className="break-all font-mono select-text">{value}</code>
        <Button variant="outline" size="sm" onClick={onCopy}>
          {copyLabel}
        </Button>
      </dd>
    </>
  );
}

/**
 * A setup's steps done by hand (#1245): each numbered, with the command it runs and a button that
 * copies it, and the key's own button where it's pasted.
 */
function SetupSteps({
  shown,
  shell,
  copied,
  onCopy,
}: {
  readonly shown: Shown;
  readonly shell: ShellKind;
  readonly copied: Copied | null;
  readonly onCopy: (what: Copied, text: string) => void;
}) {
  const setup = clientOf(shown.kind).setup;
  if (setup === undefined) return null;
  return (
    <>
      {/* The address the command holds, as a value too (#1624), for an app set up by hand. */}
      <dl className="mt-2 grid grid-cols-[auto_1fr_auto] items-center gap-2 text-sm">
        <CopyRow
          label={t("aiApps.key.address")}
          value={shown.address}
          copyLabel={copied === "address" ? t("aiApps.key.copied") : t("aiApps.key.copyAddress")}
          onCopy={() => onCopy("address", shown.address)}
        />
      </dl>
      <h4 className="mt-2 text-sm font-medium">{setup.title()}</h4>
      <ol className="mt-1 flex list-decimal flex-col gap-3 pl-5 text-sm">
        {setup.steps(shown.address, shell).map((step, index) => {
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
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onCopy(what, step.command?.value ?? "")}
                    >
                      {copied === what ? t("aiApps.key.copied") : step.command.copyLabel}
                    </Button>
                  </span>
                )}
                {step.key === true ? (
                  <span className="flex items-center gap-2">
                    <code className="min-w-0 flex-1 break-all font-mono text-xs">{shown.key}</code>
                    <Button variant="outline" size="sm" onClick={() => onCopy("key", shown.key)}>
                      {copied === "key" ? t("aiApps.key.copied") : t("aiApps.key.copyKey")}
                    </Button>
                  </span>
                ) : null}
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
 * new one. The address holds no key.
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
          <Button variant="outline" size="sm" onClick={onCopy}>
            {copied ? t("aiApps.key.copied") : t("aiApps.key.copyAddress")}
          </Button>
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
 * Where a just-paired app is (#1245): waiting for it to use its key, with the time the key has
 * left; using it, connected; or gone, its key run out unused. Polled with the dialog's status.
 */
function ShownState({
  shown,
  app,
  now,
}: {
  readonly shown: Shown;
  /** The app as AI apps lists it now: none once it's removed. */
  readonly app: AppStatus | undefined;
  readonly now: number;
}) {
  const name = shown.name;
  const text =
    app === undefined
      ? t("aiApps.shown.expired", { name })
      : app.connected
        ? t("aiApps.shown.connected", { name })
        : app.claimed
          ? t("aiApps.shown.used", { name })
          : t("aiApps.shown.waiting", {
              name,
              time: minutesAndSeconds(shown.pairedAt + UNCLAIMED_KEY_MS - now),
            });
  return (
    <p role="status" className="mt-3 text-sm font-medium" data-state={stateOf(app)}>
      {text}
    </p>
  );
}

/** A just-paired app's state, for {@link ShownState}'s `data-state`. */
const stateOf = (app: AppStatus | undefined) =>
  app === undefined ? "expired" : app.connected ? "connected" : app.claimed ? "used" : "waiting";

/**
 * A just-paired app's setup, as its kind has it (#980): its steps, what to copy, its install and
 * what that came to, or where the key goes and what an app that doesn't check costs.
 */
function ShownSetup({
  shown,
  shell,
  copied,
  installed,
  onCopy,
  onInstall,
}: {
  readonly shown: Shown;
  readonly shell: ShellKind;
  readonly copied: Copied | null;
  readonly installed: McpInstallResult["status"] | null;
  readonly onCopy: (what: Copied, text: string) => void;
  readonly onInstall: () => void;
}) {
  const client = clientOf(shown.kind);
  const extra = client.copy;
  // The address, as a value of its own: the generic app's only; another copies what it makes of it.
  const what = extra?.value(shown.address) === shown.address ? "address" : "command";
  if (client.setup !== undefined) {
    return (
      <>
        <SetupSteps shown={shown} shell={shell} copied={copied} onCopy={onCopy} />
        {/* Empty, it takes no room. */}
        <p role="status" className={copied === "key" ? "mt-2 text-sm" : "text-sm"}>
          {copied === "key" ? t("aiApps.key.cleared") : null}
        </p>
        {client.note === undefined ? null : (
          <p className="mt-2 text-sm text-muted-foreground">{client.note()}</p>
        )}
        {client.verifiesServer ? null : <p className="mt-2 text-sm">{t("aiApps.key.risk")}</p>}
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
      <dl className="mt-2 grid grid-cols-[auto_1fr_auto] items-center gap-2 text-sm">
        {extra === undefined ? null : (
          <CopyRow
            label={extra.label()}
            value={extra.value(shown.address)}
            copyLabel={copied === what ? t("aiApps.key.copied") : extra.copyLabel()}
            onCopy={() => onCopy(what, extra.value(shown.address))}
          />
        )}
        <CopyRow
          label={t("aiApps.key.key")}
          value={shown.key}
          copyLabel={copied === "key" ? t("aiApps.key.copied") : t("aiApps.key.copyKey")}
          onCopy={() => onCopy("key", shown.key)}
        />
      </dl>
      {/* Empty, it takes no room: the screenshots of a key not yet copied stay as they were. */}
      <p role="status" className={copied === "key" ? "mt-2 text-sm" : "text-sm"}>
        {copied === "key" ? t("aiApps.key.cleared") : null}
      </p>
      {client.install === undefined ? null : (
        <>
          <Button className="mt-2" variant="outline" onClick={onInstall}>
            {client.install.label()}
          </Button>
          <p role="status" className={installed === null ? "text-sm" : "mt-2 text-sm"}>
            {installed === null ? null : client.install.said(installed, shown.name)}
          </p>
        </>
      )}
      {client.note === undefined ? null : (
        <p className="mt-2 text-sm text-muted-foreground">{client.note()}</p>
      )}
      {/* An app that doesn't check it's Webforge it talks to sends its key to whatever answers. */}
      {client.verifiesServer ? null : <p className="mt-2 text-sm">{t("aiApps.key.risk")}</p>}
    </>
  );
}

/**
 * AI apps (F-AI-1, 4.9): whether they may connect, the paired ones with whether each is connected
 * now, *Add AI app* and *Remove*. Each acts at once: removing an app cuts it off. A new app's key
 * is shown once, to copy into the app, and never again.
 */
export function AiAppsDialog({
  open,
  mcp,
  copyText,
  copySecret,
  notify,
  onClose,
  shell = shellOf(navigator.userAgent),
  now: clock = Date.now,
  siteOpen = false,
}: AiAppsDialogProps) {
  const [status, setStatus] = useState<McpStatus | null>(null);
  // Shown for as long as the dialog stays open, though main forgets it once it's been seen (S27).
  const [moved, setMoved] = useState(false);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [addError, setAddError] = useState<string | undefined>(undefined);
  const [shown, setShown] = useState<Shown | null>(null);
  const [copied, setCopied] = useState<Copied | null>(null);
  // The time now, ticking each second while a new app's key waits, for its countdown (#1245).
  const [now, setNow] = useState(clock);
  const [removing, setRemoving] = useState<AppStatus | null>(null);
  const [installed, setInstalled] = useState<McpInstallResult["status"] | null>(null);
  // The address under the switch last copied (#1624): apart from a new app's panel, so copying it
  // leaves the key's state alone, and a new address isn't shown as copied.
  const [copiedLine, setCopiedLine] = useState<string | null>(null);
  // How many turnings on or off main hasn't answered yet: a status polled meanwhile may have no
  // address yet, so nothing says it can't listen until each has (a quick off and on again too).
  const [switching, setSwitching] = useState(0);
  // Statuses in a row that were on with no address (see {@link NO_ADDRESS_POLLS}).
  const [withoutAddress, setWithoutAddress] = useState(0);
  const whichId = useId();
  // Opened again: no *moved* note from last time, from its first frame (#990).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setMoved(false);
      setCopiedLine(null);
      setWithoutAddress(0);
    }
  }

  useEffect(() => {
    if (!open) return;
    let live = true;
    const refresh = () => {
      mcp.status().then(
        (next: McpStatus | undefined) => {
          if (!live) return;
          setStatus(next ?? null);
          setWithoutAddress((count) =>
            next?.enabled === true && next.address === null ? count + 1 : 0,
          );
          if (next?.moved === true) {
            setMoved(true);
            void mcp
              .seenMoved()
              .catch((error: unknown) => reportFailure("aiApps.seenMoved", error));
          }
        },
        () => {
          if (live) notify(t("aiApps.failed"));
        },
      );
    };
    refresh();
    const timer = setInterval(refresh, STATUS_EVERY_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [open, mcp, notify]);
  // Closed (or gone while open): the title bar's sign shows what changed here at once (#1615).
  // Only on `open`, so a new `notify` or `mcp` while it's open doesn't send it.
  useEffect(() => {
    if (!open) return undefined;
    return aiAppsChanged;
  }, [open]);

  // The shown app as AI apps lists it now: none once its key ran out unused, or it was removed.
  const shownApp = shown === null ? undefined : status?.apps.find((app) => app.id === shown.id);
  const waiting = shownApp !== undefined && !shownApp.claimed;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setNow(clock()), 1_000);
    return () => clearInterval(timer);
  }, [waiting, clock]);

  const act = (work: Promise<McpStatus>) => work.then(setStatus, () => notify(t("aiApps.failed")));

  // An add under way, which another (Enter held down in the name, or Add pressed twice) leaves be:
  // each would pair another app with a key of its own (#1744).
  const addInFlight = useRef(false);
  const add = async () => {
    if (adding === null || addInFlight.current) return;
    addInFlight.current = true;
    const result = await mcp
      .add(adding.name, adding.kind)
      .catch(() => null)
      .finally(() => {
        addInFlight.current = false;
      });
    if (result === null) return notify(t("aiApps.failed"));
    if (result.status !== "paired") return setAddError(t(`aiApps.add.failed.${result.status}`));
    setAdding(null);
    setAddError(undefined);
    const pairedAt = clock();
    setNow(pairedAt);
    setShown({
      id: result.app.id,
      kind: adding.kind,
      name: result.app.name,
      key: result.key,
      address: result.address,
      pairedAt,
    });
    await act(mcp.status());
  };

  const copy = (what: Copied, text: string) => {
    const copying = what === "key" ? copySecret(text) : copyText(text);
    void copying.then(
      () => setCopied(what),
      () => notify(t("aiApps.failed")),
    );
  };

  const copyLine = (address: string) => {
    void copyText(address).then(
      () => setCopiedLine(address),
      () => notify(t("aiApps.failed")),
    );
  };

  /**
   * Switches the kind of app being added, offering its name for it: a name the person typed stays,
   * and one offered for another kind is replaced.
   */
  const choose = (kind: Kind) => {
    setAdding((current) => {
      const name = current?.name ?? "";
      const offered = name === "" || AI_CLIENTS.some((each) => each.defaultName() === name);
      return { kind, name: offered ? clientOf(kind).defaultName() : name };
    });
    setAddError(undefined);
  };

  const install = (id: string) => {
    void mcp.install(id).then(
      (result: McpInstallResult | undefined) => setInstalled(result?.status ?? "failed"),
      () => setInstalled("failed"),
    );
  };

  const closeShown = () => {
    // The key goes with the dialog's state: it is never shown again.
    setShown(null);
    setCopied(null);
    setInstalled(null);
  };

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
        </div>
        {status === null ? null : (
          <div className="flex flex-col gap-4">
            <Check
              label={t("aiApps.enabled")}
              hint={t("aiApps.enabledHint")}
              checked={enabled}
              onChange={(checked) => {
                setSwitching((count) => count + 1);
                void act(
                  mcp.setEnabled(checked).then((next) => {
                    // Answered with no address: the port couldn't be had, nothing to wait for.
                    setWithoutAddress(next.enabled && next.address === null ? NO_ADDRESS_POLLS : 0);
                    return next;
                  }),
                ).finally(() => setSwitching((count) => count - 1));
              }}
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
                onCopy={() => copyLine(status.address ?? "")}
              />
            ) : switching > 0 || withoutAddress < NO_ADDRESS_POLLS ? null : (
              <p role="alert" className="text-sm">
                {t("aiApps.notListening")}
              </p>
            )}
            {shown !== null ? (
              <section aria-label={t("aiApps.key.title", { name: shown.name })}>
                <h3 className="font-medium">{t("aiApps.key.title", { name: shown.name })}</h3>
                <p className="text-sm">{t("aiApps.key.once", { name: shown.name })}</p>
                <ShownSetup
                  shown={shown}
                  shell={shell}
                  copied={copied}
                  installed={installed}
                  onCopy={copy}
                  onInstall={() => install(shown.id)}
                />
                <ShownState shown={shown} app={shownApp} now={now} />
                <Button className="mt-2 block" onClick={closeShown}>
                  {t("aiApps.key.done")}
                </Button>
              </section>
            ) : adding !== null ? (
              // A form, so Enter in its name adds the app, as its primary does (#1744).
              <form
                aria-label={t("aiApps.add")}
                className="flex flex-col gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void add();
                }}
              >
                <p id={whichId} className="text-sm font-medium">
                  {t("aiApps.add.which")}
                </p>
                <ToggleGroup
                  type="single"
                  aria-labelledby={whichId}
                  className="grid w-full grid-cols-2"
                  value={adding.kind}
                  onValueChange={(next) => {
                    if (isKind(next)) choose(next);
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
                  onChange={(name) => {
                    setAdding({ kind: adding.kind, name });
                    setAddError(undefined);
                  }}
                />
                <ErrorText message={addError} />
                <p className="text-sm">{t("aiApps.add.shared")}</p>
                {/* As a dialog's footer has them (#1444): Cancel, then Add, at the right. */}
                <div className="flex justify-end gap-2">
                  <DialogCancel onClick={() => setAdding(null)}>{t("aiApps.cancel")}</DialogCancel>
                  <Button type="submit">{t("aiApps.add.confirm")}</Button>
                </div>
              </form>
            ) : null}
            <section aria-label={t("aiApps.list")}>
              {status.apps.length === 0 ? (
                <EmptyState>{t(enabled ? "aiApps.none" : "aiApps.none.off")}</EmptyState>
              ) : (
                <ul className="flex flex-col gap-1">
                  {status.apps.map((app) => (
                    <li key={app.id} className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <span>
                          <span className="font-medium">{app.name}</span>{" "}
                          <span className="text-sm text-muted-foreground">{statusText(app)}</span>
                        </span>
                        <Button variant="outline" size="sm" onClick={() => setRemoving(app)}>
                          {t("aiApps.remove", { name: app.name })}
                        </Button>
                      </div>
                      {siteOpen ? (
                        <UnaskedChoice
                          name={app.name}
                          until={app.unaskedUntil}
                          now={clock()}
                          onChange={(minutes) => void act(mcp.setUnasked(app.id, minutes))}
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
              unavailable={!enabled}
              tooltip={enabled ? undefined : reason("aiApps.add.off")}
              onClick={() => choose(DEFAULT_CLIENT)}
            >
              {t("aiApps.add")}
            </Button>
          )}
          <DialogCloseButton />
        </DialogFooter>
      </DialogContent>
      <AlertDialog
        open={removing !== null}
        onOpenChange={(next) => (next ? undefined : setRemoving(null))}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("aiApps.removeTitle", { name: removing?.name ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("aiApps.removeDescription", { name: removing?.name ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("aiApps.cancel")}</AlertDialogCancel>
            {/* Outside Undo: the app is cut off, and its key gone for good. Red (#1445). */}
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (removing !== null) void act(mcp.remove(removing.id));
                setRemoving(null);
              }}
            >
              {t("aiApps.removeConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
