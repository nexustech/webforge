import { t } from "@webforge/i18n";
import {
  type FileTransferDestination,
  type FileTransferTrust,
  PUBLISH_DESTINATIONS_MAX,
  type PublishDestination,
} from "@webforge/model";
import { createStore, type StoreApi } from "zustand/vanilla";
import type {
  ConnectionResult,
  DestinationsFailure,
  ListedDestination,
  PublishApi,
} from "../../shared/ipc/publish.js";
import type { Loaded } from "../editor/loaded.js";
import { reportFailure } from "../log.js";
import type { FileTransferSaved } from "./FileTransferDestinationForm.js";
import { type FirstAnswer, USUAL_FIRST_ANSWER } from "./FirstDestination.js";
import {
  type NetlifyAccount,
  type NetlifyFailure,
  type NetlifySaved,
  type NetlifySite,
  netlifyFailureMessage,
} from "./NetlifyDestinationForm.js";

/** The person's words for why the destinations couldn't be read or changed. */
function failureMessage(failure: DestinationsFailure): string {
  return failure === "full"
    ? t("publish.destinations.failed.full", { max: PUBLISH_DESTINATIONS_MAX })
    : t(`publish.destinations.failed.${failure}`);
}

/** What saving a destination gives: as {@link PublishApi}'s `saveDestination` does. */
type SaveResult = Awaited<ReturnType<PublishApi["saveDestination"]>>;

/**
 * What the main process does for a Netlify destination once its form is done (4.4b, 4.2's IPC): a
 * new site made; a saved one tested; and a destination saved with the sign-in it made, or the one
 * saved for it.
 */
export type NetlifySaveCalls = {
  /** Makes a Netlify site in `account`, named `name` if it's free, else as Netlify names it. */
  readonly createSite: (
    account: NetlifyAccount,
    name: string | undefined,
  ) => Promise<
    | { readonly status: "created"; readonly site: NetlifySite }
    | { readonly status: "failed"; readonly reason: NetlifyFailure }
  >;
  /** Test connection for saved destination `id`: its sign-in still reaches its site. */
  readonly testSaved: (id: string) => Promise<ConnectionResult>;
  /** Saves a Netlify destination for `site`, with the sign-in just made or the one it has. */
  readonly save: (
    draft: { readonly id?: string; readonly name: string; readonly site: NetlifySite },
    signIn: NetlifySaved["signIn"],
  ) => Promise<SaveResult>;
};

/** A destination being added (none yet) or edited, and of which kind. */
export type Editing = {
  readonly kind: PublishDestination["kind"];
  readonly listed: ListedDestination | undefined;
};

/** Each destination's last test, by its id: running, or what it found. */
type Tests = Readonly<Record<string, ConnectionResult | "testing">>;

/** What the Publish dialog's destinations show (see {@link createDestinationsController}). */
type DestinationsState = {
  /**
   * The site's destinations: loading while they're first read, and failed when they couldn't be,
   * which shows neither the first-run cards nor Add, so a site's destinations aren't added again
   * behind the error (#1014). Read again as the dialog opens and after each change, the last list
   * staying meanwhile.
   */
  readonly listed: Loaded<readonly ListedDestination[]>;
  /** How many times main has answered a read of the list, for the focus to wait for one (#1456). */
  readonly reads: number;
  /** The destination whose form shows in place of the list, if one does. */
  readonly editing: Editing | undefined;
  /**
   * The first screen's answer (#1750): kept while the dialog is open, so Back from a form finds it
   * chosen, and the usual one again each time it opens (UR-10).
   */
  readonly firstAnswer: FirstAnswer;
  /** The destination the removal question asks about, while it asks. */
  readonly removing: ListedDestination | undefined;
  readonly tests: Tests;
  /** Why the destination being edited couldn't be saved (#1737): said in its form, by its buttons. */
  readonly refused: { readonly message: string } | undefined;
  /**
   * The destination last saved as its form went, and the read of the list that will hold it: the
   * focus goes to its row then (#1456). A new one for each save.
   */
  readonly saved: { readonly id: string; readonly after: number } | undefined;
};

/** What the controller works with: main's calls, and what the dialog's owner hears. */
export type DestinationsControllerDeps = {
  readonly publish: Pick<
    PublishApi,
    "destinations" | "saveDestination" | "removeDestination" | "testSavedDestination"
  >;
  /** Netlify's calls, where this build offers Netlify destinations (4.4b); none where it doesn't. */
  readonly netlify: NetlifySaveCalls | undefined;
  /** The opening of the site this window was loaded for (R6). */
  readonly sessionId: () => string;
  /** Says what went wrong, in the window's toasts. */
  readonly notify: (message: string) => void;
  /** The site's destinations, each time they're read: as the dialog opens, and after a change. */
  readonly onListed: (destinations: readonly PublishDestination[]) => void;
  /** A destination was saved: Site Settings may take its web address. */
  readonly onSaved: (destination: PublishDestination) => void;
};

