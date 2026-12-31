import { t } from "@webforge/i18n";
import type { FileTransferDestination, PublishDestination } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ListedDestination,
  PublishApi,
  SaveDestinationResult,
} from "../../shared/ipc/publish.js";
import { setFailureLog } from "../log.js";
import { watchLogs } from "../testing/log-watch.test-helper.js";
import {
  fakeNetlifySaves,
  fakePublish,
  HOST_KEY,
  MADE,
  SESSION,
} from "./destinations.test-helper.js";
import {
  createDestinationsController,
  type DestinationsControllerDeps,
  type NetlifySaveCalls,
} from "./destinations-controller.js";
import { USUAL_FIRST_ANSWER } from "./FirstDestination.js";

afterEach(() => {
  setFailureLog(undefined);
});

const LIVE_SETTINGS: FileTransferDestination = {
  protocol: "sftp",
  host: "sftp.rosasbakery.co.uk",
  user: "rosa",
  folder: "/public_html",
  signIn: "password",
};
const LIVE: PublishDestination = {
  id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
  name: "Live",
  kind: "file-transfer",
  settings: LIVE_SETTINGS,
};
const ON_NETLIFY: PublishDestination = {
  id: "c0ffee00-1111-4222-8333-444455556666",
  name: "On Netlify",
  kind: "netlify",
  siteId: "3d3f0a5e-1111-4222-8333-444455556666",
};
const LISTED: ListedDestination = {
  destination: LIVE,
  signIn: "saved",
  trust: { hostKey: HOST_KEY },
};
const LISTED_NETLIFY: ListedDestination = { destination: ON_NETLIFY, signIn: "saved", trust: {} };
const HANDLE = "8d2c1f0e-1111-4222-8333-444455556666";
const OTHER_HANDLE = "9e3d2a1f-1111-4222-8333-444455556666";

/** `ON_NETLIFY` saved again with its saved sign-in, to a new site Netlify names. */
const TO_NEW_SITE = {
  name: "On Netlify",
  site: { create: undefined },
  signIn: { keep: true },
} as const;

/** The web host destination `LIVE`, as its form saves it. */
const LIVE_SAVED = {
  name: "Live",
  destination: LIVE_SETTINGS,
  signIn: { keep: true },
  trust: {},
} as const;

/** What making a Netlify site answers. */
type NetlifyCreated = Awaited<ReturnType<NetlifySaveCalls["createSite"]>>;

/** What listing a sign-in's Netlify sites answers. */
type NetlifyListed = Awaited<ReturnType<NetlifySaveCalls["sites"]>>;

/** Another site Netlify makes on request, beside `MADE`. */
const OTHER_MADE = { id: "7c6b5a49-1111-4222-8333-444455556666", name: "calm-fox-3c4d" };

/** A new Netlify destination, saved to a new site of the account signed in with `HANDLE`. */
const NEW_SITE = { name: "Shop", site: { create: undefined }, signIn: { handle: HANDLE } };

/** Lets every call that has answered be taken in. */
const settle = () => new Promise((done) => setTimeout(done, 0));

/** The controller over `listed`, opened unless `open` is false, with every dep a spy. */
async function setUp(
  listed: ListedDestination[] = [LISTED],
  {
    open = true,
    netlify = fakeNetlifySaves(),
  }: { open?: boolean; netlify?: ReturnType<typeof fakeNetlifySaves> } = {},
) {
  const publish = fakePublish(listed);
  const deps = {
    publish,
    netlify,
    sessionId: () => SESSION,
    notify: vi.fn<DestinationsControllerDeps["notify"]>(),
    notifyClosed: vi.fn<DestinationsControllerDeps["notifyClosed"]>(),
    onListed: vi.fn<DestinationsControllerDeps["onListed"]>(),
    onSaved: vi.fn<DestinationsControllerDeps["onSaved"]>(),
  };
  const controller = createDestinationsController(deps);
  if (open) {
    controller.open();
    await settle();
  }
  return { controller, ...deps, state: () => controller.state.getState() };
}

