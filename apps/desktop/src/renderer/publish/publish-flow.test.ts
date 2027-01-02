import { UNTIL_CLOSED } from "@webforge/editor-ui";
import {
  createSite,
  type PublishDestination,
  type SiteDoc,
  type SiteWeights,
} from "@webforge/model";
import { testImage } from "@webforge/model/testing";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishApi, PublishProgress, PublishResult } from "../../shared/ipc/publish.js";
import type { ReadVersionSiteResult, VersionsApi } from "../../shared/ipc/versions.js";
import type { CodeDecision } from "../editor/code-trust.js";
import { setFailureLog } from "../log.js";
import {
  type PublishFlow,
  publishFailure,
  publishProgressText,
  publishTo,
  republishTo,
} from "./publish-flow.js";

/** How many error notices there have been: each has an id of its own. */
const errors = vi.hoisted(() => ({ count: 0 }));
const toast = vi.hoisted(() => ({
  loading: vi.fn((..._args: unknown[]) => "progress"),
  success: vi.fn(),
  error: vi.fn((..._args: unknown[]): string | number => `error-${++errors.count}`),
  dismiss: vi.fn(),
}));
vi.mock("@webforge/editor-ui", () => ({
  toast,
  QUIET_ACTION_TOAST: "toast-quiet-action",
  UNTIL_CLOSED: { duration: Number.POSITIVE_INFINITY, closeButton: true },
}));

beforeEach(() => vi.clearAllMocks());

type ToastAction = { onClick(event: { preventDefault(): void }): void };

/** The owner trusts all of the site's code, or has none to be asked about (#649). */
const GO: CodeDecision = { go: true, keeps: () => true, allowListConfirmed: true };
const SESSION = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";

const destination: PublishDestination = {
  id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
  name: "Live",
  kind: "file-transfer",
  settings: {
    protocol: "sftp",
    host: "sftp.example.com",
    user: "rosa",
    folder: "/",
    signIn: "password",
  },
};

/** A site Site Check lets publish: it has its web address (X3). */
const publishable = (): SiteDoc => {
  const site = createSite({
    name: "Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Not found",
  });
  site.settings.address.url = "https://bakery.example";
  return site;
};

const LIVE: Extract<PublishResult, { status: "published" }> = {
  status: "published",
  url: "https://bakery.example/",
  check: "live",
  uploaded: 12,
  unchanged: 3,
  removed: 1,
  versionSaved: true,
};

/** A flow over `site`, main answering each publish in turn from `results`; every step a spy. */
function flowOf({
  site = publishable(),
  results = [LIVE],
  code = GO,
  replace = true,
  version = { status: "ok", site: publishable() },
}: {
  readonly site?: SiteDoc;
  readonly results?: PublishResult[];
  readonly code?: CodeDecision;
  readonly replace?: boolean;
  /** What reading the saved version to republish gives. */
  readonly version?: ReadVersionSiteResult;
} = {}) {
  // What happened, in order.
  const order: string[] = [];
  let progressListener: ((operationId: string, progress: PublishProgress) => void) | undefined;
  const answers = [...results];
  const api = {
    publish: vi.fn<PublishApi["publish"]>(async (_session, _destination, operationId) => {
      order.push("publish");
      progressListener?.(operationId, { stage: "uploading", done: 0, total: 12 });
      // Another publish's progress isn't this one's.
      progressListener?.("1d2e3f40-5b6c-4d7e-8f80-9a0b1c2d3e4f", { stage: "verifying" });
      return answers.shift() ?? LIVE;
    }),
    cancel: vi.fn<PublishApi["cancel"]>(async () => null),
    onProgress: vi.fn<PublishApi["onProgress"]>((listener) => {
      progressListener = listener;
      return () => {
        progressListener = undefined;
      };
    }),
  };
  const flow = {
    site: () => site,
    catalogue: () => CATALOGUE,
    drawingsTold: vi.fn(),
    measured: vi.fn(),
    flushCanvas: vi.fn(() => {
      order.push("flush");
    }),
    confirmCode: vi.fn(async () => code),
    showSiteCheck: vi.fn(),
    api,
    versions: { readSite: vi.fn<VersionsApi["readSite"]>(async () => version) },
    sessionId: () => SESSION,
    askReplace: vi.fn(async () => replace),
    showLive: vi.fn(),
    showDestinations: vi.fn(),
  } satisfies PublishFlow;
  /** Tells how far publish `operationId` has come, as main does. */
  const tell = (operationId: string, progress: PublishProgress) =>
    progressListener?.(operationId, progress);
  return { flow, api, order, tell };
}

