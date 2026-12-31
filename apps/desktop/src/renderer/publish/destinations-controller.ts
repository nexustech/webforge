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
  SaveDestinationResult,
} from "../../shared/ipc/publish.js";
import { createGenerations, type Generations } from "../editor/generations.js";
import type { Loaded } from "../editor/loaded.js";
import { reportFailure } from "../log.js";
import type { FileTransferSaved } from "./FileTransferDestinationForm.js";
import { type FirstAnswer, USUAL_FIRST_ANSWER } from "./FirstDestination.js";
import {
  type NetlifyAccount,
  type NetlifyDestinationApi,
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

/**
 * What the main process does for a Netlify destination once its form is done (4.4b, 4.2's IPC): a
 * new site made; a saved one tested; and a destination saved with the sign-in it made, or the one
 * saved for it.
 */
export type NetlifySaveCalls = {
  /** The sites a sign-in reaches, to find one made under another (#2523). */
  readonly sites: NetlifyDestinationApi["sites"];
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
  ) => Promise<SaveDestinationResult>;
};

/** A destination being added (none yet) or edited, and of which kind. */
export type Editing = {
  readonly kind: PublishDestination["kind"];
  readonly listed: ListedDestination | undefined;
};

/** Each destination's last test, by its id: running, or what it found. */
type Tests = Readonly<Record<string, ConnectionResult | "testing">>;

/** Why a save was refused, for its form to say. */
type Refused = { readonly message: string };

/**
 * The failures after which Netlify may have made the site all the same (#3138): it didn't answer in
 * time, the line dropped, or its answer was an error of its own or couldn't be read. `failed` is
 * also what main calls a request Netlify certainly refused (a 400, 404 or 422): the person is then
 * asked to look for a site that isn't there, which does no harm. After any other (a sign-in not
 * taken, asked to wait) it made none.
 */
const MAY_BE_MADE: readonly NetlifyFailure[] = ["timeout", "network", "failed"];

/** What the Publish dialog's destinations show (see {@link createDestinationsController}). */
type DestinationsState = {
  /**
   * The site's destinations: loading while they're first read, and failed when they couldn't be,
   * which shows neither the first-run cards nor Add, so a site's destinations aren't added again
   * behind the error (#1014). Read again as the dialog opens and after each change, the last list
   * staying meanwhile.
   */
  readonly listed: Loaded<readonly ListedDestination[]>;
  /**
   * How many reads of the list have ended, answered or not, for the focus to wait for one (#1456):
   * a call that fails counts too (#2474), so the focus doesn't wait on for a later read.
   */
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
  readonly refused: Refused | undefined;
  /**
   * How many new Netlify sites failed that may have been made all the same (#3138), for whichever
   * form: the one shown reads the account's sites again each time, and makes none until it has.
   */
  readonly unsureSites: number;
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
  /** Netlify's calls (4.4b). */
  readonly netlify: NetlifySaveCalls;
  /** The opening of the site this window was loaded for (R6). */
  readonly sessionId: () => string;
  /** Says what went wrong, in the window's toasts. */
  readonly notify: (message: string) => void;
  /** Says it once the dialog has closed, with a way back to it: what to do is there. */
  readonly notifyClosed: (message: string) => void;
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
  /**
   * Back to the list from a form, nothing of it kept: its refusal, or what its save still under way
   * would set. A site its save made is kept for a later save that asks for the same name.
   */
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
  /**
   * Saves the web host destination being added or edited: one save at a time in each form
   * (#2522). Settles once it's done, either way, for the form to hold Save until then.
   */
  save(saved: FileTransferSaved): Promise<void>;
  /**
   * Saves the Netlify destination being added or edited, making its new site first when it asks
   * for one: one save at a time in each form, and a site made once for a name and the sign-ins that
   * reach it, though its save fails, or its form is left, and it's tried again (#2474), signed in
   * again too (#2523). Settles as `save` does.
   */
  saveNetlify(saved: NetlifySaved): Promise<void>;
  /** Asks whether to remove `listed`. */
  askRemove(listed: ListedDestination): void;
  /** Asks no more: the question was cancelled. */
  cancelRemove(): void;
  /** Removes `listed`, as the question was answered. */
  remove(listed: ListedDestination): void;
  /** The dialog has gone: what's under way sets nothing more, and no site made is kept. */
  dispose(): void;
};