/** The destinations' controller (see {@link createDestinationsController}). */
export type DestinationsController = {
  readonly state: StoreApi<DestinationsState>;
  /** The dialog opened: the usual first answer again, and the list read afresh. */
  open(): void;
  /** The dialog closed: a read still under way changes nothing. */
  close(): void;
  /** Draws `next`'s form in place of the list. */
  edit(next: Editing): void;
  /** Back to the list from a form, nothing of it kept: its refusal, or a site a save made. */
  leave(): void;
  /** The dialog has finished closing: it opens on its list next time, nothing of the form kept. */
  reset(): void;
  chooseFirst(answer: FirstAnswer): void;
  /** Tests `listed`'s connection, with its saved sign-in, in main. */
  test(listed: ListedDestination): void;
  /** Tests saved destination `id` with `settings` and `trust`, as its form has them. */
  testSaved(
    id: string,
    settings: FileTransferDestination,
    trust: FileTransferTrust,
  ): Promise<ConnectionResult>;
  /** Saves the web host destination being added or edited. */
  save(saved: FileTransferSaved): void;
  /**
   * Saves the Netlify destination being added or edited, making its new site first when it asks
   * for one: one save at a time, and a site made once, though its save fails and is tried again.
   */
  saveNetlify(saved: NetlifySaved): void;
  /** Asks whether to remove `listed`. */
  askRemove(listed: ListedDestination): void;
  /** Asks no more: the question was cancelled. */
  cancelRemove(): void;
  /** Removes `listed`, as the question was answered. */
  remove(listed: ListedDestination): void;
  /** The dialog has gone: what's under way sets nothing more. */
  dispose(): void;
};

type Change =
  | Partial<DestinationsState>
  | ((state: DestinationsState) => Partial<DestinationsState>);

/**
 * What the Publish dialog does with the site's destinations, apart from what draws them (#2010):
 * the list, read as the dialog opens and after each change, only the latest read's answer kept;
 * the form being shown; the first screen's answer; save, test and remove, and the removal question;
 * a refused save's reason; and a Netlify save that makes its new site first, keeping the site for
 * the next try when the save fails, never making another. Its shape follows
 * `createPublishController`'s (`publish-controller.ts`).
 */
