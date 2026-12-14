import { t } from "@webforge/i18n";
import type { FileTransferDestination, PublishDestination } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ListedDestination, PublishApi } from "../../shared/ipc/publish.js";
import { setFailureLog } from "../log.js";
import { watchLogs } from "../testing/log-watch.test-helper.js";
import {
  createDestinationsController,
  type DestinationsControllerDeps,
  type NetlifySaveCalls,
} from "./destinations-controller.js";
import { USUAL_FIRST_ANSWER } from "./FirstDestination.js";

afterEach(() => {
  setFailureLog(undefined);
});

const SESSION = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
const HOST_KEY = "SHA256:nThbg6kXUpJWGl7E1IGOCspRomTxdCARLviKw6E5SY8";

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

/** A new Netlify destination, saved to a new site of the account signed in with `HANDLE`. */
const NEW_SITE = { name: "Shop", site: { create: undefined }, signIn: { handle: HANDLE } };
const MADE = {
  id: "9e8d7c6b-1111-4222-8333-444455556666",
  name: "brave-otter-1a2b",
  url: "https://brave-otter-1a2b.netlify.app",
};

/** A promise and what settles it, for a call that answers when the test says. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

/** Lets every call that has answered be taken in. */
const settle = () => new Promise((done) => setTimeout(done, 0));

/** Main's side, listing `listed` and changing it as asked; each call a spy. */
function fakePublish(listed: ListedDestination[]) {
  let list = [...listed];
  return {
    destinations: vi.fn<PublishApi["destinations"]>(async () => ({
      status: "listed",
      destinations: list,
    })),
    saveDestination: vi.fn<PublishApi["saveDestination"]>(async (_session, draft) => {
      const destination: PublishDestination = {
        id: draft.id ?? "4f9a2c1e-7b3d-4a5e-9c8f-1d2e3f4a5b6c",
        name: draft.name,
        kind: "file-transfer",
        settings: LIVE_SETTINGS,
      };
      list = [
        ...list.filter((each) => each.destination.id !== destination.id),
        { destination, signIn: "saved", trust: {} },
      ];
      return { status: "saved", destination };
    }),
    removeDestination: vi.fn<PublishApi["removeDestination"]>(async (_session, id) => {
      list = list.filter((each) => each.destination.id !== id);
      return { status: "removed" };
    }),
    testSavedDestination: vi.fn<PublishApi["testSavedDestination"]>(async () => ({ ok: true })),
  };
}

/** Netlify's calls: a site made on request, and saving; each a spy. */
function fakeNetlify() {
  return {
    createSite: vi.fn<NetlifySaveCalls["createSite"]>(async () => ({
      status: "created",
      site: MADE,
    })),
    testSaved: vi.fn<NetlifySaveCalls["testSaved"]>(async () => ({ ok: true })),
    save: vi.fn<NetlifySaveCalls["save"]>(async (draft) => ({
      status: "saved",
      destination: {
        id: draft.id ?? "4f9a2c1e-7b3d-4a5e-9c8f-1d2e3f4a5b6c",
        name: draft.name,
        kind: "netlify",
        siteId: draft.site.id,
      },
    })),
  };
}

