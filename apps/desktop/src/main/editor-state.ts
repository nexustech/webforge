import type { SiteUiChange, SiteUiState, UiStateResult } from "../shared/ipc-contract.js";
import { type SiteStore, saveFailure } from "./site/site-store.js";

/**
 * The open site's editor state, or `null` without an open site, with when it was last published
 * for Site Check (F-CM-8), and whether it has a Netlify destination for its forms (4.2).
 */
export function uiState(site: SiteStore): Promise<SiteUiState | null> {
  // Named, as `setUiState` does.
  return site.withStore<SiteUiState | null>(
    "shared",
    (store) => {
      const published = store.readMeta("lastPublishedAt");
      return {
        editorMode: store.readMeta("editorMode"),
        siteCheckIgnored: store.readMeta("siteCheckIgnored"),
        ...(published === undefined ? {} : { lastPublishedAt: published }),
        onNetlify: store.readMeta("publishDestinations").some(({ kind }) => kind === "netlify"),
      };
    },
    () => null,
  );
}

/**
 * Remembers the parts of the editor state in `change` with the open site (not a site change:
 * never versioned).
 */
export function setUiState(site: SiteStore, change: SiteUiChange): Promise<UiStateResult> {
  return site.withStore<UiStateResult>(
    "shared",
    (store) => {
      try {
        if (change.editorMode !== undefined) store.writeMeta("editorMode", change.editorMode);
        if (change.siteCheckIgnored !== undefined) {
          store.writeMeta("siteCheckIgnored", change.siteCheckIgnored);
        }
        return { status: "saved" };
      } catch (error) {
        // A write-protected file too: it can't be remembered there, however often it's tried.
        return saveFailure(error, "Webforge could not remember the editor state");
      }
    },
    (reason) => ({ status: "failed", reason }),
  );
}
