import { describe, expect, it, vi } from "vitest";
import { netlifyChannels } from "../../shared/ipc/netlify.js";
import { previewChannels } from "../../shared/ipc/preview.js";
import { publishChannels } from "../../shared/ipc/publish.js";
import { siteChannels } from "../../shared/ipc/site.js";
import { SITE_PICTURE } from "../../shared/site-picture.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import type { ProjectSession } from "../project-session.js";
import { siteContent } from "./site-content.test-helper.js";
import { picturesWith, type SiteOutputDeps, siteOutput } from "./site-output.js";

/** The site's output, with nothing open and no worker that would start. */
function setUp() {
  const forkWorker = vi.fn(() => {
    throw new Error("No worker in this test");
  });
  const deps: SiteOutputDeps = {
    session: {} as ProjectSession,
    codeTrust: { trusted: vi.fn() },
    fonts: { fontsOf: vi.fn(), previewFontsOf: vi.fn() },
    dialogs: {
      export: {} as SiteOutputDeps["dialogs"]["export"],
      publish: { chooseKeyFile: vi.fn() },
      preview: { choosePageFileToSave: vi.fn() },
    },
    credentials: {} as SiteOutputDeps["credentials"],
    forkWorker,
    electron: {
      shell: { openExternal: vi.fn(), openPath: vi.fn(), showItemInFolder: vi.fn() },
    } as unknown as SiteOutputDeps["electron"],
    packaged: true,
    mainWindow: () => undefined,
    versionsKept: () => 10,
    flush: async () => undefined,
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
