import { createSite, type PublishDestination, type SiteDoc } from "@webforge/model";
import { vi } from "vitest";
import type { ListedDestination, PublishApi, PublishResult } from "../../shared/ipc/publish.js";
import type { NetlifySaveCalls } from "./destinations-controller.js";
import type { PublishDialogApi } from "./PublishDialog.js";

/**
 * Main's side of the Publish dialog's destinations, for its tests and its controller's (#2010):
 * written once, as both need the same.
 */

/** The opening of the site the window was loaded for. */
export const SESSION = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
/** A host's SSH key, as main reads it. */
export const HOST_KEY = "SHA256:nThbg6kXUpJWGl7E1IGOCspRomTxdCARLviKw6E5SY8";
/** The site Netlify makes on request. */
export const MADE = {
  id: "9e8d7c6b-1111-4222-8333-444455556666",
  name: "brave-otter-1a2b",
  url: "https://brave-otter-1a2b.netlify.app",
};

/** A publish that went live, and was found there. */
export const LIVE: Extract<PublishResult, { status: "published" }> = {
  status: "published",
  url: "https://www.rosasbakery.co.uk/",
  check: "live",
  uploaded: 12,
  unchanged: 0,
  removed: 0,
  versionSaved: true,
};

/** A site Site Check lets publish: nothing to fill in, and its web address. */
export function publishable(): SiteDoc {
  const site = createSite({
    name: "Rosa's Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Not found",
  });
  site.settings.address.url = "https://www.rosasbakery.co.uk";
  return site;
}

/** The main process's side, listing `listed` and changing it as asked; each call a spy. */
export function fakePublish(listed: ListedDestination[]) {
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
        settings: draft.settings as Extract<
          PublishDestination,
          { kind: "file-transfer" }
        >["settings"],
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
    testConnection: vi.fn<PublishApi["testConnection"]>(async () => ({ ok: true })),
    readHostKey: vi.fn<PublishApi["readHostKey"]>(async () => ({
      status: "read",
      hostKey: HOST_KEY,
    })),
    chooseKeyFile: vi.fn<PublishApi["chooseKeyFile"]>(async () => ({ status: "cancelled" })),
  } satisfies PublishDialogApi;
}

/**
 * Netlify's calls that save: {@link MADE} made on request, no sites listed, a test, and a save; each
 * a spy.
 */
export function fakeNetlifySaves() {
  return {
    sites: vi.fn<NetlifySaveCalls["sites"]>(async () => ({ status: "listed", sites: [] })),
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
        ...(draft.site.url === undefined ? {} : { url: draft.site.url }),
      },
    })),
  };
}
