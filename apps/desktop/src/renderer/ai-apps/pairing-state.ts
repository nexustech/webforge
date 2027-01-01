import { t } from "@webforge/i18n";
import { createStore, type StoreApi } from "zustand/vanilla";
import { AI_CLIENTS, type AiClientId, clientOf } from "../../shared/ai-clients/index.js";
import type { McpApi, McpInstallResult, McpStatus } from "../../shared/ipc/mcp.js";
import { createGenerations, type StoreChange } from "../editor/generations.js";
import type { Loaded } from "../editor/loaded.js";
import { reportFailure } from "../log.js";
import { setUnasked } from "./unasked.js";

/** How often the dialog asks for the apps' status while open, so *Connected* follows them. */
export const STATUS_EVERY_MS = 2_000;

/**
 * How many statuses in a row, on with no address, before the dialog says nothing can connect: at
 * launch {appName} turns AI apps on without waiting, so the first may come while it's still
 * opening its port. One that a turning on answers counts as all of them: it has finished trying.
 */
const NO_ADDRESS_POLLS = 2;

/** A paired app, as AI apps lists it. */
export type AppStatus = McpStatus["apps"][number];

/** An app being added: its kind, and the name typed so far. */
type Adding = { readonly kind: AiClientId; readonly name: string };

/** A pairing just made, with its setup, until *Done*. */
export type Shown = {
  readonly id: string;
  readonly kind: AiClientId;
  readonly name: string;
  /** Where it connects: its own address, for one that connects directly (AIA-19). */
  readonly address: string;
};

/** What a button copied: the address, a command, or a setup step's command by its number. */
export type Copied = "address" | "command" | `step${number}`;

/** What the AI Apps dialog shows (see {@link createPairingState}). */
type PairingState = {
  /**
   * AI apps as main last said they are: loading until the first answer, failed when that couldn't
   * be had. A later read that fails keeps the last one, as the dialog went on drawing it; one that
   * answers nothing (only a test's or a story's main can) is failed, and the dialog draws nothing.
   * Kept while the dialog is closed, so it opens on what it last showed, and read again at once.
   */
  readonly status: Loaded<McpStatus>;
  /** The address moved (S27): said for as long as the dialog stays open, though main forgets it. */
  readonly moved: boolean;
  /** The list of apps was lost (#3165): said as `moved` is, for as long as the dialog stays open. */
  readonly lost: boolean;
  /** The app being added, while its form shows. */
  readonly adding: Adding | null;
  /** Why the app being added wasn't, said by its name. */
  readonly addError: string | undefined;
  /** Whether main is adding it: its Add waits (#3162). */
  readonly pairing: boolean;
  /** A pairing just made, with its setup, until *Done*. */
  readonly shown: Shown | null;
  /** What a button of the shown pairing copied last. */
  readonly copied: Copied | null;
  /** The app the removal question asks about, while it asks. */
  readonly removing: AppStatus | null;
  /** What installing the shown app came to. */
  readonly installed: McpInstallResult["status"] | null;
  /** The app being installed, until main answers: its Install waits (#3162). */
  readonly installing: string | null;
  /**
   * The address under the switch last copied (#1624): apart from a new app's panel, so copying it
   * leaves the panel's state alone, and a new address isn't shown as copied.
   */
  readonly copiedLine: string | null;
  /**
   * How many turnings on or off main hasn't answered yet: a status polled meanwhile may have no
   * address yet, so nothing says it can't listen until each has (a quick off and on again too).
   */
  readonly switching: number;
  /** Statuses in a row that were on with no address (see {@link NO_ADDRESS_POLLS}). */
  readonly withoutAddress: number;
};

/** What the pairing state works with: main's AI apps, the clipboard, and what the window hears. */
type PairingStateDeps = {
  readonly mcp: McpApi;
  /** Copies text, as the window's clipboard does. */
  readonly copyText: (text: string) => Promise<unknown>;
  /** Says what went wrong, in the window's toasts. */
  readonly notify: (message: string) => void;
  /** Says AI apps may have changed (#1615), as the dialog closes after being open. */
  readonly changed: () => void;
};