const SIZES: SiteWeights = { pages: [], leftOut: { untrusted: false, other: false } };

describe("publishTo (4.5, F-PB-2)", () => {
  it("gives Site Check the page sizes of the site as it was published (#2286)", async () => {
    const before = publishable();
    const { flow, api } = flowOf({ results: [{ ...LIVE, sizes: SIZES }] });
    let open = before;
    flow.site = () => open;
    api.publish.mockImplementation(async () => {
      // Edited while it went up: the sizes are of what was sent.
      open = publishable();
      return { ...LIVE, sizes: SIZES };
    });
    await publishTo(flow, destination);
    expect(flow.measured).toHaveBeenCalledExactlyOnceWith({
      sizes: SIZES,
      site: before,
      codeLeftOut: [],
      at: expect.stringMatching(/^\d{4}-.*Z$/),
    });
    // None of the dialog's business.
    expect(JSON.stringify(flow.showLive.mock.calls)).not.toContain("leftOut");
  });

  it("gives it the code left out of what was published too (#2286)", async () => {
    const { flow } = flowOf({
      code: { go: true, keeps: () => false, allowListConfirmed: true },
      results: [{ ...LIVE, sizes: SIZES }],
    });
    const site = publishable();
    site.code.js = "skim()";
    flow.site = () => site;
    await publishTo(flow, destination);
    expect(flow.measured.mock.calls[0]?.[0].codeLeftOut).toEqual([
      { kind: "code", part: "js", text: "skim()" },
    ]);
  });

  it("ends the canvas's edit before it publishes, then shows the site live", async () => {
    const { flow, api, order } = flowOf();
    await publishTo(flow, destination);

    expect(order).toEqual(["flush", "publish"]);
    const [session, destinationId, operationId, options] = api.publish.mock.calls[0] ?? [];
    expect([session, destinationId, options]).toEqual([
      SESSION,
      destination.id,
      { replaceOtherSite: false },
    ]);
    // Its own progress only, then the toast goes for Your site is live.
    expect(toast.loading).toHaveBeenLastCalledWith(
      "Publishing…",
      expect.objectContaining({ description: "Sending file 1 of 12" }),
    );
    expect(toast.dismiss).toHaveBeenCalledWith("progress");
    const { status: _published, ...live } = LIVE;
    expect(flow.showLive).toHaveBeenCalledWith({ ...live, operationId }, destination);
    expect(api.onProgress.mock.results[0]?.value).toBeTypeOf("function");
  });

  it("stops before anything is built while Site Check has something to fix (X5)", async () => {
    const site = publishable();
    site.settings.address = {};
    const { flow, api } = flowOf({ site });
    await publishTo(flow, destination);

    expect(api.publish).not.toHaveBeenCalled();
    expect(flow.flushCanvas).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringMatching(
        /^\d+ things? must be fixed before publishing: fix (it|them) in Site Check, then publish\.$/,
      ),
    );
    expect(flow.showSiteCheck).toHaveBeenCalled();
  });

  it("publishes nothing when the owner stops at the question about the site's code (#649)", async () => {
    const { flow, api } = flowOf({ code: { go: false } });
    await publishTo(flow, destination);
    expect(api.publish).not.toHaveBeenCalled();
  });

  it("asks before replacing another site in the folder, then publishes over it (A8)", async () => {
    const { flow, api } = flowOf({
      results: [{ status: "failed", reason: "other-site" }, LIVE],
    });
    await publishTo(flow, destination);

    expect(flow.askReplace).toHaveBeenCalledWith("Live");
    expect(api.publish.mock.calls.map((call) => call[3])).toEqual([
      { replaceOtherSite: false },
      { replaceOtherSite: true },
    ]);
    // Each try is a publish of its own.
    expect(api.publish.mock.calls[0]?.[2]).not.toBe(api.publish.mock.calls[1]?.[2]);
    expect(flow.showLive).toHaveBeenCalled();
  });

  it("leaves the other site be when the person says no", async () => {
    const { flow, api } = flowOf({
      results: [{ status: "failed", reason: "other-site" }],
      replace: false,
    });
    await publishTo(flow, destination);
    expect(api.publish).toHaveBeenCalledOnce();
    expect(flow.showLive).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says what main's gate found, and shows Site Check", async () => {
    const drawings = { "a:1": { problem: "values" as const } };
    const { flow } = flowOf({ results: [{ status: "must-fix", count: 2, drawings }] });
    await publishTo(flow, destination);
    expect(toast.error).toHaveBeenCalledWith(
      "2 things must be fixed before publishing: fix them in Site Check, then publish.",
    );
    expect(toast.dismiss).toHaveBeenCalledWith("progress");
    // Site Check has what main found it with before it shows (#2163).
    expect(flow.drawingsTold).toHaveBeenCalledWith(drawings);
    expect(flow.showSiteCheck).toHaveBeenCalled();
  });

  it("asks for the password again in the destinations", async () => {
    const { flow } = flowOf({ results: [{ status: "sign-in-needed" }] });
    await publishTo(flow, destination);
    expect(toast.error).toHaveBeenCalledWith(
      "The site wasn't published, as this computer doesn't have the destination's password. Edit the destination to type it again, then publish.",
    );
    expect(toast.dismiss).toHaveBeenCalledWith("progress");
    expect(flow.showDestinations).toHaveBeenCalled();
  });

  it("says nothing more when the person cancels", async () => {
    const { flow } = flowOf({ results: [{ status: "cancelled" }] });
    await publishTo(flow, destination);
    expect(toast.dismiss).toHaveBeenCalledWith("progress");
    expect(toast.error).not.toHaveBeenCalled();
    expect(flow.showLive).not.toHaveBeenCalled();
  });

  it("says to look when it can't tell whether a cancel was in time (#3144)", async () => {
    const { flow } = flowOf({ results: [{ status: "cancelled", unsure: true }] });
    await publishTo(flow, destination);
    expect(toast.error).toHaveBeenCalledWith(
      "Webforge couldn't tell whether publishing to “Live” was cancelled in time. Open that website to see whether it has changed.",
      {
        description: null,
        // The only word they get of it: there until they close it.
        duration: Number.POSITIVE_INFINITY,
        closeButton: true,
      },
    );
    expect(toast.dismiss).toHaveBeenCalledWith("progress");
    expect(flow.showLive).not.toHaveBeenCalled();
  });

  it.each([
    [
      "network",
      "Webforge lost touch with Netlify while publishing to “Live”, so that website may have changed. Open it to see.",
    ],
    [
      "timeout",
      "Netlify is taking a long time to finish publishing to “Live”. That website may change soon, or may have already. Open it to see.",
    ],
    [
      "unknown",
      "Publishing to “Live” stopped before Webforge could tell whether it went live. Open that website to see whether it has changed.",
    ],
  ] as const)(
    "says that one that failed as it went live may be live, and stays: %s (#3178)",
    async (reason, said) => {
      const { flow } = flowOf({ results: [{ status: "failed", reason, unsure: true }, LIVE] });
      await publishTo(flow, destination);
      expect(toast.dismiss).toHaveBeenCalledWith("progress");
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        said,
        expect.objectContaining({ duration: Number.POSITIVE_INFINITY, closeButton: true }),
      );
      const notice = toast.error.mock.results[0]?.value;
      await publishTo(flow, destination);
      expect(toast.dismiss).toHaveBeenCalledWith(notice);
    },
  );

  it("takes that away only once a publish there is live (#3138)", async () => {
    const { flow } = flowOf({
      results: [
        { status: "cancelled", unsure: true },
        { status: "failed", reason: "unknown" },
        LIVE,
        LIVE,
      ],
    });
    await publishTo(flow, destination);
    const notice = toast.error.mock.results[0]?.value;
    await publishTo(flow, destination);
    await publishTo(flow, { ...destination, id: "another" });
    expect(toast.dismiss).not.toHaveBeenCalledWith(notice);
    await publishTo(flow, destination);
    expect(toast.dismiss).toHaveBeenCalledWith(notice);
  });

  it("says it again in a new notice, which opens in front, with the old one closed (#2873)", async () => {
    const stopped: PublishResult = { status: "failed", reason: "network", partWay: true };
    const { flow } = flowOf({ results: [stopped, stopped, LIVE] });
    await publishTo(flow, destination);
    await publishTo(flow, destination);

    const [first, second] = toast.error.mock.results.map(({ value }) => value);
    expect(toast.error.mock.lastCall?.[1]).not.toHaveProperty("id");
    expect(toast.dismiss).toHaveBeenCalledWith(first);
    expect(toast.dismiss).not.toHaveBeenCalledWith(second);
    await publishTo(flow, destination);
    expect(toast.dismiss).toHaveBeenCalledWith(second);
  });

  it("keeps it when the publish that went live was to another website by then (#3162)", async () => {
    const netlify = (siteId?: string): PublishDestination => ({
      id: destination.id,
      name: "Netlify",
      kind: "netlify",
      ...(siteId === undefined ? {} : { siteId }),
    });
    const FIRST = "4f9a2c1e-7b3d-4a5e-9c8f-1d2e3f4a5b6c";
    const OTHER = "5a0b3d2f-8c4e-4b6f-8d90-2e3f4a5b6c7d";
    /** Whether the notice of an unsure cancel at `unsure` goes once `live` is live. */
    const goes = async (unsure: PublishDestination, live: PublishDestination) => {
      vi.clearAllMocks();
      const { flow } = flowOf({ results: [{ status: "cancelled", unsure: true }, LIVE] });
      await publishTo(flow, unsure);
      const notice = toast.error.mock.results[0]?.value;
      await publishTo(flow, live);
      return toast.dismiss.mock.calls.some(([id]) => id === notice);
    };

    expect(await goes(netlify(FIRST), netlify(FIRST))).toBe(true);
    // Edited meanwhile to publish to another of their sites, or another folder.
    expect(await goes(netlify(FIRST), netlify(OTHER))).toBe(false);
    const { settings } = destination as Extract<PublishDestination, { kind: "file-transfer" }>;
    const edited = (change: Partial<typeof settings>) =>
      ({ ...destination, settings: { ...settings, ...change } }) as PublishDestination;
    for (const elsewhere of [
      { folder: "/new" },
      // On shared hosting, the user decides whose website the folder is in.
      { user: "rosa-shop" },
      { host: "other.example.com" },
      { port: 2222 },
      { protocol: "ftps" as const },
    ]) {
      expect(await goes(destination, edited(elsewhere)), JSON.stringify(elsewhere)).toBe(false);
    }
    // The same place, written another way.
    expect(await goes(destination, edited({ host: "SFTP.example.com", port: 22 }))).toBe(true);
    // No site was known: the one that's live now may be another.
    expect(await goes(netlify(), netlify(FIRST))).toBe(false);
  });

  it("says that a cancelled publish stopped part-way, and how to put it right (#3177)", async () => {
    const said = async (result: PublishResult, how: "publish" | "republish" = "publish") => {
      vi.clearAllMocks();
      const { flow } = flowOf({ results: [result] });
      await (how === "publish"
        ? publishTo(flow, destination)
        : republishTo(flow, destination, { id: "v1", name: "Before the menu" }));
      expect(toast.dismiss).toHaveBeenCalledWith("progress");
      return toast.error.mock.calls;
    };
    const stays = {
      description: null,
      duration: Number.POSITIVE_INFINITY,
      closeButton: true,
    };

    // The product owner's words (31 Dec 2026).
    expect(await said({ status: "cancelled", partWay: true, canGoBack: true })).toEqual([
      [
        "Publishing stopped part-way, so some of your changes may already be on your website. Publish again to finish, or open Version History and republish the version you want.",
        stays,
      ],
    ]);
    expect(await said({ status: "cancelled", partWay: true })).toEqual([
      [
        "Publishing stopped part-way, so some of your changes may already be on your website. Publish again to finish.",
        stays,
      ],
    ]);
    expect(
      await said({ status: "cancelled", partWay: true, canGoBack: true }, "republish"),
    ).toEqual([
      [
        "Republishing stopped part-way, so your website may be a mix of two versions. Open Version History and republish the version you want.",
        stays,
      ],
    ]);
    // In time: the website is as it was.
    expect(await said({ status: "cancelled" })).toEqual([]);
  });

  it("says that a publish that failed part-way may have changed the website (#3177)", async () => {
    const { flow } = flowOf({ results: [{ status: "failed", reason: "network", partWay: true }] });
    await publishTo(flow, destination);

    expect(toast.dismiss).toHaveBeenCalledWith("progress");
    expect(toast.error.mock.calls).toEqual([
      [
        "Your host couldn't be reached. Check your internet connection and publish again.",
        {
          description: "Your website may already have some of the changes.",
          duration: Number.POSITIVE_INFINITY,
          closeButton: true,
        },
      ],
    ]);
  });

  it.each([{ partWay: true as const }, {}])(
    "says what a host that won't change .htaccess leaves, until it's closed (#3197)",
    async (stopped) => {
      const { flow } = flowOf({
        results: [{ status: "failed", reason: "rules-refused", ...stopped }],
      });
      await publishTo(flow, destination);

      expect(toast.dismiss).toHaveBeenCalledWith("progress");
      expect(toast.error.mock.calls).toEqual([
        [
          "Your pages were sent, but your host wouldn't let Webforge change .htaccess. Old addresses may not work as they should, and pages that should be gone may still be online. Edit the destination to turn off “Redirect old addresses on Apache hosts (.htaccess)”, then publish again.",
          // Nothing under it: it says by itself what the website has.
          { description: null, duration: Infinity, closeButton: true },
        ],
      ]);
    },
  );

  it.each([{ partWay: true as const }, {}])(
    "says that .htaccess may be incomplete, until it's closed (#3249)",
    async (stopped) => {
      const failed = { status: "failed", reason: "rules-unfinished", ...stopped } as const;
      const { flow } = flowOf({ results: [failed] });
      await publishTo(flow, destination);

      expect(toast.error.mock.calls).toEqual([
        [
          "Publishing stopped while Webforge was changing .htaccess on your host, so that file may be incomplete. Your website may not open, or a password on it may not work. Publish again to put it right. If this comes back, ask your host to restore .htaccess from .htaccess.webforge-upload, beside it.",
          { description: null, duration: Infinity, closeButton: true },
        ],
      ]);
    },
  );

  it("names the copy an older version left, when that's the one there (#3249)", async () => {
    const failed = { status: "failed", reason: "rules-unfinished", oldCopy: true } as const;
    const { flow } = flowOf({ results: [failed] });
    await publishTo(flow, destination);

    const [said] = toast.error.mock.calls[0] ?? [];
    expect(said).toContain("restore .htaccess from ..htaccess.webforge-upload, beside it.");
  });

  it("says nothing was sent when the host's list can't be read, until it's closed (#3249)", async () => {
    const { flow } = flowOf({ results: [{ status: "failed", reason: "list-unreadable" }] });
    await publishTo(flow, destination);

    expect(toast.error.mock.calls).toEqual([
      [
        "Your host wouldn't let Webforge read .webforge-publish.json, its list of what's published there, so nothing was sent. Ask your host to let your account read that file, then publish again.",
        UNTIL_CLOSED,
      ],
    ]);
  });

  it("replaces that notice when it's said again, and closes it once a publish is live (#3249)", async () => {
    const unreadable: PublishResult = { status: "failed", reason: "list-unreadable" };
    const partWay: PublishResult = { status: "failed", reason: "network", partWay: true };
    const { flow } = flowOf({ results: [partWay, unreadable, unreadable, LIVE] });
    for (let time = 0; time < 3; time += 1) await publishTo(flow, destination);

    const [changed, first, second] = toast.error.mock.results.map(({ value }) => value);
    expect(toast.dismiss).toHaveBeenCalledWith(first);
    expect(toast.dismiss).not.toHaveBeenCalledWith(second);
    // Nothing was sent since, so the website is still as that one says.
    expect(toast.dismiss).not.toHaveBeenCalledWith(changed);
    await publishTo(flow, destination);
    expect(toast.dismiss).toHaveBeenCalledWith(second);
    expect(toast.dismiss).toHaveBeenCalledWith(changed);
  });

  it.each(["publish", "republish"])(
    "shows what the host refused to remove after a %s, its cancel too late or not (#3197)",
    async (how) => {
      const refused = { pages: 1, documents: 0, others: 0, listed: [{ address: "about.html" }] };
      for (const late of [{}, { tooLate: true as const }]) {
        const { flow } = flowOf({ results: [{ ...LIVE, refused, ...late }] });
        if (how === "publish") await publishTo(flow, destination);
        else await republishTo(flow, destination, { id: "version-1", name: "Before the menu" });
        expect(flow.showLive).toHaveBeenCalledWith(
          expect.objectContaining({ refused, ...late }),
          destination,
        );
      }
    },
  );

  it("never says that nothing was sent of one that failed part-way (#3177)", () => {
    // Old files removed, with none to send: it never reached sending.
    const failed = { status: "failed", reason: "failed" } as const;
    const site = publishable();
    expect(publishFailure(failed, site, { reached: "preparing" })).toContain("nothing was sent");
    expect(publishFailure({ ...failed, partWay: true }, site, { reached: "preparing" })).toBe(
      "Publishing didn't finish. Publish again to send the rest.",
    );
    expect(publishFailure({ ...failed, partWay: true }, site, { reached: "uploading" })).toBe(
      "Publishing stopped while sending your files. Publish again to send the rest.",
    );
  });

  it("shows the site live when the cancel came too late, saying so there (#3144)", async () => {
    const { flow } = flowOf({ results: [{ ...LIVE, tooLate: true }] });
    await publishTo(flow, destination);
    expect(flow.showLive).toHaveBeenCalledWith(
      expect.objectContaining({ tooLate: true }),
      destination,
    );
  });

  it("cancels its own publish from the toast's Cancel", async () => {
    const { flow, api } = flowOf();
    let release: (result: PublishResult) => void = () => undefined;
    api.publish.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const publishing = publishTo(flow, destination);
    await vi.waitFor(() => expect(api.publish).toHaveBeenCalled());
    const options = toast.loading.mock.calls[0]?.[1] as {
      action: { onClick: (event: { preventDefault(): void }) => void };
    };
    options.action.onClick({ preventDefault: () => undefined });
    expect(api.cancel).toHaveBeenCalledWith(api.publish.mock.calls[0]?.[2]);
    release({ status: "cancelled" });
    await publishing;
  });

  it.each([
    ["uploading", { stage: "uploading", done: 3, total: 12 }, true],
    ["finishing", { stage: "finishing" }, true],
    ["verifying, as it's live by then", { stage: "verifying" }, false],
  ] as const)(
    "offers Cancel again after one that failed: %s (#3138)",
    async (_, reached, offered) => {
      setFailureLog(async () => undefined);
      const { flow, api, tell } = flowOf();
      api.cancel.mockRejectedValue(new Error("IPC failed"));
      let release: (result: PublishResult) => void = () => undefined;
      api.publish.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
      const publishing = publishTo(flow, destination);
      await vi.waitFor(() => expect(api.publish).toHaveBeenCalled());
      const [, shown] = toast.loading.mock.calls[0] as [string, { action: ToastAction }];
      shown.action.onClick({ preventDefault: () => undefined });
      tell(api.publish.mock.calls[0]?.[2] ?? "", reached);
      await vi.waitFor(() =>
        expect(toast.loading).toHaveBeenLastCalledWith(
          expect.any(String),
          expect.objectContaining({
            description: publishProgressText(reached),
            action: offered ? expect.objectContaining({ label: "Cancel" }) : null,
          }),
        ),
      );
      expect(toast.error).toHaveBeenCalledTimes(offered ? 1 : 0);
      release(LIVE);
      await publishing;
      setFailureLog(undefined);
    },
  );

  it("says what went wrong, and what to do", async () => {
    const { flow } = flowOf({ results: [{ status: "failed", reason: "unauthorized" }] });
    await publishTo(flow, destination);
    expect(toast.error).toHaveBeenCalledWith(
      "Your host refused the user name or password. Edit the destination to check them.",
    );
    expect(toast.dismiss).toHaveBeenCalledWith("progress");
  });

  it("says how far a failure with no reason of its own came: here, sending (#1014)", async () => {
    const { flow } = flowOf({ results: [{ status: "failed", reason: "failed" }] });
    await publishTo(flow, destination);
    // Its own last stage, not the other publish's "verifying".
    expect(toast.error).toHaveBeenCalledWith(
      "Publishing stopped while sending your files. Publish again to send the rest.",
    );
    expect(toast.dismiss).toHaveBeenCalledWith("progress");
  });

  it("says nothing was sent when it fails before publishing starts (#1014)", async () => {
    const failures: string[] = [];
    setFailureLog(async (context) => {
      failures.push(context);
    });
    const { flow, api } = flowOf();
    flow.confirmCode.mockRejectedValueOnce(new Error("gone"));
    await publishTo(flow, destination);
    expect(api.publish).not.toHaveBeenCalled();
    expect(failures).toContain("publish");
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringMatching(/couldn't start publishing, so nothing was sent\. Publish again\.$/),
    );
    setFailureLog(undefined);
  });

  it("says publishing didn't work when it fails once started, and logs it once (#2077)", async () => {
    const failures: string[] = [];
    setFailureLog(async (context) => {
      failures.push(context);
    });
    const { flow, api } = flowOf();
    flow.flushCanvas.mockImplementationOnce(() => {
      throw new Error("gone");
    });
    await publishTo(flow, destination);
    setFailureLog(undefined);
    expect(api.publish).not.toHaveBeenCalled();
    expect(failures).toEqual(["publish"]);
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("Publishing didn't work. Publish again.");
  });

  it("says so when the call itself fails, and reports it", async () => {
    const failures: string[] = [];
    setFailureLog(async (context) => {
      failures.push(context);
    });
    const { flow, api } = flowOf();
    api.publish.mockRejectedValueOnce(new Error("gone"));
    await publishTo(flow, destination);
    expect(failures).toContain("publish");
    // No stage reached: nothing was sent (#1014).
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringMatching(
        /stopped while getting your site ready, so nothing was sent\. Publish again\.$/,
      ),
    );
    setFailureLog(undefined);
  });
});

