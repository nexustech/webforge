import type { ProjectResult } from "../../shared/ipc-contract.js";
import type { ProjectSession } from "../project-session.js";
import type { BuildReadSite } from "./site-readers.js";
import { replaceOpenSite, type SiteReplacing } from "./site-switch.js";

/** What {@link openReadSite} works with: each feature's own options have them. */
type OpenReadSiteDeps = SiteReplacing & {
  readonly session: Pick<ProjectSession, "create">;
  readonly dialogs: { chooseNewProjectPath(siteName: string): Promise<string | undefined> };
  /** The person is asked where to save it: the window's notice hides (#1788). */
  readonly asking: () => void;
  /** They have chosen: the window says the site is opening. */
  readonly chosen: () => void;
};

/**
 * Opens what was read, a site's ZIP (4.7) or a version (4.6), as a new site named `name`, built by
 * `build` where the person chooses (#2751). `leaving` runs once the open site may go.
 */
export async function openReadSite(
  deps: OpenReadSiteDeps,
  { name, build }: { readonly name: string; readonly build: BuildReadSite },
  leaving: () => void = () => undefined,
): Promise<ProjectResult> {
  // Where to save it is the person's to choose: nothing shows under that dialog.
  deps.asking();
  const path = await deps.dialogs.chooseNewProjectPath(name);
  if (path === undefined) return { status: "canceled" };
  deps.chosen();
  return replaceOpenSite(deps, (beforeOpen) => {
    leaving();
    return deps.session.create(path, { build: (_writer, at) => build(at, name), beforeOpen });
  });
}