/** The AI Apps dialog's state (see {@link createPairingState}). */
type PairingStateApi = {
  readonly state: StoreApi<PairingState>;
  /**
   * The dialog opened: no *moved* or *lost* note, copied address or count of statuses without one from last
   * time; the status read at once, then every {@link STATUS_EVERY_MS}.
   */
  open(): void;
  /** The dialog closed: the polling stops, a read under way changes nothing, and `changed` is said. */
  close(): void;
  /** Reads the status at once, after a read that failed with none yet (#3162). */
  readAgain(): void;
  /** Turns AI apps on or off at once. */
  setEnabled(enabled: boolean): void;
  /**
   * Lets `app` work without asking on the open site, until it's unticked, or no longer (UA-9). One
   * that isn't saved says so, and changes nothing.
   */
  setUnasked(app: AppStatus, on: boolean): void;
  /**
   * Starts adding an app of `kind`, or switches the one being added to it, offering its name: a
   * name the person typed stays, and one offered for another kind is replaced.
   */
  choose(kind: AiClientId): void;
  /** The name typed for the app being added. */
  rename(name: string): void;
  /** Adds nothing: the form goes. */
  cancelAdd(): void;
  /**
   * Pairs the app being added: one at a time, so another (Enter held down in the name, or Add
   * pressed twice) leaves it be, as each would pair another app (#1744).
   */
  add(): void;
  /** Copies `text` for the shown pairing's `what`. */
  copy(what: Copied, text: string): void;
  /** Copies the address under the switch. */
  copyLine(address: string): void;
  /** Installs the server in app `id`, as its kind does (#980). */
  install(id: string): void;
  /** *Done*: the new app's setup goes. */
  done(): void;
  /** Asks whether to remove `app`. */
  askRemove(app: AppStatus): void;
  /** Asks no more: the question was cancelled. */
  cancelRemove(): void;
  /** Removes the app the question asked about, cutting it off. */
  remove(): void;
  /** The dialog has gone: every timer stops, and nothing under way sets anything. */
  dispose(): void;
};

type Change = StoreChange<PairingState>;

/** The shown pairing's app as `status` lists it now: none once it was removed. */
export const shownAppIn = (
  status: Loaded<McpStatus>,
  shown: Shown | null,
): AppStatus | undefined =>
  shown === null || status.status !== "ready"
    ? undefined
    : status.value.apps.find((app) => app.id === shown.id);

/**
 * Whether to say nothing can connect (#1624): on with no address, every turning on or off answered,
 * and {@link NO_ADDRESS_POLLS} statuses in a row without one, so not while it's still starting.
 */
export const cannotListen = ({ status, switching, withoutAddress }: PairingState): boolean =>
  status.status === "ready" &&
  status.value.enabled &&
  status.value.address === null &&
  switching === 0 &&
  withoutAddress >= NO_ADDRESS_POLLS;

/**
 * What the AI Apps dialog does, apart from what draws it (#2010): the status, read as it opens and
 * polled while it's open; an app's addition, one at a time, with why one wasn't added; the pairing
 * just made, with its setup; what was copied; installing; removing,
 * after asking; and turning AI apps on and off, with whether it can listen. Its shape follows
 * `createPublishController`'s (`publish/publish-controller.ts`).
 */