/** What asking Netlify for a new site came to. */
type Created = Awaited<ReturnType<NetlifySaveCalls["createSite"]>>;

/** A Netlify site being made, by the sign-in and name asked for. */
type MakingSite = {
  readonly asked: string | undefined;
  /** The {@link NetlifyAccount} it's made with, as JSON. */
  readonly signIn: string;
  /** Never rejects: a call that fails answers `failed`. */
  readonly created: Promise<Created>;
  /** For each later save that waited for it: the failures that save told the person of, if any. */
  readonly waiting: Promise<readonly Created[]>[];
};

/**
 * A Netlify site made and not yet saved to: the name asked for, and the sign-ins known to reach it
 * (each a {@link NetlifyAccount}, as JSON). Each signing in is a new one, on the same account too.
 */
type MadeSite = {
  readonly asked: string | undefined;
  readonly site: NetlifySite;
  readonly signIns: Set<string>;
};

/** A Netlify site main is saving a destination to, from then until it has answered. */
type SavingTo = {
  readonly siteId: string;
  /** The destination being edited; none for a new one. */
  readonly destination: string | undefined;
  /** Settles, never failing, once main has answered and `madeSites` says what came of it. */
  readonly over: Promise<void>;
};

/** Sets the state for a save while its form is still shown (see `forms`). */
type FormSetter = ReturnType<Generations<DestinationsState>["setter"]>;

