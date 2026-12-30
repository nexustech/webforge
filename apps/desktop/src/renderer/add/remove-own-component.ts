import { plural, t } from "@webforge/i18n";
import type { ComponentId } from "@webforge/model";
import { shownComponentName } from "@webforge/site-components";
import type { EditorSession } from "../editor/editor-session.js";
import { removeComponent } from "../editor/site-components.js";
import type { SiteWideConfirm } from "../shell/confirm-site-wide.js";

/**
 * Deletes the site's own component `id` and every use of it (C7, #2165), first asking, with how many
 * uses and pages that takes in (D7), when a page shows one. One undo step, which a notice offers.
 */
export async function removeOwnComponent(
  session: Pick<EditorSession, "history" | "ui" | "edit" | "sendHeldText">,
  id: ComponentId,
  siteWide: Pick<SiteWideConfirm, "confirmSiteWide">,
): Promise<void> {
  await removeComponent(session, id, async ({ descriptor }, { uses, pages }) => {
    if (pages === 0) return true;
    return siteWide.confirmSiteWide({
      action: plural("add.ownDelete.title", uses, { name: shownComponentName(descriptor) }),
      description: t("add.ownDelete.description"),
      confirm: t("add.sharedDelete"),
      destructive: false,
      skippable: true,
      affectedPages: pages,
    });
  });
}