export function createPairingState(deps: PairingStateDeps): PairingStateApi {
  const { mcp, copyText, notify, changed } = deps;
  const state = createStore<PairingState>(() => ({
    status: { status: "loading" },
    moved: false,
    lost: false,
    adding: null,
    addError: undefined,
    pairing: false,
    shown: null,
    copied: null,
    removing: null,
    installed: null,
    installing: null,
    copiedLine: null,
    switching: 0,
    withoutAddress: 0,
  }));

  // Ended by `dispose`: what was started before it sets nothing after.
  const lifetime = createGenerations(state);
  /** Sets state for what starts now, until `dispose`. */
  const setter = lifetime.setter;
  const failed = () => notify(t("aiApps.failed"));
  /**
   * Whether the status reads have failed since the dialog opened or main last answered with one
   * (#2502): a run of failures is said and logged once, not at every poll.
   */
  let failing = false;
  /** Takes the status a change answers with, or says it failed. */
  const act = (set: (change: Change) => void, work: Promise<McpStatus>) =>
    work.then(
      (next) => {
        failing = false;
        set({ status: { status: "ready", value: next } });
      },
      () => failed(),
    );

  // Whether the dialog is open, and its openings: a read sets state only in the opening it was made
  // in, as opening and closing each end one.
  let isOpen = false;
  const openings = createGenerations(state);
  let poll: ReturnType<typeof setInterval> | undefined;
  const refresh = () => {
    const set = openings.setter();
    mcp.status().then(
      // Typed as never missing, but a test's or a story's main may answer nothing.
      (next: McpStatus | undefined) => {
        if (!set.live()) return;
        failing = false;
        set(({ withoutAddress }) => ({
          status: next === undefined ? { status: "failed" } : { status: "ready", value: next },
          withoutAddress: next?.enabled === true && next.address === null ? withoutAddress + 1 : 0,
        }));
        for (const what of ["moved", "lost"] as const) {
          if (next?.[what] !== true) continue;
          set({ [what]: true });
          // silent: it was shown; at worst the notice comes again next time.
          void mcp.seen(what).catch((error: unknown) => reportFailure("aiApps.seen", error));
        }
      },
      (error: unknown) => {
        if (!set.live()) return;
        set(({ status }) => ({
          status: status.status === "ready" ? status : { status: "failed" },
        }));
        // Said once a run: every STATUS_EVERY_MS would toast and log it again (#2502).
        if (failing) return;
        failing = true;
        // said: aiApps.failed, aiApps.unread
        reportFailure("aiApps.status", error);
        // With none yet, the dialog says it in the apps' place.
        if (state.getState().status.status === "ready") failed();
      },
    );
  };
  const stopPolling = () => {
    clearInterval(poll);
    poll = undefined;
    openings.end();
  };

  /** A copy that failed: nothing to do with AI apps, so not in their words (#3162). */
  const notCopied = () => notify(t("site.clipboard.copyFailed"));

  const api: PairingStateApi = {
    state,
    open() {
      if (isOpen) return;
      isOpen = true;
      openings.end();
      failing = false;
      state.setState({ moved: false, lost: false, copiedLine: null, withoutAddress: 0 });
      refresh();
      poll = setInterval(refresh, STATUS_EVERY_MS);
    },
    close() {
      if (!isOpen) return;
      isOpen = false;
      stopPolling();
      changed();
    },
    readAgain() {
      state.setState({ status: { status: "loading" } });
      refresh();
    },
    setEnabled(enabled) {
      const set = setter();
      set(({ switching }) => ({ switching: switching + 1 }));
      void act(
        set,
        mcp.setEnabled(enabled).then((next) => {
          // Answered with no address: the port couldn't be had, nothing to wait for.
          set({ withoutAddress: next.enabled && next.address === null ? NO_ADDRESS_POLLS : 0 });
          return next;
        }),
      ).finally(() => set(({ switching }) => ({ switching: switching - 1 })));
    },
    setUnasked(app, on) {
      const set = setter();
      void setUnasked(mcp, app, on, notify).then((next) => {
        if (next !== undefined) set({ status: { status: "ready", value: next } });
      });
    },
    choose(kind) {
      state.setState(({ adding }) => {
        const name = adding?.name ?? "";
        const offered = name === "" || AI_CLIENTS.some((each) => each.defaultName() === name);
        return {
          adding: { kind, name: offered ? clientOf(kind).defaultName() : name },
          addError: undefined,
        };
      });
    },
    rename(name) {
      const { adding } = state.getState();
      if (adding === null) return;
      state.setState({ adding: { kind: adding.kind, name }, addError: undefined });
    },
    cancelAdd() {
      state.setState({ adding: null });
    },
    add() {
      const { adding, pairing } = state.getState();
      if (adding === null || pairing) return;
      const set = setter();
      set({ pairing: true });
      const run = async () => {
        const result = await mcp
          .add(adding.name, adding.kind)
          // said: failed()
          .catch(() => null)
          .finally(() => set({ pairing: false }));
        if (result === null) return failed();
        if (result.status !== "paired") {
          return set({ addError: t(`aiApps.add.failed.${result.status}`) });
        }
        // Gone meanwhile: nothing to show it in, nor to read the status for.
        if (!set.live()) return;
        set({
          adding: null,
          addError: undefined,
          shown: {
            id: result.app.id,
            kind: adding.kind,
            name: result.app.name,
            address: result.address,
          },
        });
        await act(set, mcp.status());
      };
      void run();
    },
    copy(what, text) {
      const set = setter();
      void copyText(text).then(() => set({ copied: what }), notCopied);
    },
    copyLine(address) {
      const set = setter();
      void copyText(address).then(() => set({ copiedLine: address }), notCopied);
    },
    install(id) {
      if (state.getState().installing === id) return;
      const set = setter();
      set({ installing: id, installed: null });
      // Of the app still shown only: *Done* meanwhile, and another added, says nothing of this one.
      const ended = (installed: McpInstallResult["status"]) =>
        set((now) => (now.installing === id ? { installing: null, installed } : {}));
      void mcp.install(id).then(
        (result: McpInstallResult | undefined) => ended(result?.status ?? "failed"),
        // said: ended()
        () => ended("failed"),
      );
    },
    done() {
      state.setState({ shown: null, copied: null, installed: null, installing: null });
    },
    askRemove(app) {
      state.setState({ removing: app });
    },
    cancelRemove() {
      state.setState({ removing: null });
    },
    remove() {
      const { removing } = state.getState();
      if (removing !== null) void act(setter(), mcp.remove(removing.id));
      state.setState({ removing: null });
    },
    dispose() {
      api.close();
      lifetime.end();
      // A turning on or off still under way won't count itself answered now: none is waited for.
      if (state.getState().switching !== 0) state.setState({ switching: 0 });
      // Nor will an add or an install, which would leave its button off once opened again (#3162).
      state.setState({ pairing: false, installing: null });
    },
  };
  return api;
}
