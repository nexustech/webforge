import { describe, expect, it, vi } from "vitest";
import { clipboardChannels } from "../../shared/ipc/clipboard.js";
import { postsChannels } from "../../shared/ipc/posts.js";
import { projectChannels } from "../../shared/ipc/project.js";
import { siteChannels } from "../../shared/ipc/site.js";
import type { ElementClipboard } from "../clipboard.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import type { ProjectDeps, ProjectDialogs } from "../project-ipc.js";
import type { ProjectSession } from "../project-session.js";
import { projectDepsForTest } from "../project-session.test-helper.js";
import { siteCallsFeature } from "./site-calls.js";

/** The project calls' deps without session and dialogs, as `SiteCallsDeps.options` has them. */
const optionsOf = ({ session: _session, dialogs: _dialogs, ...options }: ProjectDeps) => options;

describe("siteCallsFeature (#985)", () => {
  it("registers the open site's calls once Electron is ready, and nothing before", () => {
    const fake = fakeIpc();
    const feature = siteCallsFeature({
      session: {} as ProjectSession,
      dialogs: {} as ProjectDialogs,
      // What the app gives as options: no session or dialogs of their own.
      options: optionsOf(
        projectDepsForTest({ session: {} as ProjectSession, dialogs: {} as ProjectDialogs }),
      ),
      net: { request: vi.fn() },
      packaged: true,
      clipboard: {} as ElementClipboard,
      writeText: vi.fn(),
      imports: { run: vi.fn(), cancel: vi.fn() },
      choosePostFiles: vi.fn(),
    });
    expect(fake.channels()).toEqual([]);

    feature.register?.(fake.ipc, trustedSender);

    expect(fake.channels()).toEqual(
      expect.arrayContaining([
        projectChannels.open.channel,
        siteChannels.bundleFile.channel,
        clipboardChannels.write.channel,
        postsChannels.chooseFiles.channel,
      ]),
    );
  });
});