export function createDestinationsController(
  deps: DestinationsControllerDeps,
): DestinationsController {
  const { publish, netlify, sessionId, notify } = deps;
  const state = createStore<DestinationsState>(() => ({
    listed: { status: "loading" },
    reads: 0,
    editing: undefined,
    firstAnswer: USUAL_FIRST_ANSWER,
    removing: undefined,
    tests: {},
    refused: undefined,
    saved: undefined,
  }));

  // Raised by `dispose`: what was started before it sets nothing after. Not an end, as React's
  // Strict Mode draws the dialog again after letting it go.
  let generation = 0;
  /** Sets state for what starts now, until `dispose`. */
  const setter = () => {
    const started = generation;
    return (change: Change) => {
      if (started === generation) state.setState(change);
    };
  };

  // Whether the dialog is open, and the latest read: only its answer is kept, so a read the dialog
  // closed on, or one a later read overtook, changes nothing.
  let isOpen = false;
  let latest = 0;
  const read = () => {
    latest += 1;
    const reading = latest;
    publish.destinations(sessionId()).then(
      (result) => {
        if (reading !== latest) return;
        state.setState(({ reads }) => ({
          reads: reads + 1,
          listed:
            result.status === "listed"
              ? { status: "ready", value: result.destinations }
              : { status: "failed" },
        }));
        if (result.status === "listed") {
          deps.onListed(result.destinations.map(({ destination }) => destination));
        }
        if (result.status === "failed") notify(failureMessage(result.reason));
      },
      () => {
        if (reading !== latest) return;
        state.setState({ listed: { status: "failed" } });
        notify(failureMessage("unknown"));
      },
    );
  };
  /** Reads the list again after a change, while the dialog is open. */
  const reload = () => {
    if (isOpen) read();
  };

  const refuse = (set: (change: Change) => void, message: string) => set({ refused: { message } });
  /** Back to the list after `saved` is saved, the list read again. */
  const leaveSaved = (set: (change: Change) => void, saved: PublishDestination) => {
    set({ editing: undefined, saved: { id: saved.id, after: state.getState().reads + 1 } });
    reload();
  };
  const refuseSave = (
    set: (change: Change) => void,
    result: Exclude<SaveResult, { status: "saved" }>,
  ) =>
    refuse(
      set,
      result.status === "sign-in-needed"
        ? t("publish.destinations.signInNeeded")
        : failureMessage(result.reason),
    );

  const testSaved = async (
    id: string,
    settings: FileTransferDestination,
    trust: FileTransferTrust,
  ): Promise<ConnectionResult> => {
    const result = await publish.testSavedDestination(sessionId(), id, settings, trust);
    return "status" in result ? { ok: false, code: "failed" } : result;
  };

  /** A Netlify destination's test: its sign-in still works, and its site is still there. */
  const testNetlify = (id: string): Promise<ConnectionResult> =>
    netlify === undefined ? Promise.resolve({ ok: false, code: "failed" }) : netlify.testSaved(id);

  const saveFileTransfer = async (set: (change: Change) => void, saved: FileTransferSaved) => {
    const id = state.getState().editing?.listed?.destination.id;
    const result = await publish.saveDestination(
      sessionId(),
      { ...(id === undefined ? {} : { id }), name: saved.name, settings: saved.destination },
      saved.signIn,
      saved.trust,
    );
    if (result.status === "saved") {
      leaveSaved(set, result.destination);
      deps.onSaved(result.destination);
      return;
    }
    refuseSave(set, result);
  };

  // A Netlify save under way, which a second Save leaves be; and the site the last one made, which
  // a retry with the same sign-in and name uses rather than making another on the account.
  let netlifySaving = false;
  let madeSite: { readonly key: string; readonly site: NetlifySite } | undefined;

  const saveNetlifyNow = async (
    set: (change: Change) => void,
    calls: NetlifySaveCalls,
    saved: NetlifySaved,
  ) => {
    const id = state.getState().editing?.listed?.destination.id;
    const account: NetlifyAccount =
      "handle" in saved.signIn ? { handle: saved.signIn.handle } : { saved: id ?? "" };
    let site: NetlifySite;
    let name = saved.name;
    if ("create" in saved.site) {
      const key = JSON.stringify([account, saved.site.create ?? null]);
      let made = madeSite?.key === key ? madeSite.site : undefined;
      if (made === undefined) {
        const created = await calls.createSite(account, saved.site.create);
        if (created.status === "failed") {
          refuse(set, netlifyFailureMessage(created.reason));
          return;
        }
        made = created.site;
        madeSite = { key, site: made };
      }
      site = made;
      // Left unnamed, as the new site was: listed by the name Netlify gave it.
      if (saved.site.create === undefined && name === t("publish.netlify.defaultName")) {
        name = made.name;
      }
    } else {
      site = saved.site;
    }
    const result = await calls.save(
      { ...(id === undefined ? {} : { id }), name, site },
      saved.signIn,
    );
    if (result.status === "saved") {
      madeSite = undefined;
      leaveSaved(set, result.destination);
      deps.onSaved(result.destination);
      return;
    }
    refuseSave(set, result);
  };

  return {
    state,
    open() {
      isOpen = true;
      state.setState({ firstAnswer: USUAL_FIRST_ANSWER });
      read();
    },
    close() {
      isOpen = false;
      latest += 1;
    },
    edit(next) {
      state.setState({ editing: next });
    },
    leave() {
      madeSite = undefined;
      state.setState({ refused: undefined, editing: undefined });
    },
    reset() {
      madeSite = undefined;
      state.setState({ editing: undefined });
    },
    chooseFirst(answer) {
      state.setState({ firstAnswer: answer });
    },
    test(listed) {
      const set = setter();
      const { destination, trust } = listed;
      const run = async () => {
        set((all) => ({ tests: { ...all.tests, [destination.id]: "testing" } }));
        const result =
          destination.kind === "file-transfer"
            ? await testSaved(destination.id, destination.settings, trust)
            : await testNetlify(destination.id);
        set((all) => ({ tests: { ...all.tests, [destination.id]: result } }));
      };
      run().catch((error: unknown) => {
        reportFailure("publish.test", error);
        set((all) => ({
          tests: { ...all.tests, [destination.id]: { ok: false, code: "failed" } },
        }));
      });
    },
    testSaved,
    save(saved) {
      const set = setter();
      saveFileTransfer(set, saved).catch((error: unknown) => {
        reportFailure("publish.save", error);
        refuse(set, failureMessage("unknown"));
      });
    },
    saveNetlify(saved) {
      if (netlify === undefined || netlifySaving) return;
      netlifySaving = true;
      const set = setter();
      saveNetlifyNow(set, netlify, saved)
        .catch((error: unknown) => {
          reportFailure("publish.netlify.save", error);
          refuse(set, failureMessage("unknown"));
        })
        .finally(() => {
          netlifySaving = false;
        });
    },
    askRemove(listed) {
      state.setState({ removing: listed });
    },
    cancelRemove() {
      state.setState({ removing: undefined });
    },
    remove({ destination }) {
      const set = setter();
      const run = async () => {
        set({ removing: undefined });
        const result = await publish.removeDestination(sessionId(), destination.id);
        if (result.status === "failed") notify(failureMessage(result.reason));
        reload();
      };
      run().catch(() => notify(failureMessage("unknown")));
    },
    dispose() {
      generation += 1;
      isOpen = false;
      latest += 1;
    },
  };
}