/** The controller over `listed`, opened unless `open` is false, with every dep a spy. */
async function setUp(
  listed: ListedDestination[] = [LISTED],
  {
    open = true,
    netlify = fakeNetlify(),
  }: { open?: boolean; netlify?: ReturnType<typeof fakeNetlify> } = {},
) {
  const publish = fakePublish(listed);
  const deps = {
    publish,
    netlify,
    sessionId: () => SESSION,
    notify: vi.fn<DestinationsControllerDeps["notify"]>(),
    onListed: vi.fn<DestinationsControllerDeps["onListed"]>(),
    onSaved: vi.fn<DestinationsControllerDeps["onSaved"]>(),
    leftSaved: vi.fn<DestinationsControllerDeps["leftSaved"]>(),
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
      // A call that fails isn't an answer: the focus waits for one.
      expect(state().reads).toBe(1);
      expect(notify).toHaveBeenLastCalledWith(t("publish.destinations.failed.unknown"));
    });

    it("keeps the last list while it's read again as the dialog opens", async () => {
      const { controller, publish, state } = await setUp();
      controller.close();
      const again = deferred<Awaited<ReturnType<PublishApi["destinations"]>>>();
      publish.destinations.mockReturnValueOnce(again.promise);
      controller.open();
      expect(state().listed).toEqual({ status: "ready", value: [LISTED] });
      again.resolve({ status: "listed", destinations: [] });
      await settle();
      expect(state().listed).toEqual({ status: "ready", value: [] });
    });

    it("keeps only the latest read's answer: one the dialog closed on changes nothing", async () => {
      const { controller, publish, notify, onListed, state } = await setUp([], { open: false });
      const first = deferred<Awaited<ReturnType<PublishApi["destinations"]>>>();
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
      controller.save({
        name: "Live",
        destination: LIVE_SETTINGS,
        signIn: { keep: true },
        trust: {},
      });
      await settle();
      expect(state().refused).toEqual({ message: t("publish.destinations.failed.unknown") });

      controller.leave();
      expect(state().editing).toBeUndefined();
      expect(state().refused).toBeUndefined();
    });

    it("drops the form, and a site made for it, as the dialog finishes closing", async () => {
      const netlify = fakeNetlify();
      netlify.save.mockResolvedValue({ status: "failed", reason: "unknown" });
      const { controller, state } = await setUp([], { netlify });
      controller.edit({ kind: "netlify", listed: undefined });
      controller.saveNetlify(NEW_SITE);
      await settle();
      expect(netlify.createSite).toHaveBeenCalledTimes(1);

      controller.reset();
      expect(state().editing).toBeUndefined();
      // Opened again, the same Save makes a site of its own: the one made before isn't kept.
      controller.edit({ kind: "netlify", listed: undefined });
      controller.saveNetlify(NEW_SITE);
      await settle();
      expect(netlify.createSite).toHaveBeenCalledTimes(2);
    });
  });

  describe("save", () => {
    it("saves the destination being edited by its id, back to the list read again, and tells the window", async () => {
      const { controller, publish, onSaved, leftSaved, state } = await setUp();
      controller.edit({ kind: "file-transfer", listed: LISTED });
      controller.save({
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
      expect(leftSaved).toHaveBeenCalledWith(saved, 2);
      expect(onSaved).toHaveBeenCalledWith(saved);
      expect(state().editing).toBeUndefined();
      expect(publish.destinations).toHaveBeenCalledTimes(2);
      expect(state().reads).toBe(2);
    });

    it("adds one with no id", async () => {
      const { controller, publish } = await setUp([]);
      controller.edit({ kind: "file-transfer", listed: undefined });
      controller.save({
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

    it("says why a save was refused, keeping the form, and nothing elsewhere (#1737)", async () => {
      const { controller, publish, notify, onSaved, state } = await setUp();
      controller.edit({ kind: "file-transfer", listed: LISTED });
      const saved = {
        name: "Live",
        destination: LIVE_SETTINGS,
        signIn: { keep: true },
        trust: {},
      } as const;
      publish.saveDestination.mockResolvedValueOnce({ status: "failed", reason: "no-keychain" });
      controller.save(saved);
      await settle();
      expect(state().refused).toEqual({ message: t("publish.destinations.failed.no-keychain") });

      publish.saveDestination.mockResolvedValueOnce({ status: "sign-in-needed" });
      controller.save(saved);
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
      controller.save({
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
      const answer = deferred<Awaited<ReturnType<PublishApi["testSavedDestination"]>>>();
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

    it("tests a Netlify one through Netlify, and fails one where Netlify isn't offered", async () => {
      const { controller, netlify, state } = await setUp([LISTED_NETLIFY]);
      controller.test(LISTED_NETLIFY);
      await settle();
      expect(netlify.testSaved).toHaveBeenCalledWith(ON_NETLIFY.id);
      expect(state().tests[ON_NETLIFY.id]).toEqual({ ok: true });

      const without = createDestinationsController({
        publish: fakePublish([]),
        netlify: undefined,
        sessionId: () => SESSION,
        notify: vi.fn(),
        onListed: vi.fn(),
        onSaved: vi.fn(),
        leftSaved: vi.fn(),
      });
      without.test(LISTED_NETLIFY);
      await settle();
      expect(without.state.getState().tests[ON_NETLIFY.id]).toEqual({ ok: false, code: "failed" });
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
      controller.saveNetlify({ ...NEW_SITE, name: t("publish.netlify.defaultName") });
      await settle();
      expect(netlify.createSite).toHaveBeenCalledWith({ handle: HANDLE }, undefined);
      expect(netlify.save).toHaveBeenCalledWith(
        { name: MADE.name, site: MADE },
        { handle: HANDLE },
      );
      expect(onSaved).toHaveBeenCalled();
    });

    it("makes a new site once: a second Save, or one after a failed save, uses it (#826 review)", async () => {
      const netlify = fakeNetlify();
      netlify.save.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
      const { controller, onSaved, state } = await setUp([], { netlify });
      controller.edit({ kind: "netlify", listed: undefined });

      // Twice at once: one save. It fails, keeping the site it made.
      controller.saveNetlify(NEW_SITE);
      controller.saveNetlify(NEW_SITE);
      await settle();
      expect(netlify.createSite).toHaveBeenCalledOnce();
      expect(netlify.save).toHaveBeenCalledOnce();
      expect(state().refused).toEqual({ message: t("publish.destinations.failed.unknown") });
      expect(onSaved).not.toHaveBeenCalled();

      // Save again: the site made is used, and no other is made.
      controller.saveNetlify(NEW_SITE);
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
      controller.saveNetlify(NEW_SITE);
      await settle();
      expect(netlify.createSite).toHaveBeenCalledTimes(2);
    });

    it("makes another site once the form is left, or the sign-in or name asked for changes", async () => {
      const netlify = fakeNetlify();
      netlify.save.mockResolvedValue({ status: "failed", reason: "unknown" });
      const { controller } = await setUp([], { netlify });
      controller.edit({ kind: "netlify", listed: undefined });
      controller.saveNetlify(NEW_SITE);
      await settle();
      controller.saveNetlify({ ...NEW_SITE, site: { create: "rosas-bakery" } });
      await settle();
      expect(netlify.createSite).toHaveBeenCalledTimes(2);
      expect(netlify.createSite).toHaveBeenLastCalledWith({ handle: HANDLE }, "rosas-bakery");

      controller.leave();
      controller.edit({ kind: "netlify", listed: undefined });
      controller.saveNetlify({ ...NEW_SITE, site: { create: "rosas-bakery" } });
      await settle();
      expect(netlify.createSite).toHaveBeenCalledTimes(3);
    });

    it("says why a site couldn't be made, saving nothing", async () => {
      const netlify = fakeNetlify();
      netlify.createSite.mockResolvedValueOnce({ status: "failed", reason: "network" });
      const { controller, state } = await setUp([], { netlify });
      controller.edit({ kind: "netlify", listed: undefined });
      controller.saveNetlify(NEW_SITE);
      await settle();
      expect(state().refused).toEqual({ message: t("publish.netlify.failed.network") });
      expect(netlify.save).not.toHaveBeenCalled();
    });

    it("saves an edited one with its saved sign-in, to a site of the account", async () => {
      const { controller, netlify, leftSaved } = await setUp([LISTED_NETLIFY]);
      controller.edit({ kind: "netlify", listed: LISTED_NETLIFY });
      const site = { id: "3d3f0a5e-1111-4222-8333-444455556666", name: "rosas-bakery" };
      controller.saveNetlify({ name: "On Netlify", site, signIn: { keep: true } });
      await settle();
      expect(netlify.createSite).not.toHaveBeenCalled();
      expect(netlify.save).toHaveBeenCalledWith(
        { id: ON_NETLIFY.id, name: "On Netlify", site },
        { keep: true },
      );
      expect(leftSaved).toHaveBeenCalledWith(expect.objectContaining({ id: ON_NETLIFY.id }), 2);
    });

    it("logs a save whose call fails, and says the destinations couldn't be changed", async () => {
      const failures: string[] = [];
      setFailureLog(async (context) => {
        failures.push(context);
      });
      const netlify = fakeNetlify();
      netlify.save.mockRejectedValueOnce(new Error("offline"));
      const { controller, state } = await setUp([], { netlify });
      controller.edit({ kind: "netlify", listed: undefined });
      controller.saveNetlify(NEW_SITE);
      await settle();
      expect(failures).toContain("publish.netlify.save");
      expect(state().refused).toEqual({ message: t("publish.destinations.failed.unknown") });
      // One save at a time, not none: the next goes ahead.
      controller.saveNetlify(NEW_SITE);
      await settle();
      expect(netlify.save).toHaveBeenCalledTimes(2);
    });
  });

  describe("dispose", () => {
    it("lets nothing under way set state after the dialog has gone", async () => {
      const { controller, publish, notify, onListed, state } = await setUp([], { open: false });
      const read = deferred<Awaited<ReturnType<PublishApi["destinations"]>>>();
      publish.destinations.mockReturnValueOnce(read.promise);
      controller.open();
      const test = deferred<Awaited<ReturnType<PublishApi["testSavedDestination"]>>>();
      publish.testSavedDestination.mockReturnValueOnce(test.promise);
      controller.test(LISTED);
      const save = deferred<Awaited<ReturnType<PublishApi["saveDestination"]>>>();
      publish.saveDestination.mockReturnValueOnce(save.promise);
      controller.edit({ kind: "file-transfer", listed: LISTED });
      controller.save({
        name: "Live",
        destination: LIVE_SETTINGS,
        signIn: { keep: true },
        trust: {},
      });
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