/** A site with a photo in Media, "Shop front.png". */
function withPhoto(): SiteDoc {
  const photo = testImage("photo", {
    fileName: "Shop front.png",
    mimeType: "image/png",
    width: 30_000,
    height: 30_000,
  });
  return { ...publishable(), media: { [photo.id]: photo } };
}

describe("republishTo (4.6b, F-PB-3)", () => {
  const VERSION = { id: "2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d", name: "Before the menu" };

  it("asks main to publish the saved version, its code asked about, the canvas left be", async () => {
    const old = publishable();
    old.settings.general.name = "The old bakery";
    const { flow, api, order } = flowOf({ version: { status: "ok", site: old } });
    await republishTo(flow, destination, VERSION);

    expect(flow.versions.readSite).toHaveBeenCalledWith(SESSION, VERSION.id);
    expect(flow.confirmCode).toHaveBeenCalledWith(old);
    // The version is in the file: nothing to save from the canvas.
    expect(order).toEqual(["publish"]);
    expect(api.publish.mock.calls[0]?.[3]).toEqual({
      replaceOtherSite: false,
      versionId: VERSION.id,
    });
    expect(flow.showLive).toHaveBeenCalled();
  });

  it("leaves the gate to main, which reads the version: the open site's Site Check isn't asked", async () => {
    // The open site has something to fix; the version is main's to check.
    const site = publishable();
    site.settings.address = {};
    const { flow, api } = flowOf({ site });
    await republishTo(flow, destination, VERSION);
    expect(api.publish).toHaveBeenCalled();
  });

  it("says a version with something to fix must be restored to be fixed, Site Check left shut", async () => {
    const { flow } = flowOf({ results: [{ status: "must-fix", count: 2 }] });
    await republishTo(flow, destination, VERSION);
    expect(toast.error).toHaveBeenCalledWith(
      "This version has 2 things to fix before it's published: restore it, fix them in Site Check, then publish.",
    );
    expect(toast.dismiss).toHaveBeenCalledWith("progress");
    expect(flow.showSiteCheck).not.toHaveBeenCalled();
  });

  it.each([
    [
      { reason: "image-too-tall", image: "photo" },
      "This version can't be published: the image “Shop front.png” is too tall. An image can be up to 16,383 pixels tall. Restore the version, crop the image in Media, or replace it with a shorter one, then publish your site.",
    ],
    [
      { reason: "unreadable-image", image: "photo" },
      "This version can't be published: the image “Shop front.png” is larger than 50 megapixels, or its file is damaged. Restore the version, replace the image in Media, then publish your site.",
    ],
    [
      { reason: "not-drawn", item: "Price card", place: "header" },
      "Webforge couldn't draw “Price card” in the Header just now, so this version wasn't published. Try again in a minute, or restore the version, set the item to Don't publish, then publish your site.",
    ],
    [
      { reason: "reserved-name", page: "Aux" },
      "This version can't be published: Windows keeps the name of the page “Aux”, or its folder's, for itself. Restore the version, rename the page in the Pages panel, then publish your site.",
    ],
  ] as const)("says to restore a version to put it right (#2882): %o", async (failure, words) => {
    // Only the version has the picture: the open site's has gone.
    const { flow } = flowOf({
      version: { status: "ok", site: withPhoto() },
      results: [{ status: "failed", ...failure }],
    });
    await republishTo(flow, destination, VERSION);
    expect(toast.error).toHaveBeenCalledWith(words);
    expect(toast.dismiss).toHaveBeenCalledWith("progress");
  });

  it("says the version wasn't republished when the password isn't saved, and to republish it (#2581)", async () => {
    const { flow } = flowOf({ results: [{ status: "sign-in-needed" }] });
    await republishTo(flow, destination, VERSION);
    expect(toast.error).toHaveBeenCalledWith(
      "The version wasn't republished, as this computer doesn't have the destination's password. Edit the destination to type it again, then republish the version.",
    );
    expect(toast.dismiss).toHaveBeenCalledWith("progress");
    expect(flow.showDestinations).toHaveBeenCalled();
  });

  it("leaves Site Check's page sizes as they are: a version isn't the open site (#2286)", async () => {
    const { flow } = flowOf({ results: [{ ...LIVE, sizes: SIZES }] });
    await republishTo(flow, destination, VERSION);
    expect(flow.showLive).toHaveBeenCalled();
    expect(flow.measured).not.toHaveBeenCalled();
  });

  it("keeps the version when it asks before replacing another site in the folder (A8)", async () => {
    const { flow, api } = flowOf({ results: [{ status: "failed", reason: "other-site" }, LIVE] });
    await republishTo(flow, destination, VERSION);
    expect(api.publish.mock.calls.map((call) => call[3])).toEqual([
      { replaceOtherSite: false, versionId: VERSION.id },
      { replaceOtherSite: true, versionId: VERSION.id },
    ]);
  });

  it.each([
    [
      { status: "not-found" },
      "That version is no longer in this site, so it can't be republished. Choose another version.",
    ],
    [
      { status: "unreadable", reason: "newer-format" },
      "Webforge can't read that version, so it can't be republished. Choose another version.",
    ],
    [{ status: "failed", reason: "stale-session" }, "Publishing didn't work. Publish again."],
  ] as const)("publishes nothing when the version can't be read (%o)", async (version, said) => {
    const { flow, api } = flowOf({ version });
    await republishTo(flow, destination, VERSION);
    expect(api.publish).not.toHaveBeenCalled();
    expect(flow.confirmCode).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(said);
  });

  it("publishes nothing when the owner stops at the question about the version's code", async () => {
    const { flow, api } = flowOf({ code: { go: false } });
    await republishTo(flow, destination, VERSION);
    expect(api.publish).not.toHaveBeenCalled();
  });

  it("says what main found when the version went while it was asked about", async () => {
    const { flow } = flowOf({ results: [{ status: "failed", reason: "no-version" }] });
    await republishTo(flow, destination, VERSION);
    expect(toast.error).toHaveBeenCalledWith(
      "That version is no longer in this site, so it can't be republished. Choose another version.",
    );
    expect(toast.dismiss).toHaveBeenCalledWith("progress");
  });
});