describe("the Publish dialog's destinations, without React (#2010)", () => {
  describe("the list", () => {
    it("is loading until it's read as the dialog opens, then ready, and tells the window", async () => {
      const { controller, publish, onListed, state } = await setUp([LISTED], { open: false });
      expect(state().listed).toEqual({ status: "loading" });
      expect(publish.destinations).not.toHaveBeenCalled();

      controller.open();
      await settle();

      expect(publish.destinations).toHaveBeenCalledWith(SESSION);
      expect(state().listed).toEqual({ status: "ready", value: [LISTED] });
      expect(state().reads).toBe(1);
      expect(onListed).toHaveBeenCalledWith([LIVE]);
    });

    it("is failed when main can't read it, or the call fails, and says so once (#1014)", async () => {
      const { controller, publish, notify, onListed, state } = await setUp([], { open: false });
      publish.destinations.mockResolvedValueOnce({ status: "failed", reason: "no-keychain" });
      controller.open();
      await settle();
      expect(state().listed).toEqual({ status: "failed" });
      expect(state().reads).toBe(1);
      expect(notify).toHaveBeenCalledExactlyOnceWith(t("publish.destinations.failed.no-keychain"));
      expect(onListed).not.toHaveBeenCalled();

      controller.close();
      publish.destinations.mockRejectedValueOnce(new Error("gone"));
      controller.open();
      await settle();
      expect(state().listed).toEqual({ status: "failed" });
      // Answered all the same (#2474): a focus waiting for this read doesn't wait on.
      expect(state().reads).toBe(2);
      expect(notify).toHaveBeenLastCalledWith(t("publish.destinations.failed.unknown"));
    });

    it("keeps the last list while it's read again as the dialog opens", async () => {
      const { controller, publish, state } = await setUp();
      controller.close();
      const again = Promise.withResolvers<Awaited<ReturnType<PublishApi["destinations"]>>>();
      publish.destinations.mockReturnValueOnce(again.promise);
      controller.open();
      expect(state().listed).toEqual({ status: "ready", value: [LISTED] });
      again.resolve({ status: "listed", destinations: [] });
      await settle();
      expect(state().listed).toEqual({ status: "ready", value: [] });
    });

    it("keeps only the latest read's answer: one the dialog closed on changes nothing", async () => {
      const { controller, publish, notify, onListed, state } = await setUp([], { open: false });
      const first = Promise.withResolvers<Awaited<ReturnType<PublishApi["destinations"]>>>();
      publish.destinations.mockReturnValueOnce(first.promise);
      controller.open();
      controller.close();
      first.resolve({ status: "failed", reason: "unknown" });
      await settle();
      expect(state().listed).toEqual({ status: "loading" });
      expect(state().reads).toBe(0);
      expect(notify).not.toHaveBeenCalled();
      expect(onListed).not.toHaveBeenCalled();
    });

    it("keeps only the latest read's answer: one a later read overtook changes nothing (#2499)", async () => {
      const { controller, publish, notify, onListed, state } = await setUp([LISTED], {
        open: false,
      });
      const first = Promise.withResolvers<Awaited<ReturnType<PublishApi["destinations"]>>>();
      publish.destinations.mockReturnValueOnce(first.promise);
      controller.open();
      controller.remove(LISTED);
      await settle();
      expect(state().listed).toEqual({ status: "ready", value: [] });
      first.reject(new Error("gone"));
      await settle();
      expect(state().listed).toEqual({ status: "ready", value: [] });
      expect(state().reads).toBe(1);
      expect(notify).not.toHaveBeenCalled();
      expect(onListed).toHaveBeenCalledTimes(1);
    });

    it("chooses the usual first answer again each time the dialog opens (#1750, UR-10)", async () => {
      const { controller, state } = await setUp([]);
      controller.chooseFirst("netlify");
      expect(state().firstAnswer).toBe("netlify");
      controller.close();
      controller.open();
      expect(state().firstAnswer).toBe(USUAL_FIRST_ANSWER);
    });
  });

  describe("editing", () => {
    it("shows a form, and Back leaves it with nothing of it kept", async () => {
      const { controller, publish, state } = await setUp();
      publish.saveDestination.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
      controller.edit({ kind: "file-transfer", listed: LISTED });
      expect(state().editing).toEqual({ kind: "file-transfer", listed: LISTED });
      void controller.save(LIVE_SAVED);
      await settle();
      expect(state().refused).toEqual({ message: t("publish.destinations.failed.unknown") });

      controller.leave();
      expect(state().editing).toBeUndefined();
      expect(state().refused).toBeUndefined();
    });

    it("drops the form and its refusal as the dialog finishes closing (#2474)", async () => {
      const { controller, publish, state } = await setUp();
      publish.saveDestination.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
      controller.edit({ kind: "file-transfer", listed: LISTED });
      void controller.save(LIVE_SAVED);
      await settle();
      expect(state().refused).toBeDefined();

      controller.reset();
      expect(state().editing).toBeUndefined();
      expect(state().refused).toBeUndefined();
    });

    it("sets nothing from a save its form left under way (#2474)", async () => {
      for (const leaving of ["leave", "reset"] as const) {
        const { controller, publish, onSaved, state } = await setUp();
        const saving = Promise.withResolvers<SaveDestinationResult>();
        publish.saveDestination.mockReturnValueOnce(saving.promise);
        controller.edit({ kind: "file-transfer", listed: LISTED });
        void controller.save(LIVE_SAVED);
        controller[leaving]();

        saving.resolve({ status: "saved", destination: LIVE });
        await settle();
        // The focus isn't sent to the row: the person has moved on.
        expect(state().saved).toBeUndefined();
        // Saved all the same: the window is told, and the list read again shows it.
        expect(onSaved).toHaveBeenCalledExactlyOnceWith(LIVE);
        expect(publish.destinations).toHaveBeenCalledTimes(2);
      }
    });

    it("sends one save for two Saves in one form, and a form shown after it saves at once (#2522)", async () => {
      const { controller, publish, state } = await setUp();
      const first = Promise.withResolvers<SaveDestinationResult>();
      publish.saveDestination.mockReturnValueOnce(first.promise);
      controller.edit({ kind: "file-transfer", listed: undefined });
      const saving = controller.save(LIVE_SAVED);
      await controller.save(LIVE_SAVED);
      expect(publish.saveDestination).toHaveBeenCalledOnce();

      // Back, and a new form: its Save goes at once, the first's still under way.
      controller.leave();
      controller.edit({ kind: "file-transfer", listed: undefined });
      publish.saveDestination.mockResolvedValueOnce({ status: "saved", destination: LIVE });
      await controller.save(LIVE_SAVED);
      expect(publish.saveDestination).toHaveBeenCalledTimes(2);
      expect(state().editing).toBeUndefined();

      // The first answers late: it sets nothing in the list now shown.
      first.resolve({ status: "failed", reason: "duplicate" });
      await saving;
      expect(state().refused).toBeUndefined();
    });

    it("reads the list again after a refusal for what it holds, so Back shows it (#2522)", async () => {
      for (const reason of ["duplicate", "full", "no-keychain"] as const) {
        const { controller, publish, state } = await setUp();
        publish.saveDestination.mockResolvedValueOnce({ status: "failed", reason });
        controller.edit({ kind: "file-transfer", listed: undefined });
        const before = publish.destinations.mock.calls.length;
        await controller.save(LIVE_SAVED);
        await settle();
        // Another window's save is in the list now: one read for those, none for the rest.
        expect(publish.destinations.mock.calls.length - before).toBe(
          reason === "no-keychain" ? 0 : 1,
        );
        expect(state().refused).toBeDefined();
      }
    });

    it("lets a form save again once its save is refused (#2522)", async () => {
      const { controller, publish, state } = await setUp();
      publish.saveDestination
        .mockResolvedValueOnce({ status: "failed", reason: "duplicate" })
        .mockResolvedValueOnce({ status: "saved", destination: LIVE });
      controller.edit({ kind: "file-transfer", listed: undefined });
      await controller.save(LIVE_SAVED);
      expect(state().refused).toEqual({ message: t("publish.destinations.failed.duplicate") });
      await controller.save(LIVE_SAVED);
      expect(publish.saveDestination).toHaveBeenCalledTimes(2);
      expect(state().editing).toBeUndefined();
    });

    it("says a refusal for a form that has gone in a toast, not in the next form (#2474)", async () => {
      for (const leaving of ["leave", "reset"] as const) {
        const { controller, publish, notify, state } = await setUp();
        const saving = Promise.withResolvers<SaveDestinationResult>();
        publish.saveDestination.mockReturnValueOnce(saving.promise);
        controller.edit({ kind: "file-transfer", listed: LISTED });
        void controller.save(LIVE_SAVED);
        controller[leaving]();

        saving.resolve({ status: "failed", reason: "no-keychain" });
        await settle();
        // The person started that save: its failure is told, while Publish is open.
        expect(notify).toHaveBeenCalledExactlyOnceWith(
          t("publish.destinations.failed.no-keychain"),
        );
        expect(state().refused).toBeUndefined();
        controller.edit({ kind: "file-transfer", listed: undefined });
        expect(state().refused).toBeUndefined();
      }
    });

    it("says nothing of a refusal for a form that has gone once Publish has closed (#2474)", async () => {
      const { controller, publish, notify, state } = await setUp();
      const saving = Promise.withResolvers<SaveDestinationResult>();
      publish.saveDestination.mockReturnValueOnce(saving.promise);
      controller.edit({ kind: "file-transfer", listed: LISTED });
      void controller.save(LIVE_SAVED);
      controller.close();
      controller.reset();

      saving.resolve({ status: "failed", reason: "no-keychain" });
      await settle();
      expect(notify).not.toHaveBeenCalled();
      expect(state().refused).toBeUndefined();
    });

    it("leaves a form shown after a save's form went as it is, when the save answers (#2474)", async () => {
      const { controller, publish, state } = await setUp();
      const saving = Promise.withResolvers<SaveDestinationResult>();
      publish.saveDestination.mockReturnValueOnce(saving.promise);
      controller.edit({ kind: "file-transfer", listed: LISTED });
      void controller.save(LIVE_SAVED);
      controller.leave();
      controller.edit({ kind: "file-transfer", listed: undefined });

      saving.resolve({ status: "saved", destination: LIVE });
      await settle();
      expect(state().editing).toEqual({ kind: "file-transfer", listed: undefined });
      expect(state().saved).toBeUndefined();
    });
  });

  describe("save", () => {
    it("saves the destination being edited by its id, back to the list read again, and tells the window", async () => {
      const { controller, publish, onSaved, state } = await setUp();
      controller.edit({ kind: "file-transfer", listed: LISTED });
      void controller.save({
        name: "Live",
        destination: LIVE_SETTINGS,
        signIn: { keep: true },
        trust: { hostKey: HOST_KEY },
      });
      await settle();

      expect(publish.saveDestination).toHaveBeenCalledWith(
        SESSION,
        { id: LIVE.id, name: "Live", settings: LIVE_SETTINGS },
        { keep: true },
        { hostKey: HOST_KEY },
      );
      const saved = { ...LIVE, name: "Live" };
      // The focus goes to its row once the read after this one has answered.
      expect(state().saved).toEqual({ id: saved.id, after: 2 });
      expect(onSaved).toHaveBeenCalledWith(saved);
      expect(state().editing).toBeUndefined();
      expect(publish.destinations).toHaveBeenCalledTimes(2);
      expect(state().reads).toBe(2);
    });

    it("adds one with no id", async () => {
      const { controller, publish } = await setUp([]);
      controller.edit({ kind: "file-transfer", listed: undefined });
      void controller.save({
        name: "New",
        destination: LIVE_SETTINGS,
        signIn: { password: "test-only-password" },
        trust: {},
      });
      await settle();
      expect(publish.saveDestination.mock.calls[0]?.[1]).toEqual({
        name: "New",
        settings: LIVE_SETTINGS,
      });
    });

    it("forgets a refusal once a Save in the same form succeeds (#2474)", async () => {
      const { controller, publish, state } = await setUp();
      controller.edit({ kind: "file-transfer", listed: LISTED });
      publish.saveDestination.mockResolvedValueOnce({ status: "failed", reason: "no-keychain" });
      void controller.save(LIVE_SAVED);
      await settle();
      expect(state().refused).toBeDefined();

      void controller.save(LIVE_SAVED);
      await settle();
      expect(state().refused).toBeUndefined();
    });

    it("counts a read that fails as answered, so the focus waiting for it doesn't wait on (#2474)", async () => {
      const { controller, publish, state } = await setUp();
      controller.edit({ kind: "file-transfer", listed: LISTED });
      publish.destinations.mockRejectedValueOnce(new Error("offline"));
      void controller.save(LIVE_SAVED);
      await settle();
      const saved = state().saved;
      expect(saved).toBeDefined();
      expect(state().listed).toEqual({ status: "failed" });
      expect(state().reads).toBe(saved?.after);
    });

    it("says why a save was refused, keeping the form, and nothing elsewhere (#1737)", async () => {
      const { controller, publish, notify, onSaved, state } = await setUp();
      controller.edit({ kind: "file-transfer", listed: LISTED });
      const saved = LIVE_SAVED;
      publish.saveDestination.mockResolvedValueOnce({ status: "failed", reason: "no-keychain" });
      void controller.save(saved);
      await settle();
      expect(state().refused).toEqual({ message: t("publish.destinations.failed.no-keychain") });

      publish.saveDestination.mockResolvedValueOnce({ status: "sign-in-needed" });
      void controller.save(saved);
      await settle();
      expect(state().refused).toEqual({ message: t("publish.destinations.signInNeeded") });
      expect(state().editing).toEqual({ kind: "file-transfer", listed: LISTED });
      expect(notify).not.toHaveBeenCalled();
      expect(onSaved).not.toHaveBeenCalled();
    });

    it("logs a test or a save whose call fails, by code, never the password (#1971)", async () => {
      const logs = watchLogs();
      const { controller, publish, state } = await setUp();
      publish.testSavedDestination.mockRejectedValueOnce(new Error("ECONNRESET sftp://rosa@live"));
      controller.test(LISTED);
      await settle();
      expect(state().tests[LIVE.id]).toEqual({ ok: false, code: "failed" });
      expect(logs.holds("publish.test")).toBe(true);

      publish.saveDestination.mockRejectedValueOnce(new Error("test-only-password"));
      controller.edit({ kind: "file-transfer", listed: undefined });
      void controller.save({
        name: "New",
        destination: LIVE_SETTINGS,
        signIn: { password: "test-only-password" },
        trust: {},
      });
      await settle();
      expect(state().refused).toEqual({ message: t("publish.destinations.failed.unknown") });
      expect(logs.holds("publish.save")).toBe(true);
      expect(logs.holds("test-only-password")).toBe(false);
      expect(logs.holds("rosa@live")).toBe(false);
      logs.stop();
    });
  });

  describe("test", () => {
    it("is testing until main answers, then says what it found", async () => {
      const { controller, publish, state } = await setUp();
      const answer =
        Promise.withResolvers<Awaited<ReturnType<PublishApi["testSavedDestination"]>>>();
      publish.testSavedDestination.mockReturnValueOnce(answer.promise);
      controller.test(LISTED);
      expect(state().tests[LIVE.id]).toBe("testing");
      answer.resolve({ ok: false, code: "unauthorized" });
      await settle();
      expect(publish.testSavedDestination).toHaveBeenCalledWith(SESSION, LIVE.id, LIVE_SETTINGS, {
        hostKey: HOST_KEY,
      });
      expect(state().tests[LIVE.id]).toEqual({ ok: false, code: "unauthorized" });
    });

    it("says a test failed when main couldn't read the destination", async () => {
      const { controller, publish, state } = await setUp();
      publish.testSavedDestination.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
      controller.test(LISTED);
      await settle();
      expect(state().tests[LIVE.id]).toEqual({ ok: false, code: "failed" });
      // The form's own test, of the values it has, the same way.
      publish.testSavedDestination.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
      await expect(controller.testSaved(LIVE.id, LIVE_SETTINGS, {})).resolves.toEqual({
        ok: false,
        code: "failed",
      });
    });

    it("tests a Netlify one through Netlify", async () => {
      const { controller, netlify, state } = await setUp([LISTED_NETLIFY]);
      controller.test(LISTED_NETLIFY);
      await settle();
      expect(netlify.testSaved).toHaveBeenCalledWith(ON_NETLIFY.id);
      expect(state().tests[ON_NETLIFY.id]).toEqual({ ok: true });
    });

    it("shows a test's result in the opening it was run in only (#2581)", async () => {
      const { controller, publish, state } = await setUp();
      const answer =
        Promise.withResolvers<Awaited<ReturnType<PublishApi["testSavedDestination"]>>>();
      publish.testSavedDestination.mockReturnValueOnce(answer.promise);
      controller.test(LISTED);
      // Closed while it tests, and opened again: main still tests it.
      controller.close();
      controller.open();
      expect(state().tests[LIVE.id]).toBeUndefined();

      answer.resolve({ ok: true });
      await settle();
      expect(state().tests[LIVE.id]).toBeUndefined();
    });

    it("forgets the last opening's results as it opens again (#2581)", async () => {
      const { controller, publish, state } = await setUp();
      publish.testSavedDestination.mockResolvedValueOnce({ ok: false, code: "unauthorized" });
      controller.test(LISTED);
      await settle();
      expect(state().tests[LIVE.id]).toEqual({ ok: false, code: "unauthorized" });

      controller.close();
      controller.open();
      expect(state().tests).toEqual({});
    });

    it("keeps a test running across the list read again after a removal (#2581)", async () => {
      const { controller, publish, state } = await setUp([LISTED, LISTED_NETLIFY]);
      const answer =
        Promise.withResolvers<Awaited<ReturnType<PublishApi["testSavedDestination"]>>>();
      publish.testSavedDestination.mockReturnValueOnce(answer.promise);
      controller.test(LISTED);
      controller.remove(LISTED_NETLIFY);
      await settle();
      expect(publish.destinations).toHaveBeenCalledTimes(2);

      answer.resolve({ ok: true });
      await settle();
      expect(state().tests[LIVE.id]).toEqual({ ok: true });
    });
  });

  describe("remove", () => {
    it("asks first, and removes once answered, the list read again", async () => {
      const { controller, publish, state } = await setUp();
      controller.askRemove(LISTED);
      expect(state().removing).toBe(LISTED);
      controller.cancelRemove();
      expect(state().removing).toBeUndefined();
      expect(publish.removeDestination).not.toHaveBeenCalled();

      controller.askRemove(LISTED);
      controller.remove(LISTED);
      expect(state().removing).toBeUndefined();
      await settle();
      expect(publish.removeDestination).toHaveBeenCalledWith(SESSION, LIVE.id);
      expect(state().listed).toEqual({ status: "ready", value: [] });
    });

    it("says a removal failed, by main's reason or as unknown when the call fails", async () => {
      const { controller, publish, notify } = await setUp();
      publish.removeDestination.mockResolvedValueOnce({ status: "failed", reason: "no-keychain" });
      controller.remove(LISTED);
      await settle();
      expect(notify).toHaveBeenLastCalledWith(t("publish.destinations.failed.no-keychain"));

      publish.removeDestination.mockRejectedValueOnce(new Error("gone"));
      controller.remove(LISTED);
      await settle();
      expect(notify).toHaveBeenLastCalledWith(t("publish.destinations.failed.unknown"));
    });
  });

  describe("a Netlify save (4.4b)", () => {
    it("makes a new site Netlify names, then saves it by that name", async () => {
      const { controller, netlify, onSaved } = await setUp([]);
      controller.edit({ kind: "netlify", listed: undefined });
      void controller.saveNetlify({ ...NEW_SITE, name: t("publish.netlify.defaultName") });
      await settle();
      expect(netlify.createSite).toHaveBeenCalledWith({ handle: HANDLE }, undefined);
      expect(netlify.save).toHaveBeenCalledWith(
        { name: MADE.name, site: MADE },
        { handle: HANDLE },
      );
      expect(onSaved).toHaveBeenCalled();
    });

    /** How asking for a new site can fail, with what's said, and whether it may be there. */
    const FAILS = [
      ["timeout", "publish.netlify.createTimedOut", true],
      ["network", "publish.netlify.createUnsure", true],
      ["failed", "publish.netlify.createUnsure", true],
      ["throws", "publish.netlify.createUnsure", true],
      ["rate-limited", "publish.netlify.failed.rate-limited", false],
      ["signed-out", "publish.netlify.failed.signed-out", false],
      ["unauthorized", "publish.netlify.failed.unauthorized", false],
    ] as const;
    type Fail = (typeof FAILS)[number][0];
    const end = (creating: PromiseWithResolvers<NetlifyCreated>, fail: Fail) => {
      if (fail === "throws") creating.reject(new Error("gone"));
      else creating.resolve({ status: "failed", reason: fail });
    };

    it.each(FAILS)(
      "says why a new site failed (%s), and has its form look when it may be there (#3138)",
      async (fail, said, mayBeMade) => {
        const logs = watchLogs();
        const netlify = fakeNetlifySaves();
        const creating = Promise.withResolvers<NetlifyCreated>();
        netlify.createSite.mockReturnValueOnce(creating.promise);
        const { controller, state } = await setUp([], { netlify });
        controller.edit({ kind: "netlify", listed: undefined });
        void controller.saveNetlify(NEW_SITE);
        end(creating, fail);
        await settle();
        expect(state().refused).toEqual({ message: t(said) });
        expect(state().unsureSites).toBe(mayBeMade ? 1 : 0);
        expect(netlify.save).not.toHaveBeenCalled();
        logs.stop();
      },
    );

    it.each(FAILS)(
      "has the form shown look when one left fails to make a site that may be there: %s (#3138)",
      async (fail, said, mayBeMade) => {
        const logs = watchLogs();
        const netlify = fakeNetlifySaves();
        const creating = Promise.withResolvers<NetlifyCreated>();
        netlify.createSite.mockReturnValueOnce(creating.promise);
        const { controller, notify, state } = await setUp([], { netlify });
        controller.edit({ kind: "netlify", listed: undefined });
        void controller.saveNetlify(NEW_SITE);
        controller.leave();
        controller.edit({ kind: "netlify", listed: undefined });
        end(creating, fail);
        await settle();
        expect(state().unsureSites).toBe(mayBeMade ? 1 : 0);
        expect(notify).toHaveBeenCalledExactlyOnceWith(t(said));
        expect(state().refused).toBeUndefined();
        logs.stop();
      },
    );

    it("says a site may be there though Publish has closed, but not once the site has (#3138)", async () => {
      for (const [ending, fail, times] of [
        ["close", "timeout", 1],
        // Certainly not made: dropped, as any other refusal is.
        ["close", "rate-limited", 0],
        ["dispose", "timeout", 0],
      ] as const) {
        const netlify = fakeNetlifySaves();
        const creating = Promise.withResolvers<NetlifyCreated>();
        netlify.createSite.mockReturnValueOnce(creating.promise);
        const { controller, notify, notifyClosed } = await setUp([], { netlify });
        controller.edit({ kind: "netlify", listed: undefined });
        void controller.saveNetlify(NEW_SITE);
        // Joined by a second form, left too: said once.
        controller.leave();
        controller.edit({ kind: "netlify", listed: undefined });
        void controller.saveNetlify(NEW_SITE);
        controller.close();
        controller.reset();
        if (ending === "dispose") controller.dispose();
        end(creating, fail);
        await settle();
        expect(notifyClosed).toHaveBeenCalledTimes(times);
        expect(notify).not.toHaveBeenCalled();
        expect(netlify.createSite).toHaveBeenCalledOnce();
      }
    });

    it("says it in a notice, not in the form, as Publish fades (#3138)", async () => {
      const netlify = fakeNetlifySaves();
      const creating = Promise.withResolvers<NetlifyCreated>();
      netlify.createSite.mockReturnValueOnce(creating.promise);
      const { controller, notifyClosed, state } = await setUp([], { netlify });
      controller.edit({ kind: "netlify", listed: undefined });
      void controller.saveNetlify(NEW_SITE);
      // Closed, its form still drawn until it has faded.
      controller.close();
      end(creating, "timeout");
      await settle();
      expect(notifyClosed).toHaveBeenCalledExactlyOnceWith(t("publish.netlify.createTimedOut"));
      expect(state().refused).toBeUndefined();
    });

    it.each([
      ["the same sign-in", { handle: HANDLE }],
      ["another sign-in", { handle: OTHER_HANDLE }],
    ] as const)(
      "says it once when a save in the form shown waited for it: %s (#3138)",
      async (_, signIn) => {
        const netlify = fakeNetlifySaves();
        const creating = Promise.withResolvers<NetlifyCreated>();
        netlify.createSite.mockReturnValueOnce(creating.promise);
        const { controller, notify, state } = await setUp([], { netlify });
        controller.edit({ kind: "netlify", listed: undefined });
        void controller.saveNetlify(NEW_SITE);
        controller.leave();
        controller.edit({ kind: "netlify", listed: undefined });
        void controller.saveNetlify({ ...NEW_SITE, signIn });
        end(creating, "network");
        await settle();
        expect(state().refused).toEqual({ message: t("publish.netlify.createUnsure") });
        expect(notify).not.toHaveBeenCalled();
      },
    );

    it("still says it when the save that waited found another site to use (#3144)", async () => {
      const netlify = fakeNetlifySaves();
      // One made and kept, its save refused; then another, under a sign-in that can't see it.
      netlify.save.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
      const { controller, notify } = await setUp([], { netlify });
      controller.edit({ kind: "netlify", listed: undefined });
      await controller.saveNetlify(NEW_SITE);
      const kept = await netlify.createSite.mock.results[0]?.value;
      controller.leave();
      controller.edit({ kind: "netlify", listed: undefined });
      const creating = Promise.withResolvers<NetlifyCreated>();
      netlify.createSite.mockReturnValueOnce(creating.promise);
      netlify.sites.mockResolvedValueOnce({ status: "listed", sites: [] });
      void controller.saveNetlify({ ...NEW_SITE, signIn: { handle: OTHER_HANDLE } });
      await settle();
      expect(netlify.createSite).toHaveBeenCalledTimes(2);
      controller.leave();
      controller.edit({ kind: "netlify", listed: undefined });
      netlify.sites.mockResolvedValueOnce({ status: "listed", sites: [kept.site] });
      const again = { handle: "third-handle" };
      void controller.saveNetlify({ ...NEW_SITE, signIn: again });
      end(creating, "timeout");
      await settle();
      expect(netlify.save).toHaveBeenLastCalledWith(
        expect.objectContaining({ site: kept.site }),
        again,
      );
      expect(notify).toHaveBeenCalledExactlyOnceWith(t("publish.netlify.createTimedOut"));
    });

    it("still says why the first wasn't made when the save that waited makes its own (#3138)", async () => {
      const netlify = fakeNetlifySaves();
      const creating = Promise.withResolvers<NetlifyCreated>();
      netlify.createSite.mockReturnValueOnce(creating.promise);
      const { controller, notify } = await setUp([], { netlify });
      controller.edit({ kind: "netlify", listed: undefined });
      void controller.saveNetlify(NEW_SITE);
      controller.leave();
      controller.edit({ kind: "netlify", listed: undefined });
      void controller.saveNetlify({ ...NEW_SITE, signIn: { handle: OTHER_HANDLE } });
      end(creating, "rate-limited");
      await settle();
      expect(notify).toHaveBeenCalledExactlyOnceWith(t("publish.netlify.failed.rate-limited"));
      expect(netlify.createSite).toHaveBeenCalledTimes(2);
    });

    it("makes a new site once: a second Save, or one after a failed save, uses it (#826 review)", async () => {
      const netlify = fakeNetlifySaves();
      netlify.save.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
      const { controller, onSaved, state } = await setUp([], { netlify });
      controller.edit({ kind: "netlify", listed: undefined });

      // Twice at once: one save. It fails, keeping the site it made.
      void controller.saveNetlify(NEW_SITE);
      void controller.saveNetlify(NEW_SITE);
      await settle();
      expect(netlify.createSite).toHaveBeenCalledOnce();
      expect(netlify.save).toHaveBeenCalledOnce();
      expect(state().refused).toEqual({ message: t("publish.destinations.failed.unknown") });
      expect(onSaved).not.toHaveBeenCalled();

      // Save again: the site made is used, and no other is made.
      void controller.saveNetlify(NEW_SITE);
      await settle();
      expect(netlify.createSite).toHaveBeenCalledOnce();
      expect(netlify.save).toHaveBeenCalledTimes(2);
      expect(netlify.save).toHaveBeenLastCalledWith(
        { name: "Shop", site: MADE },
        { handle: HANDLE },
      );
      expect(onSaved).toHaveBeenCalledOnce();

      // Saved: the next new site is made afresh.
      controller.edit({ kind: "netlify", listed: undefined });
      void controller.saveNetlify(NEW_SITE);
      await settle();
      expect(netlify.createSite).toHaveBeenCalledTimes(2);
    });

    it("makes another site once the sign-in or name asked for changes", async () => {
      const netlify = fakeNetlifySaves();
      netlify.save.mockResolvedValue({ status: "failed", reason: "unknown" });
      const { controller } = await setUp([], { netlify });
      controller.edit({ kind: "netlify", listed: undefined });
      void controller.saveNetlify(NEW_SITE);
      await settle();
      void controller.saveNetlify({ ...NEW_SITE, site: { create: "rosas-bakery" } });
      await settle();
      expect(netlify.createSite).toHaveBeenCalledTimes(2);
      expect(netlify.createSite).toHaveBeenLastCalledWith({ handle: HANDLE }, "rosas-bakery");

      void controller.saveNetlify({ ...NEW_SITE, signIn: { handle: OTHER_HANDLE } });
      await settle();
      expect(netlify.createSite).toHaveBeenCalledTimes(3);
      expect(netlify.createSite).toHaveBeenLastCalledWith({ handle: OTHER_HANDLE }, undefined);
    });

    it("keeps a site made, though its form has gone, for the same saved sign-in and name (#2474)", async () => {
      // An edited destination asking for a new site, with its saved sign-in: the same in each form.
      const account = { saved: ON_NETLIFY.id };
      for (const leaving of ["leave", "reset"] as const) {
        const netlify = fakeNetlifySaves();
        netlify.save.mockResolvedValue({ status: "failed", reason: "unknown" });
        const creating = Promise.withResolvers<NetlifyCreated>();
        netlify.createSite.mockReturnValueOnce(creating.promise);
        const { controller } = await setUp([LISTED_NETLIFY], { netlify });
        controller.edit({ kind: "netlify", listed: LISTED_NETLIFY });
        void controller.saveNetlify(TO_NEW_SITE);
        controller[leaving]();
        creating.resolve({ status: "created", site: MADE });
        await settle();
        // Made, but nothing saved for a form the person left: the site waits for a retry.
        expect(netlify.createSite).toHaveBeenCalledWith(account, undefined);
        expect(netlify.save).not.toHaveBeenCalled();

        // Tried again in a new form, after leaving another: the site made is used, not another.
        controller.edit({ kind: "netlify", listed: LISTED_NETLIFY });
        controller[leaving]();
        controller.edit({ kind: "netlify", listed: LISTED_NETLIFY });
        void controller.saveNetlify(TO_NEW_SITE);
        await settle();
        expect(netlify.createSite).toHaveBeenCalledOnce();
        expect(netlify.save).toHaveBeenCalledExactlyOnceWith(
          { id: ON_NETLIFY.id, name: "On Netlify", site: MADE },
          { keep: true },
        );
      }
    });

    it("makes one site for a form left while it was being made and the next form's Save (#2474)", async () => {
      const netlify = fakeNetlifySaves();
      const creating = Promise.withResolvers<NetlifyCreated>();
      netlify.createSite.mockReturnValueOnce(creating.promise);
      const { controller, state } = await setUp([LISTED_NETLIFY], { netlify });
      controller.edit({ kind: "netlify", listed: LISTED_NETLIFY });
      void controller.saveNetlify(TO_NEW_SITE);
      controller.leave();
      controller.edit({ kind: "netlify", listed: LISTED_NETLIFY });
      // Saved again while the site is still being made: it waits for that one.
      void controller.saveNetlify({ ...TO_NEW_SITE, name: "Shop" });
      creating.resolve({ status: "created", site: MADE });
      await settle();

      expect(netlify.createSite).toHaveBeenCalledOnce();
      // Only the form shown now saves: the left one's values don't overwrite it.
      expect(netlify.save).toHaveBeenCalledExactlyOnceWith(
        { id: ON_NETLIFY.id, name: "Shop", site: MADE },
        { keep: true },
      );
      expect(state().saved).toEqual({ id: ON_NETLIFY.id, after: 2 });
    });

    it("says a site couldn't be made for a form that has gone in a toast (#2474)", async () => {
      const netlify = fakeNetlifySaves();
      const creating = Promise.withResolvers<NetlifyCreated>();
      netlify.createSite.mockReturnValueOnce(creating.promise);
      const { controller, notify, state } = await setUp([], { netlify });
      controller.edit({ kind: "netlify", listed: undefined });
      void controller.saveNetlify(NEW_SITE);
      controller.leave();
      creating.resolve({ status: "failed", reason: "network" });
      await settle();
      expect(notify).toHaveBeenCalledExactlyOnceWith(t("publish.netlify.createUnsure"));
      expect(state().refused).toBeUndefined();
    });

    it("drops only the site a save used, keeping one made for another name (#2474)", async () => {
      const netlify = fakeNetlifySaves();
      netlify.save.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
      const { controller } = await setUp([LISTED_NETLIFY], { netlify });
      controller.edit({ kind: "netlify", listed: LISTED_NETLIFY });
      void controller.saveNetlify(TO_NEW_SITE);
      await settle();
      // Saved to a site asked for by name: the unnamed one made before is still kept.
      const named = { ...OTHER_MADE, name: "rosas-bakery" };
      netlify.createSite.mockResolvedValueOnce({ status: "created", site: named });
      void controller.saveNetlify({ ...TO_NEW_SITE, site: { create: "rosas-bakery" } });
      await settle();
      expect(netlify.createSite).toHaveBeenCalledTimes(2);

      controller.edit({ kind: "netlify", listed: LISTED_NETLIFY });
      void controller.saveNetlify(TO_NEW_SITE);
      await settle();
      expect(netlify.createSite).toHaveBeenCalledTimes(2);
    });

    it("keeps no site made once the dialog has gone, made before or after (#2474)", async () => {
      for (const madeBefore of [true, false]) {
        const netlify = fakeNetlifySaves();
        netlify.save.mockResolvedValue({ status: "failed", reason: "unknown" });
        const creating = Promise.withResolvers<NetlifyCreated>();
        netlify.createSite.mockReturnValueOnce(creating.promise);
        const { controller } = await setUp([], { netlify });
        controller.edit({ kind: "netlify", listed: undefined });
        void controller.saveNetlify(NEW_SITE);
        if (madeBefore) {
          creating.resolve({ status: "created", site: MADE });
          await settle();
        }
        controller.dispose();
        creating.resolve({ status: "created", site: MADE });
        await settle();

        // Drawn again, as React's Strict Mode does: a site of its own.
        controller.open();
        controller.edit({ kind: "netlify", listed: undefined });
        void controller.saveNetlify(NEW_SITE);
        await settle();
        expect(netlify.createSite).toHaveBeenCalledTimes(2);
      }
    });

    // The same destination, to the same site: nothing to wait for (#2523).
    it("lets a form shown after one left saving save at once (#2474)", async () => {
      const netlify = fakeNetlifySaves();
      const saving = Promise.withResolvers<SaveDestinationResult>();
      netlify.save.mockReturnValueOnce(saving.promise);
      const { controller } = await setUp([LISTED_NETLIFY], { netlify });
      controller.edit({ kind: "netlify", listed: LISTED_NETLIFY });
      void controller.saveNetlify(TO_NEW_SITE);
      await settle();
      expect(netlify.save).toHaveBeenCalledOnce();

      controller.reset();
      controller.edit({ kind: "netlify", listed: LISTED_NETLIFY });
      void controller.saveNetlify(TO_NEW_SITE);
      await settle();
      expect(netlify.save).toHaveBeenCalledTimes(2);
      saving.resolve({ status: "failed", reason: "unknown" });
    });

    it("says why a site couldn't be made, saving nothing", async () => {
      const netlify = fakeNetlifySaves();
      netlify.createSite.mockResolvedValueOnce({ status: "failed", reason: "network" });
      const { controller, state } = await setUp([], { netlify });
      controller.edit({ kind: "netlify", listed: undefined });
      void controller.saveNetlify(NEW_SITE);
      await settle();
      expect(state().refused).toEqual({ message: t("publish.netlify.createUnsure") });
      expect(netlify.save).not.toHaveBeenCalled();
    });

    it("saves an edited one with its saved sign-in, to a site of the account", async () => {
      const { controller, netlify, state } = await setUp([LISTED_NETLIFY]);
      controller.edit({ kind: "netlify", listed: LISTED_NETLIFY });
      const site = { id: "3d3f0a5e-1111-4222-8333-444455556666", name: "rosas-bakery" };
      void controller.saveNetlify({ name: "On Netlify", site, signIn: { keep: true } });
      await settle();
      expect(netlify.createSite).not.toHaveBeenCalled();
      expect(netlify.save).toHaveBeenCalledWith(
        { id: ON_NETLIFY.id, name: "On Netlify", site },
        { keep: true },
      );
      expect(state().saved).toEqual({ id: ON_NETLIFY.id, after: 2 });
    });

    it("logs a save whose call fails, and says the destinations couldn't be changed", async () => {
      const failures: string[] = [];
      setFailureLog(async (context) => {
        failures.push(context);
      });
      const netlify = fakeNetlifySaves();
      netlify.save.mockRejectedValueOnce(new Error("offline"));
      const { controller, state } = await setUp([], { netlify });
      controller.edit({ kind: "netlify", listed: undefined });
      void controller.saveNetlify(NEW_SITE);
      await settle();
      expect(failures).toContain("publish.netlify.save");
      expect(state().refused).toEqual({ message: t("publish.destinations.failed.unknown") });
      // One save at a time, not none: the next goes ahead.
      void controller.saveNetlify(NEW_SITE);
      await settle();
      expect(netlify.save).toHaveBeenCalledTimes(2);
    });

    describe("a site made under another sign-in (#2523)", () => {
      const AGAIN = { ...NEW_SITE, signIn: { handle: OTHER_HANDLE } };

      /** A new destination's save refused once its site was made, then its form left. */
      async function refusedOnce(leaving: "leave" | "reset" = "leave") {
        const netlify = fakeNetlifySaves();
        netlify.save.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
        netlify.sites.mockResolvedValue({ status: "listed", sites: [MADE] });
        const all = await setUp([], { netlify });
        all.controller.edit({ kind: "netlify", listed: undefined });
        void all.controller.saveNetlify(NEW_SITE);
        await settle();
        expect(netlify.createSite).toHaveBeenCalledOnce();
        // Nothing was kept before it, so nothing was listed.
        expect(netlify.sites).not.toHaveBeenCalled();
        all.controller[leaving]();
        all.controller.edit({ kind: "netlify", listed: undefined });
        return all;
      }

      /** A new destination's form left while its site was still being made, and another shown. */
      async function leftWhileMaking() {
        const netlify = fakeNetlifySaves();
        const creating = Promise.withResolvers<NetlifyCreated>();
        netlify.createSite.mockReturnValueOnce(creating.promise);
        const all = await setUp([], { netlify });
        all.controller.edit({ kind: "netlify", listed: undefined });
        void all.controller.saveNetlify(NEW_SITE);
        all.controller.leave();
        all.controller.edit({ kind: "netlify", listed: undefined });
        return { creating, ...all };
      }

      it("is used by a later form whose sign-in reaches it, after Back or Publish closing", async () => {
        for (const leaving of ["leave", "reset"] as const) {
          const { controller, netlify } = await refusedOnce(leaving);
          void controller.saveNetlify(AGAIN);
          await settle();
          expect(netlify.sites).toHaveBeenCalledExactlyOnceWith({ handle: OTHER_HANDLE });
          expect(netlify.createSite).toHaveBeenCalledOnce();
          expect(netlify.save).toHaveBeenLastCalledWith(
            { name: "Shop", site: MADE },
            { handle: OTHER_HANDLE },
          );
        }
      });

      it("is used after signing in again in the same form", async () => {
        const netlify = fakeNetlifySaves();
        netlify.save.mockResolvedValueOnce({ status: "sign-in-needed" });
        netlify.sites.mockResolvedValue({ status: "listed", sites: [MADE] });
        const { controller, onSaved } = await setUp([], { netlify });
        controller.edit({ kind: "netlify", listed: undefined });
        void controller.saveNetlify(NEW_SITE);
        await settle();
        void controller.saveNetlify(AGAIN);
        await settle();
        expect(netlify.createSite).toHaveBeenCalledOnce();
        expect(onSaved).toHaveBeenCalledOnce();
      });

      it("isn't used by a sign-in that doesn't reach it, which makes its own", async () => {
        const { controller, netlify } = await refusedOnce();
        netlify.sites.mockResolvedValue({ status: "listed", sites: [OTHER_MADE] });
        void controller.saveNetlify(AGAIN);
        await settle();
        expect(netlify.createSite).toHaveBeenCalledTimes(2);
        expect(netlify.createSite).toHaveBeenLastCalledWith({ handle: OTHER_HANDLE }, undefined);
      });

      it("is remembered under the new sign-in, so another refusal lists nothing again", async () => {
        const { controller, netlify, onSaved } = await refusedOnce();
        netlify.save.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
        void controller.saveNetlify(AGAIN);
        await settle();
        void controller.saveNetlify(AGAIN);
        await settle();
        expect(netlify.sites).toHaveBeenCalledOnce();
        expect(netlify.createSite).toHaveBeenCalledOnce();
        expect(onSaved).toHaveBeenCalledOnce();
      });

      it("is the latest made of those the sign-in reaches, found with one listing", async () => {
        const third = { ...NEW_SITE, signIn: { handle: "third-handle" } };
        for (const [reached, used] of [
          [[MADE, OTHER_MADE], OTHER_MADE],
          [[MADE], MADE],
        ] as const) {
          const { controller, netlify } = await refusedOnce();
          netlify.save.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
          netlify.sites.mockResolvedValueOnce({ status: "listed", sites: [] });
          netlify.createSite.mockResolvedValueOnce({ status: "created", site: OTHER_MADE });
          void controller.saveNetlify(AGAIN);
          await settle();
          expect(netlify.createSite).toHaveBeenCalledTimes(2);

          netlify.sites.mockClear();
          netlify.sites.mockResolvedValue({ status: "listed", sites: reached });
          void controller.saveNetlify(third);
          await settle();
          expect(netlify.sites).toHaveBeenCalledOnce();
          expect(netlify.createSite).toHaveBeenCalledTimes(2);
          expect(netlify.save).toHaveBeenLastCalledWith({ name: "Shop", site: used }, third.signIn);
        }
      });

      it("is waited for while it's still being made", async () => {
        const { controller, creating, netlify } = await leftWhileMaking();
        netlify.sites.mockResolvedValue({ status: "listed", sites: [MADE] });
        void controller.saveNetlify(AGAIN);
        await settle();
        expect(netlify.sites).not.toHaveBeenCalled();
        creating.resolve({ status: "created", site: MADE });
        await settle();
        expect(netlify.createSite).toHaveBeenCalledOnce();
        expect(netlify.save).toHaveBeenCalledExactlyOnceWith(
          { name: "Shop", site: MADE },
          { handle: OTHER_HANDLE },
        );
      });

      it("that couldn't be made after all leaves this form to make its own, saying nothing in it", async () => {
        for (const [fail, , mayBeMade] of FAILS) {
          if (mayBeMade) continue;
          const { controller, creating, netlify, state } = await leftWhileMaking();
          const refusals: unknown[] = [];
          controller.state.subscribe(({ refused }) => refusals.push(refused));
          void controller.saveNetlify(AGAIN);
          end(creating, fail);
          await settle();
          expect(netlify.createSite).toHaveBeenCalledTimes(2);
          expect(netlify.save).toHaveBeenCalledOnce();
          expect(refusals.every((refused) => refused === undefined)).toBe(true);
          expect(state().editing).toBeUndefined();
        }
      });

      it("that may be there after all stops this form making a second, for it to look (#3138)", async () => {
        const logs = watchLogs();
        for (const [fail, said, mayBeMade] of FAILS) {
          if (!mayBeMade) continue;
          const { controller, creating, netlify, state } = await leftWhileMaking();
          void controller.saveNetlify(AGAIN);
          await settle();
          end(creating, fail);
          await settle();
          expect(netlify.createSite).toHaveBeenCalledOnce();
          expect(netlify.save).not.toHaveBeenCalled();
          expect(state().refused).toEqual({ message: t(said) });
          expect(state().unsureSites).toBe(1);

          // Looked for, and pressed again: this form's own.
          void controller.saveNetlify(AGAIN);
          await settle();
          expect(netlify.createSite).toHaveBeenCalledTimes(2);
          expect(netlify.save).toHaveBeenCalledOnce();
        }
        logs.stop();
      });

      it("makes none for a form left while it waits for one that then couldn't be made", async () => {
        const { controller, creating, netlify } = await leftWhileMaking();
        void controller.saveNetlify(AGAIN);
        controller.leave();
        creating.resolve({ status: "failed", reason: "rate-limited" });
        await settle();
        expect(netlify.createSite).toHaveBeenCalledOnce();
        expect(netlify.save).not.toHaveBeenCalled();
      });

      it("makes nothing, and says why, while the sign-in's sites can't be listed", async () => {
        const { controller, netlify, state } = await refusedOnce();
        netlify.sites.mockResolvedValueOnce({ status: "failed", reason: "network" });
        void controller.saveNetlify(AGAIN);
        await settle();
        expect(state().refused).toEqual({ message: t("publish.netlify.failed.network") });
        expect(netlify.createSite).toHaveBeenCalledOnce();
        expect(netlify.save).toHaveBeenCalledOnce();

        // Listed on the next try: the site made is used.
        void controller.saveNetlify(AGAIN);
        await settle();
        expect(netlify.createSite).toHaveBeenCalledOnce();
        expect(netlify.save).toHaveBeenCalledTimes(2);
      });

      it("makes, saves and says nothing for a form left while the sites are listed", async () => {
        const answers: NetlifyListed[] = [
          { status: "listed", sites: [] },
          { status: "listed", sites: [MADE] },
          { status: "failed", reason: "network" },
        ];
        for (const answer of answers) {
          const { controller, netlify, notify } = await refusedOnce();
          const listing = Promise.withResolvers<NetlifyListed>();
          netlify.sites.mockReturnValueOnce(listing.promise);
          void controller.saveNetlify(AGAIN);
          await settle();
          controller.leave();
          listing.resolve(answer);
          await settle();
          expect(netlify.createSite).toHaveBeenCalledOnce();
          expect(netlify.save).toHaveBeenCalledOnce();
          expect(notify).not.toHaveBeenCalled();
        }
      });

      it("isn't used once a form since left saves to it while the sites are listed", async () => {
        const netlify = fakeNetlifySaves();
        const saving = Promise.withResolvers<SaveDestinationResult>();
        netlify.save.mockReturnValueOnce(saving.promise);
        const listing = Promise.withResolvers<NetlifyListed>();
        netlify.sites.mockReturnValueOnce(listing.promise);
        const { controller } = await setUp([], { netlify });
        controller.edit({ kind: "netlify", listed: undefined });
        void controller.saveNetlify(NEW_SITE);
        await settle();
        controller.leave();
        controller.edit({ kind: "netlify", listed: undefined });
        void controller.saveNetlify({ ...AGAIN, name: "Second shop" });
        await settle();
        expect(netlify.sites).toHaveBeenCalledOnce();

        saving.resolve({
          status: "saved",
          destination: { id: ON_NETLIFY.id, name: "Shop", kind: "netlify", siteId: MADE.id },
        });
        await settle();
        netlify.createSite.mockResolvedValueOnce({ status: "created", site: OTHER_MADE });
        listing.resolve({ status: "listed", sites: [MADE] });
        await settle();
        expect(netlify.save).toHaveBeenLastCalledWith(
          { name: "Second shop", site: OTHER_MADE },
          { handle: OTHER_HANDLE },
        );
      });

      /** What main answers a save with, and whether the site it was for is then used again. */
      const SAVED: SaveDestinationResult = {
        status: "saved",
        destination: { id: ON_NETLIFY.id, name: "Shop", kind: "netlify", siteId: MADE.id },
      };
      const OUTCOMES = [
        ["saved", OTHER_MADE],
        ["refused", MADE],
        ["throws", MADE],
      ] as const;

      it("is waited for while a form since left saves to it, and used only if that's refused", async () => {
        const logs = watchLogs();
        // Under another sign-in, which lists it, and under the same one; made by that form, and
        // picked by hand in it.
        for (const signIn of [AGAIN.signIn, NEW_SITE.signIn]) {
          for (const byHand of [false, true]) {
            for (const [outcome, used] of OUTCOMES) {
              const all = byHand ? await refusedOnce() : await setUp([]);
              const { controller, netlify } = all;
              const saving = Promise.withResolvers<SaveDestinationResult>();
              netlify.save.mockClear();
              netlify.save.mockReturnValueOnce(saving.promise);
              netlify.sites.mockResolvedValue({ status: "listed", sites: [MADE] });
              controller.edit({ kind: "netlify", listed: undefined });
              void controller.saveNetlify(byHand ? { ...NEW_SITE, site: MADE } : NEW_SITE);
              await settle();
              controller.leave();
              controller.edit({ kind: "netlify", listed: undefined });
              netlify.createSite.mockResolvedValueOnce({ status: "created", site: OTHER_MADE });
              void controller.saveNetlify({ ...NEW_SITE, name: "Second shop", signIn });
              await settle();
              // Listed by now, if it's another sign-in; not saved to while main hasn't answered.
              expect(netlify.sites).toHaveBeenCalledTimes(signIn === AGAIN.signIn ? 1 : 0);
              expect(netlify.save).toHaveBeenCalledOnce();

              if (outcome === "saved") saving.resolve(SAVED);
              else if (outcome === "refused")
                saving.resolve({ status: "failed", reason: "unknown" });
              else saving.reject(new Error("gone"));
              await settle();
              expect(netlify.save).toHaveBeenCalledTimes(2);
              expect(netlify.save).toHaveBeenLastCalledWith(
                { name: "Second shop", site: used },
                signIn,
              );
            }
          }
        }
        logs.stop();
      });

      it("isn't made twice for one sign-in while another's is kept for the name", async () => {
        // Kept from an account the saved sign-in doesn't reach; then an edited destination's own.
        const { controller, netlify } = await refusedOnce();
        const creating = Promise.withResolvers<NetlifyCreated>();
        netlify.sites.mockResolvedValueOnce({ status: "listed", sites: [] });
        netlify.createSite.mockReturnValueOnce(creating.promise);
        controller.edit({ kind: "netlify", listed: LISTED_NETLIFY });
        void controller.saveNetlify(TO_NEW_SITE);
        await settle();
        expect(netlify.createSite).toHaveBeenCalledTimes(2);

        controller.leave();
        controller.edit({ kind: "netlify", listed: LISTED_NETLIFY });
        netlify.sites.mockResolvedValue({ status: "failed", reason: "network" });
        void controller.saveNetlify(TO_NEW_SITE);
        await settle();
        creating.resolve({ status: "created", site: OTHER_MADE });
        await settle();
        // It's this sign-in's own, so nothing is listed for it again.
        expect(netlify.sites).toHaveBeenCalledOnce();
        expect(netlify.createSite).toHaveBeenCalledTimes(2);
        expect(netlify.save).toHaveBeenLastCalledWith(
          { id: ON_NETLIFY.id, name: "On Netlify", site: OTHER_MADE },
          { keep: true },
        );
      });

      it("is saved with the name and address Netlify lists it by now", async () => {
        const { controller, netlify } = await refusedOnce();
        const renamed = { ...MADE, name: "rosas", url: "https://rosas.netlify.app" };
        netlify.sites.mockResolvedValue({ status: "listed", sites: [renamed] });
        netlify.save.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
        for (const time of [2, 3]) {
          void controller.saveNetlify(AGAIN);
          await settle();
          expect(netlify.save).toHaveBeenCalledTimes(time);
          expect(netlify.save).toHaveBeenLastCalledWith(
            { name: "Shop", site: renamed },
            AGAIN.signIn,
          );
        }
        // Kept by them: the second time, nothing was listed.
        expect(netlify.sites).toHaveBeenCalledOnce();
      });

      it("makes, saves and says nothing once the dialog has gone, whatever it waited for", async () => {
        // Another form's site being made.
        const making = await leftWhileMaking();
        void making.controller.saveNetlify(AGAIN);
        await settle();
        making.controller.dispose();
        making.creating.resolve({ status: "created", site: MADE });
        await settle();
        expect(making.netlify.sites).not.toHaveBeenCalled();
        expect(making.netlify.createSite).toHaveBeenCalledOnce();
        expect(making.netlify.save).not.toHaveBeenCalled();
        expect(making.notify).not.toHaveBeenCalled();

        // The sign-in's sites.
        const listed = await refusedOnce();
        const listing = Promise.withResolvers<NetlifyListed>();
        listed.netlify.sites.mockReturnValueOnce(listing.promise);
        void listed.controller.saveNetlify(AGAIN);
        await settle();
        listed.controller.dispose();
        listing.resolve({ status: "listed", sites: [] });
        await settle();
        expect(listed.netlify.createSite).toHaveBeenCalledOnce();
        expect(listed.netlify.save).toHaveBeenCalledOnce();
        expect(listed.notify).not.toHaveBeenCalled();

        // Another form's save to the site, under another sign-in and under the same one.
        for (const again of [AGAIN, NEW_SITE]) {
          const saved = await setUp([]);
          const saving = Promise.withResolvers<SaveDestinationResult>();
          saved.netlify.save.mockReturnValueOnce(saving.promise);
          saved.netlify.sites.mockResolvedValue({ status: "listed", sites: [MADE] });
          saved.controller.edit({ kind: "netlify", listed: undefined });
          void saved.controller.saveNetlify(NEW_SITE);
          await settle();
          saved.controller.leave();
          saved.controller.edit({ kind: "netlify", listed: undefined });
          void saved.controller.saveNetlify(again);
          await settle();
          saved.controller.dispose();
          saving.resolve({ status: "failed", reason: "unknown" });
          await settle();
          expect(saved.netlify.createSite).toHaveBeenCalledOnce();
          expect(saved.netlify.save).toHaveBeenCalledOnce();
          expect(saved.notify).not.toHaveBeenCalled();
        }
      });

      it("isn't saved to for a form left while it waits for another form's save to it", async () => {
        for (const again of [AGAIN, NEW_SITE]) {
          const { controller, netlify, notify } = await setUp([]);
          const saving = Promise.withResolvers<SaveDestinationResult>();
          netlify.save.mockReturnValueOnce(saving.promise);
          netlify.sites.mockResolvedValue({ status: "listed", sites: [MADE] });
          controller.edit({ kind: "netlify", listed: undefined });
          void controller.saveNetlify(NEW_SITE);
          await settle();
          controller.leave();
          controller.edit({ kind: "netlify", listed: undefined });
          void controller.saveNetlify(again);
          await settle();
          controller.leave();
          saving.resolve({ status: "failed", reason: "unknown" });
          await settle();
          expect(netlify.createSite).toHaveBeenCalledOnce();
          expect(netlify.save).toHaveBeenCalledOnce();
          // The first form's refusal only.
          expect(notify).toHaveBeenCalledOnce();
        }
      });

      it("makes nothing, and says so, when the call to list the sign-in's sites fails", async () => {
        const logs = watchLogs();
        const { controller, netlify, state } = await refusedOnce();
        netlify.sites.mockRejectedValueOnce(new Error("gone"));
        void controller.saveNetlify(AGAIN);
        await settle();
        expect(state().refused).toEqual({ message: t("publish.destinations.failed.unknown") });
        expect(netlify.createSite).toHaveBeenCalledOnce();
        expect(netlify.save).toHaveBeenCalledOnce();

        void controller.saveNetlify(AGAIN);
        await settle();
        expect(netlify.createSite).toHaveBeenCalledOnce();
        expect(netlify.save).toHaveBeenCalledTimes(2);
        logs.stop();
      });

      it("isn't used again once it's picked from the account's sites and saved to", async () => {
        const { controller, netlify } = await refusedOnce();
        void controller.saveNetlify({ ...AGAIN, site: MADE });
        await settle();
        netlify.createSite.mockResolvedValueOnce({ status: "created", site: OTHER_MADE });
        controller.edit({ kind: "netlify", listed: undefined });
        void controller.saveNetlify(AGAIN);
        await settle();
        expect(netlify.createSite).toHaveBeenCalledTimes(2);
        expect(netlify.save).toHaveBeenLastCalledWith(
          { name: "Shop", site: OTHER_MADE },
          { handle: OTHER_HANDLE },
        );
      });
    });
  });

  describe("dispose", () => {
    it("lets nothing under way set state after the dialog has gone", async () => {
      const { controller, publish, notify, onListed, state } = await setUp([], { open: false });
      const read = Promise.withResolvers<Awaited<ReturnType<PublishApi["destinations"]>>>();
      publish.destinations.mockReturnValueOnce(read.promise);
      controller.open();
      const test = Promise.withResolvers<Awaited<ReturnType<PublishApi["testSavedDestination"]>>>();
      publish.testSavedDestination.mockReturnValueOnce(test.promise);
      controller.test(LISTED);
      const save = Promise.withResolvers<SaveDestinationResult>();
      publish.saveDestination.mockReturnValueOnce(save.promise);
      controller.edit({ kind: "file-transfer", listed: LISTED });
      void controller.save(LIVE_SAVED);
      const before = state();

      controller.dispose();
      read.resolve({ status: "failed", reason: "unknown" });
      test.resolve({ ok: true });
      save.resolve({ status: "failed", reason: "unknown" });
      await settle();

      expect(state()).toBe(before);
      expect(state().listed).toEqual({ status: "loading" });
      expect(state().tests[LIVE.id]).toBe("testing");
      expect(state().refused).toBeUndefined();
      expect(notify).not.toHaveBeenCalled();
      expect(onListed).not.toHaveBeenCalled();
      expect(publish.destinations).toHaveBeenCalledOnce();
    });

    it("works again once opened after it, as React's Strict Mode draws the dialog again", async () => {
      const { controller, state } = await setUp([LISTED], { open: false });
      controller.open();
      controller.close();
      controller.dispose();
      controller.open();
      await settle();
      expect(state().listed).toEqual({ status: "ready", value: [LISTED] });
    });
  });
});
