import { ownDrawingKey } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { describe, expect, it, vi } from "vitest";
import { netlifyChannels } from "../../shared/ipc/netlify.js";
import { previewChannels } from "../../shared/ipc/preview.js";
import { publishChannels } from "../../shared/ipc/publish.js";
import { type SiteContent, siteChannels } from "../../shared/ipc/site.js";
import { SITE_PICTURE } from "../../shared/site-picture.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import type { ProjectSession } from "../project-session.js";
import { createPublishStage } from "../publish/publish-stage.js";
import { siteContent } from "./site-content.test-helper.js";
import { picturesWith, type SiteOutputDeps, siteOutput } from "./site-output.js";

/** The site's output, with nothing open and no worker that would start. */
function setUp(changes: Partial<SiteOutputDeps> = {}) {
  const forkWorker = vi.fn(() => {
    throw new Error("No worker in this test");
  });
  const deps: SiteOutputDeps = {
    session: {} as ProjectSession,
    codeTrust: { trusted: vi.fn(async () => () => true) },
    fonts: {
      fontsOf: vi.fn(async () => ({ fonts: [], families: [] })),
      previewFontsOf: vi.fn(async () => ({ fonts: [], families: [] })),
    },
    dialogs: {
      export: { chooseExportFolder: async () => "C:/Sites/Bakery", chooseExportZip: vi.fn() },
      publish: { chooseKeyFile: vi.fn() },
      preview: { choosePageFileToSave: vi.fn(async () => "C:/Sites/Home.png") },
    },
    credentials: {} as SiteOutputDeps["credentials"],
    forkWorker,
    electron: {
      app: { getPath: () => "C:/Data" },
      shell: { openExternal: vi.fn(), openPath: vi.fn(), showItemInFolder: vi.fn() },
    } as unknown as SiteOutputDeps["electron"],
    packaged: true,
    mainWindow: () => undefined,
    versionsKept: () => 10,
    flush: async () => "saved",
    publishStage: createPublishStage(),
    drawOwn: vi.fn(),
    ...changes,
  };
  return { output: siteOutput(deps), forkWorker };
}

describe("picturesWith (#1561, #2129)", () => {
  it("draws a picture from a build of its page alone, given up with its signal", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8]);
    const render = vi.fn(async (..._args: unknown[]) => ({
      drawn: { data: jpeg, cut: false },
    }));
    const drawPage = vi.fn(async (..._args: unknown[]) => ({ data: jpeg, cut: false }));
    const given = new AbortController();
    const site = siteContent("Now");

    const pictureOf = picturesWith(
      { render } as unknown as Parameters<typeof picturesWith>[0],
      drawPage,
    );

    expect(await pictureOf("session", site, "index.html", given.signal)).toBe(jpeg);
    expect(render).toHaveBeenCalledWith("session", site, "index.html", expect.any(Function), {
      signal: given.signal,
      forPicture: true,
    });
    // Drawn with the drawing's own signal, which also aborts when its time is over (#2577).
    const drawing = new AbortController().signal;
    const draw = render.mock.calls[0]?.[3] as (url: string, signal: AbortSignal) => unknown;
    await draw("http://x/", drawing);
    expect(drawPage).toHaveBeenCalledWith("http://x/", SITE_PICTURE.width, "thumbnail", drawing);
  });
});