describe("publishFailure", () => {
  it("names the page to rename, and the image to replace as Media shows it", () => {
    const site = withPhoto();
    expect(
      publishFailure({ status: "failed", reason: "reserved-name", page: "Contact" }, site),
    ).toContain("The page “Contact” can't be published");
    expect(
      publishFailure({ status: "failed", reason: "unreadable-image", image: "photo" }, site),
    ).toContain("The image “Shop front.png” can't be published");
    expect(
      publishFailure({ status: "failed", reason: "image-too-tall", image: "photo" }, site),
    ).toBe(
      "The image “Shop front.png” can't be published: it's too tall. An image can be up to 16,383 pixels tall. Crop it in Media, or replace it with a shorter one, and publish again.",
    );
    expect(
      publishFailure({ status: "failed", reason: "not-drawn", item: "Map", page: "About" }, site),
    ).toBe(
      "Webforge couldn't draw “Map” on the page “About” just now, so nothing was sent. Try again in a minute, or set it to Don't publish and publish without it.",
    );
  });
});

describe("publishFailure by stage (#1014)", () => {
  it("tells a failure with no reason of its own by the last stage it reached", () => {
    const site = publishable();
    const failed = { status: "failed", reason: "unknown" } as const;
    expect(publishFailure(failed, site)).toMatch(/getting your site ready, so nothing was sent/);
    expect(publishFailure(failed, site, { reached: "fonts" })).toMatch(/getting your site ready/);
    expect(publishFailure(failed, site, { reached: "preparing" })).toMatch(
      /couldn't compare your site with what's on your host, so nothing was sent\. Check your internet connection/,
    );
    expect(
      publishFailure({ status: "failed", reason: "failed" }, site, { reached: "uploading" }),
    ).toMatch(/stopped while sending your files/);
    for (const reached of ["finishing", "verifying"] as const) {
      expect(publishFailure(failed, site, { reached })).toMatch(
        /Your files were sent, but .+ couldn't check that your website is live\. Open its address/,
      );
    }
    // A failure with its own reason keeps its own words, whatever the stage.
    expect(
      publishFailure({ status: "failed", reason: "unauthorized" }, site, { reached: "uploading" }),
    ).toMatch(/^Your host refused the user name or password/);
  });
});

describe("publishProgressText", () => {
  it("counts from 1, and names the other stages", () => {
    expect(publishProgressText({ stage: "images", done: 0, total: 3 })).toBe(
      "Preparing image 1 of 3",
    );
    expect(publishProgressText({ stage: "uploading", done: 11, total: 12 })).toBe(
      "Sending file 12 of 12",
    );
    expect(publishProgressText({ stage: "preparing" })).toBe("Comparing with what's on your host");
    expect(publishProgressText({ stage: "finishing" })).toBe("Waiting for Netlify to finish");
    expect(publishProgressText({ stage: "verifying" })).toBe("Checking your site is live");
  });
});
