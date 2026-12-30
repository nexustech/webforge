import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BLANK_TEMPLATE_ID, TEMPLATE_IDS } from "@webforge/templates";
import { readTemplates } from "@webforge/templates/node";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import { templatesChannels } from "../shared/ipc/templates.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { IPC_FAILED } from "./ipc.js";
import { templatesFeature } from "./templates-ipc.js";

/**
 * New Site's list of templates, called as from the app's page, or from another frame when
 * `trusted` is false (#1981).
 */
function invoker(trusted = true) {
  const fake = fakeIpc();
  templatesFeature({ templates: readTemplates }).register?.(fake.ipc, trustedSender);
  return () =>
    trusted
      ? fake.invoke(templatesChannels.list)
      : fake.invokeFrom("https://elsewhere.example/", templatesChannels.list);
}

/** The templates New Site lists: every one the app ships but Blank, which it offers on its own. */
const LISTED = TEMPLATE_IDS.filter((id) => id !== BLANK_TEMPLATE_ID);

describe("templatesFeature (2.14a)", () => {
  const tempDir = tempDirFactory("webforge-thumbnails-");

  it("lists the templates the app ships, without their content, with their thumbnails", async () => {
    const [cafe] = readTemplates();
    const listed = (await invoker()()) as { id: string }[];
    expect(listed[0]).toEqual({
      id: "cafe",
      category: "food",
      example: true,
      pages: 4,
      // Its pages for the quick start's Pages step (3.11b), "Page not found" left out.
      pageList: [
        { id: "cafe-home", title: "Home", home: true, staysPage: false },
        { id: "cafe-menu", title: "Our Menu", home: false, staysPage: false },
        { id: "cafe-about", title: "About us", home: false, staysPage: false },
        { id: "cafe-visit", title: "Visit us", home: false, staysPage: false },
      ],
      theme: "bistro",
      thumbnail: `data:image/png;base64,${readFileSync(cafe?.thumbnail ?? "").toString("base64")}`,
    });
    // Every other template too, in the order the app ships them.
    expect(listed.map((each) => each.id)).toEqual(LISTED);
  });

  it("says which page stays a page of its own on a one-page site: Launch's privacy page (#1634)", async () => {
    const listed = (await invoker()()) as {
      id: string;
      pageList: { id: string; staysPage: boolean }[];
    }[];
    const staying = listed.flatMap(({ pageList }) => pageList.filter((page) => page.staysPage));
    expect(staying.map(({ id }) => id)).toEqual(["launch-privacy"]);
  });

  it("leaves Blank out: New Site offers it on its own (2.15c)", async () => {
    const listed = (await invoker()()) as { id: string }[];
    expect(listed.map((each) => each.id)).not.toContain("blank");
  });

  it("sends no thumbnail for a template without one (2.14b)", async () => {
    const fake = fakeIpc();
    templatesFeature({
      templates: () =>
        readTemplates().map((folder) => ({ ...folder, thumbnail: "/no/such/thumbnail.png" })),
    }).register?.(fake.ipc, trustedSender);
    const listed = await fake.invoke(templatesChannels.list);
    expect(listed).toEqual(LISTED.map((id) => expect.objectContaining({ id, thumbnail: null })));
  });

  it("refuses a renderer it does not trust", async () => {
    await expect(invoker(false)()).rejects.toThrow(IPC_FAILED);
  });

  it("reads each thumbnail once, however often New Site lists them (#456 review)", async () => {
    const dir = tempDir();
    const thumbnail = join(dir, "thumbnail.png");
    writeFileSync(thumbnail, new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    const read = vi.fn(() => readTemplates().map((folder) => ({ ...folder, thumbnail })));
    const fake = fakeIpc();
    templatesFeature({ templates: read }).register?.(fake.ipc, trustedSender);
    const list = () => fake.invoke(templatesChannels.list);

    const first = await list();
    // Gone from disk: a second list that read it again would have no thumbnail.
    rmSync(thumbnail);
    const second = await list();

    expect(second).toEqual(first);
    // Every template but Blank (2.15c).
    expect(second).toEqual(
      LISTED.map((id) =>
        expect.objectContaining({ id, thumbnail: "data:image/png;base64,iVBORw==" }),
      ),
    );
    expect(read).toHaveBeenCalledOnce();
  });
});