describe("the site's own components in what is built (C5, #2163)", () => {
  const card = testComponent("pricecard0000000");
  const SESSION = "11111111-1111-4111-8111-111111111111";
  /** A site the window sends, claiming a drawing of its own. */
  const sent = () => {
    const { snapshot, ...content } = siteContent("Bakery");
    const node = testNode(card.type, "a", { text: "Cakes" });
    const pages = snapshot.pages.map((page) => ({
      ...page,
      doc: { ...page.doc, content: [node] },
    }));
    const forged = { [ownDrawingKey(card, node.props)]: { html: "<p>forged</p>" } };
    const { source: _source, kept: _kept, ...listed } = card;
    return {
      ...content,
      snapshot: { ...snapshot, pages, components: { [card.id]: listed }, drawings: forged },
      sources: { [card.id]: "card()" },
    } as unknown as SiteContent;
  };
  const key = ownDrawingKey(card, { text: "Cakes" });
  const worker = (posted: unknown[]) => {
    const made = { postMessage: (m: unknown) => posted.push(m), on: () => made, kill: () => true };
    return made as unknown as ReturnType<SiteOutputDeps["forkWorker"]>;
  };
  const setUpBuild = (drawOwn: SiteOutputDeps["drawOwn"], projectId = () => "project") => {
    const posted: unknown[] = [];
    const { output } = setUp({
      drawOwn,
      forkWorker: () => worker(posted),
      session: {
        projectId,
        forSession: () => ({
          staleReason: () => undefined,
          readMedia: async () => undefined,
          setExportChoices: async () => undefined,
        }),
      } as unknown as ProjectSession,
    });
    const fake = fakeIpc();
    output.export.register?.(fake.ipc, trustedSender);
    output.preview.register?.(fake.ipc, trustedSender);
    return { posted, fake };
  };
  const untrusted = () =>
    vi.fn<SiteOutputDeps["drawOwn"]>(async () => ({ status: "untrusted" as const }));
  const built = { snapshot: { drawings: { [key]: { problem: "untrusted" } } } };

  it("exports only what main's trusted draw gave, whatever the window sent", async () => {
    const drawOwn = untrusted();
    const { posted, fake } = setUpBuild(drawOwn);

    void fake.invoke(
      siteChannels.export,
      SESSION,
      {
        ...sent(),
        choices: { format: "folder", minify: false, developerFiles: false, askWebAddress: true },
        output: { minify: false, developerFiles: false },
      },
      "44444444-4444-4444-8444-444444444444",
    );

    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ job: built });
    expect(JSON.stringify(posted)).not.toContain("forged");
    expect(drawOwn).toHaveBeenCalledWith(
      "project",
      expect.objectContaining({ source: "card()" }),
      expect.objectContaining({ text: "Cakes" }),
      { afresh: false },
    );
  });

  it("previews only that too", async () => {
    const drawOwn = untrusted();
    const { posted, fake } = setUpBuild(drawOwn);

    void fake.invoke(previewChannels.open, SESSION, sent(), "index.html");

    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ job: built });
    expect(JSON.stringify(posted)).not.toContain("forged");
    expect(drawOwn).toHaveBeenCalled();
  });

  /** Main's draw, which can't draw just then: the third of its answers' options is `afresh`. */
  const cannot = () =>
    vi.fn<SiteOutputDeps["drawOwn"]>(async () => ({ status: "failed", reason: "start" }));

  it("previews without one that can't be drawn just then, and tries nothing afresh", async () => {
    const drawOwn = cannot();
    const { posted, fake } = setUpBuild(drawOwn);

    void fake.invoke(previewChannels.open, SESSION, sent(), "index.html");

    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ job: { snapshot: { drawings: {} } } });
    expect(drawOwn.mock.calls.map(([, , , how]) => how?.afresh)).toEqual([false, false]);
  });

  it("saves no page with one that can't be drawn just then, and names it", async () => {
    const drawOwn = cannot();
    const { posted, fake } = setUpBuild(drawOwn);

    const page = { page: "index.html", name: "Home", width: 1280, kind: "png" } as const;
    const id = "44444444-4444-4444-8444-444444444444";
    const result = await fake.invoke(previewChannels.savePage, SESSION, sent(), page, id);

    expect(result).toMatchObject({ status: "failed", reason: "not-drawn", item: "Own" });
    expect(drawOwn.mock.calls.map(([, , , how]) => how?.afresh)).toEqual([false, true]);
    expect(posted).toEqual([]);
  });

  it("draws nothing for a site that another replaced as it was drawn", async () => {
    let open = "project";
    const drawOwn = vi.fn<SiteOutputDeps["drawOwn"]>(async () => {
      open = "another";
      return { status: "drawn", html: "<p>Cakes</p>" };
    });
    const { posted, fake } = setUpBuild(drawOwn, () => open);

    const result = await fake.invoke(
      siteChannels.export,
      SESSION,
      {
        ...sent(),
        choices: { format: "folder", minify: false, developerFiles: false, askWebAddress: true },
        output: { minify: false, developerFiles: false },
      },
      "44444444-4444-4444-8444-444444444444",
    );

    expect(result).toEqual({ status: "canceled" });
    expect(drawOwn).toHaveBeenCalledOnce();
    expect(posted).toEqual([]);
  });
});

describe("siteOutput (#985)", () => {
  it("starts no worker until a preview, an export or a publish asks for one", () => {
    expect(setUp().forkWorker).not.toHaveBeenCalled();
  });

  it("registers the preview's, the export's and publishing's calls once Electron is ready", () => {
    const { output } = setUp();
    const fake = fakeIpc();

    // Each feature; `pictureOf` is a function the versions feature takes (#1561).
    for (const feature of Object.values(output)) {
      if (typeof feature === "object") feature.register?.(fake.ipc, trustedSender);
    }

    expect(fake.channels()).toEqual(
      expect.arrayContaining([
        previewChannels.open.channel,
        previewChannels.savePage.channel,
        siteChannels.export.channel,
        publishChannels.destinations.channel,
        publishChannels.publish.channel,
        publishChannels.testConnection.channel,
        netlifyChannels.status.channel,
      ]),
    );
  });
});