/**
 * What the Publish dialog does with the site's destinations, apart from what draws them (#2010):
 * the list, read as the dialog opens and after each change, only the latest read's answer kept;
 * the form being shown; the first screen's answer; save, test and remove, and the removal question;
 * a refused save's reason; and a Netlify save that makes its new site first, keeping the site for
 * the next try when the save fails or its form is left, never making another of that name while
 * the sign-in reaches it. Its shape follows `createPublishController`'s (`publish-controller.ts`).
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
    unsureSites: 0,
    saved: undefined,
  }));

  // Ended by `dispose`: what was started before it sets nothing after.
  const lifetime = createGenerations(state);
  /** Sets state for what starts now, until `dispose`. */
  const setter = lifetime.setter;
  // Each form's own (#2474): ended as it's left, as the dialog finishes closing, and by `dispose`,
  // so a save's answer for a form that has gone sets nothing in the one shown now.
  const forms = createGenerations(state);

  // Whether the dialog is open, which decides whether to read at all.
  let isOpen = false;
  // The list's reads (#2499): only the latest one's answer is kept, so a read the dialog closed
  // on, or one a later read overtook, changes nothing. Ended by each new read, `close` and
  // `dispose`.
  const listReads = createGenerations(state);
  // The dialog's openings (#2581): a test's result shows in the opening it was run in only, so a
  // test the dialog closed on says nothing in the next. Not a list read's, which follows every
  // save and removal and would drop a test still running on another row. Ended by `open`, `close`
  // and `dispose`.
  const openings = createGenerations(state);
  const read = () => {
    listReads.end();
    const set = listReads.setter();
    publish.destinations(sessionId()).then(
      (result) => {
        if (!set.live()) return;
        set(({ reads }) => ({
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
        if (!set.live()) return;
        // Counted as ended (#2474): a focus waiting for this read gives up, the list being unreadable.
        set(({ reads }) => ({ reads: reads + 1, listed: { status: "failed" } }));
        notify(failureMessage("unknown"));
      },
    );
  };
  /** Reads the list again after a change, while the dialog is open. */
  const reload = () => {
    if (isOpen) read();
  };

  /**
   * Says why a save was refused: in its form, while that's still shown; else in a toast while the
   * dialog is open, as the person started that save and a Netlify site may have been made for it
   * (#2474). Once the dialog has closed, it's dropped.
   */
  const refuse = (set: FormSetter, message: string) => {
    if (set.live()) set({ refused: { message } });
    else if (isOpen) notify(message);
  };
  /**
   * Back to the list after `saved` is saved, the list read again: from its form, if that's still
   * shown, though the list is read again either way, as the destination is there now (#2474).
   */
  const leaveSaved = (set: FormSetter, saved: PublishDestination) => {
    set({
      editing: undefined,
      refused: undefined,
      saved: { id: saved.id, after: state.getState().reads + 1 },
    });
    reload();
  };
  const refuseSave = (
    set: FormSetter,
    result: Exclude<SaveDestinationResult, { status: "saved" }>,
  ) => {
    refuse(
      set,
      result.status === "sign-in-needed"
        ? t("publish.destinations.signInNeeded")
        : failureMessage(result.reason),
    );
    // Refused for what the list holds now, changed in another window: read it again, so Back
    // shows the destination the message names, or the one that filled it (#2522).
    if (result.status === "failed" && (result.reason === "duplicate" || result.reason === "full")) {
      reload();
    }
  };

  const testSaved = async (
    id: string,
    settings: FileTransferDestination,
    trust: FileTransferTrust,
  ): Promise<ConnectionResult> => {
    const result = await publish.testSavedDestination(sessionId(), id, settings, trust);
    return "status" in result ? { ok: false, code: "failed" } : result;
  };

  const saveFileTransfer = async (set: FormSetter, saved: FileTransferSaved) => {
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

  // Whether the form a save is under way in is still shown: a second Save there leaves it be, and a
  // form shown after it can save at once (#2474, #2522).
  let savingIn: (() => boolean) | undefined;
  // The Netlify sites being made, and those made and not yet saved to, oldest first, for as long as
  // the dialog lasts: a later save asking for the same name waits for one or uses it, rather than
  // making another (#2474, #2523).
  const makingSites = new Set<MakingSite>();
  let madeSites: readonly MadeSite[] = [];
  // The sites being saved to, by forms since left too: not free for another destination until then.
  const savingTo = new Set<SavingTo>();

  /** Runs a form's save, `context` naming its failure, unless one is under way in that form. */
  const saveOnce = async (context: string, run: (set: FormSetter) => Promise<void>) => {
    if (savingIn?.() === true) return;
    const set = forms.setter();
    savingIn = set.live;
    try {
      await run(set);
    } catch (error) {
      // said: publish.destinations.failed.unknown
      reportFailure(context, error);
      refuse(set, failureMessage("unknown"));
    } finally {
      if (savingIn === set.live) savingIn = undefined;
    }
  };

  /**
   * Says why a site couldn't be made. One that may be there all the same is said though Publish has
   * closed too, while `alive`: nothing else would tell the person to look before making another. In
   * a notice then, though its form still shows for a moment as the dialog fades.
   */
  const refuseSite = (set: FormSetter, alive: FormSetter, reason: NetlifyFailure) => {
    if (!MAY_BE_MADE.includes(reason)) {
      refuse(set, netlifyFailureMessage(reason));
      return;
    }
    const message = t(
      reason === "timeout" ? "publish.netlify.createTimedOut" : "publish.netlify.createUnsure",
    );
    if (isOpen) refuse(set, message);
    else if (alive.live()) deps.notifyClosed(message);
  };

  /**
   * Makes a site named `asked` in `account` (`by`, as JSON), kept from then on, `said` when a later
   * save says why it failed. Never rejects: a call that fails is logged, and answers `failed`.
   */
  const make = async (account: NetlifyAccount, by: string, asked: string | undefined) => {
    const alive = setter();
    const start = async (): Promise<Created> => {
      let created: Created;
      try {
        created = await netlify.createSite(account, asked);
      } catch (error) {
        // said: publish.netlify.failed.failed
        reportFailure("publish.netlify.save", error);
        created = { status: "failed", reason: "failed" };
      }
      if (created.status === "failed" && MAY_BE_MADE.includes(created.reason)) {
        alive(({ unsureSites }) => ({ unsureSites: unsureSites + 1 }));
      }
      // Kept though its form has gone, so trying again doesn't make another; not past `dispose`.
      if (created.status === "created" && alive.live()) {
        madeSites = [...madeSites, { asked, site: created.site, signIns: new Set([by]) }];
      }
      return created;
    };
    const making: MakingSite = { asked, signIn: by, created: start(), waiting: [] };
    makingSites.add(making);
    const created = await making.created;
    makingSites.delete(making);
    // A save that waited may say so in its form, which shows: not said twice at once. It may also go
    // on without a word, having found another site, so it's asked what it did.
    const said =
      created.status === "failed" &&
      (await Promise.all(making.waiting)).some((told) => told.includes(created));
    return { created, said };
  };

  /**
   * The latest site kept for `asked` that `reaches` takes, free for destination `id` (none for a
   * new one). One another destination is being saved to is waited for: refused, it's free; saved,
   * it's that one's, and the next is looked at. Looked for again after each wait. Nothing once the
   * save's form has gone.
   */
  const keptSite = async (
    set: FormSetter,
    asked: string | undefined,
    id: string | undefined,
    reaches: (made: MadeSite) => boolean,
  ): Promise<MadeSite | undefined> => {
    while (set.live()) {
      const found = madeSites.findLast((each) => each.asked === asked && reaches(each));
      const busy = [...savingTo].find(
        ({ siteId, destination }) =>
          siteId === found?.site.id && (destination === undefined || destination !== id),
      );
      if (busy === undefined) return found;
      await busy.over;
    }
    return undefined;
  };

  /**
   * The new site named `asked` that a save of destination `id` in `account` goes to: one made
   * before and never saved to, or else one made now. A site made under another sign-in is used if
   * this one lists it, so signing in again makes no second site (#2523). Nothing once the save's
   * form has gone, though a site made for it is kept.
   *
   * No second site is made while the first may be there (#3138): one waited for that ended so
   * refuses this save too, and the form shown reads the sites again before it makes any.
   *
   * Only the form shown starts anything here, so while this waits, what forms since left had under
   * way can only end: each is waited for before what it decides is looked at.
   */
  const newSiteFor = async (
    set: FormSetter,
    account: NetlifyAccount,
    asked: string | undefined,
    id: string | undefined,
  ): Promise<NetlifySite | undefined> => {
    const by = JSON.stringify(account);
    const alive = setter();
    const makeOne = async () => {
      const { created, said } = await make(account, by, asked);
      if (created.status === "failed") {
        if (!said) refuseSite(set, alive, created.reason);
        return undefined;
      }
      // Its form has gone: the site is kept for trying again, and nothing is saved for a form
      // the person left, which a save from the form shown now would overwrite.
      return set.live() ? created.site : undefined;
    };
    const making = [...makingSites].filter((each) => each.asked === asked);
    // The usual: none made or being made, so nothing to wait for.
    if (making.length === 0 && !madeSites.some((each) => each.asked === asked)) return makeOne();

    // What this save tells the person of those it waits for, which their own saves then don't.
    const told = Promise.withResolvers<readonly Created[]>();
    for (const each of making) each.waiting.push(told.promise);
    try {
      // Being made under this sign-in already, for a form since left: this save's too, or its failure.
      const joined = await making.find((each) => each.signIn === by)?.created;
      if (joined?.status === "failed") {
        // This form left meanwhile too: the save that started it has said so.
        if (set.live()) {
          told.resolve([joined]);
          refuseSite(set, alive, joined.reason);
        }
        return undefined;
      }
      const known = await keptSite(set, asked, id, (each) => each.signIns.has(by));
      if (known !== undefined) return known.site;

      // One being made under another sign-in may be one this reaches. If it certainly wasn't made,
      // that's its own form's to say: this save goes on without it.
      const ended = await Promise.all(making.map((each) => each.created));
      if (!set.live()) return undefined;
      if (madeSites.some((each) => each.asked === asked)) {
        const reached = await netlify.sites(account);
        if (!set.live()) return undefined;
        if (reached.status === "failed") {
          // Making one without knowing could leave a second on the account.
          refuse(set, netlifyFailureMessage(reached.reason));
          return undefined;
        }
        const listed = new Map(reached.sites.map((each) => [each.id, each]));
        const found = await keptSite(set, asked, id, (each) => listed.has(each.site.id));
        if (!set.live()) return undefined;
        if (found !== undefined) {
          // As Netlify has it now: its name or address may have changed since it was made. Known
          // under this sign-in too, so trying again asks Netlify nothing.
          const site = listed.get(found.site.id) ?? found.site;
          const signIns = new Set([...found.signIns, by]);
          madeSites = madeSites.map((each) => (each === found ? { asked, site, signIns } : each));
          return site;
        }
      }

      // Not found, but it may be there.
      const unsure = ended.filter(
        (each) => each.status === "failed" && MAY_BE_MADE.includes(each.reason),
      );
      const [first] = unsure;
      if (first?.status === "failed") {
        told.resolve(unsure);
        refuseSite(set, alive, first.reason);
        return undefined;
      }
    } finally {
      // However else it ended: nothing told.
      told.resolve([]);
    }
    return makeOne();
  };

  /**
   * Saves `draft` through main, its site held from any other destination until main has answered
   * (#2523): saved, it's never a later new site, whichever way it was chosen; refused, or failing,
   * it's free again.
   */
  const saveToSite = async (
    draft: Parameters<NetlifySaveCalls["save"]>[0],
    signIn: NetlifySaved["signIn"],
  ) => {
    const { promise: over, resolve } = Promise.withResolvers<void>();
    const saving: SavingTo = { siteId: draft.site.id, destination: draft.id, over };
    savingTo.add(saving);
    try {
      const result = await netlify.save(draft, signIn);
      if (result.status === "saved") {
        madeSites = madeSites.filter((each) => each.site.id !== draft.site.id);
      }
      return result;
    } finally {
      savingTo.delete(saving);
      resolve();
    }
  };

  const saveNetlifyNow = async (set: FormSetter, saved: NetlifySaved) => {
    const id = state.getState().editing?.listed?.destination.id;
    const account: NetlifyAccount =
      "handle" in saved.signIn ? { handle: saved.signIn.handle } : { saved: id ?? "" };
    let site: NetlifySite;
    let name = saved.name;
    if ("create" in saved.site) {
      const made = await newSiteFor(set, account, saved.site.create, id);
      if (made === undefined) return;
      site = made;
      // Left unnamed, as the new site was: listed by the name Netlify gave it.
      if (saved.site.create === undefined && name === t("publish.netlify.defaultName")) {
        name = made.name;
      }
    } else {
      site = saved.site;
    }
    const result = await saveToSite(
      { ...(id === undefined ? {} : { id }), name, site },
      saved.signIn,
    );
    if (result.status === "saved") {
      leaveSaved(set, result.destination);
      deps.onSaved(result.destination);
      return;
    }
    refuseSave(set, result);
  };

  /** Back to the list, the form shown ended: what its saves still under way set nothing. */
  const leaveForm = () => {
    forms.end();
    state.setState({ refused: undefined, editing: undefined });
  };

  return {
    state,
    open() {
      isOpen = true;
      openings.end();
      // Each opening tests afresh: a destination may have changed since the last.
      state.setState({ firstAnswer: USUAL_FIRST_ANSWER, tests: {} });
      read();
    },
    close() {
      isOpen = false;
      listReads.end();
      openings.end();
    },
    edit(next) {
      forms.end();
      // A new form never starts with a refusal, whenever one for the last form answered.
      state.setState({ editing: next, refused: undefined });
    },
    leave: leaveForm,
    reset: leaveForm,
    chooseFirst(answer) {
      state.setState({ firstAnswer: answer });
    },
    test(listed) {
      // Main still tests it once the dialog has closed: its answer then sets nothing.
      const set = openings.setter();
      const { destination, trust } = listed;
      const run = async () => {
        set((all) => ({ tests: { ...all.tests, [destination.id]: "testing" } }));
        const result =
          destination.kind === "file-transfer"
            ? await testSaved(destination.id, destination.settings, trust)
            : await netlify.testSaved(destination.id);
        set((all) => ({ tests: { ...all.tests, [destination.id]: result } }));
      };
      run().catch((error: unknown) => {
        // said: publish.test.failed
        reportFailure("publish.test", error);
        set((all) => ({
          tests: { ...all.tests, [destination.id]: { ok: false, code: "failed" } },
        }));
      });
    },
    testSaved,
    save: (saved) => saveOnce("publish.save", (set) => saveFileTransfer(set, saved)),
    saveNetlify: (saved) => saveOnce("publish.netlify.save", (set) => saveNetlifyNow(set, saved)),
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
      lifetime.end();
      forms.end();
      makingSites.clear();
      madeSites = [];
      isOpen = false;
      listReads.end();
      openings.end();
    },
  };
}
