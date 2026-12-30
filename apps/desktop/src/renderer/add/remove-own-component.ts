import { plural, t } from "@webforge/i18n";
import { type ComponentId, isKeyOf, oneLine } from "@webforge/model";
import type { EditorSession } from "../editor/editor-session.js";
import { componentReach, removeComponent } from "../editor/site-components.js";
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
  // What's being typed is part of the site first, so nothing is left to wait for once it's confirmed.
  await session.sendHeldText();
  const site = session.history.document.getState();
  const component = isKeyOf(site.components, id) ? site.components[id] : undefined;
  if (component === undefined) return;
  const { uses, pages } = componentReach(site, component);
  if (pages > 0) {
    const confirmed = await siteWide.confirmSiteWide({
      action: plural("add.ownDelete.title", uses, {
        name: oneLine(component.descriptor.label, 200),
      }),
      description: t("add.ownDelete.description"),
      confirm: t("add.sharedDelete"),
      destructive: false,
      skippable: true,
      affectedPages: pages,
    });
    if (!confirmed) return;
  }
  await removeComponent(session, id);
}
