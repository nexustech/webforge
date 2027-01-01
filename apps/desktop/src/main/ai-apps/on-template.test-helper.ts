import { type CommandHost, createCommandApi, madeUpRecord } from "@webforge/commands";
import { createHistoryManager } from "@webforge/history";
import type { SiteDoc } from "@webforge/model";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { siteFromTemplate } from "@webforge/templates";
import type { readTemplates } from "@webforge/templates/node";

/** A new site from a template, nothing said of the business, and an app's commands on it. */
export function onTemplate({ template, images }: ReturnType<typeof readTemplates>[number]) {
  const site = siteFromTemplate(template, images, {
    name: "Rosa's",
    theme: template.site.theme,
    business: {},
  });
  const history = createHistoryManager<SiteDoc>({ initial: site });
  const host: CommandHost = {
    history,
    run: (label, recipe) => history.run(label, recipe),
    editing: () => false,
    mode: () => "design",
    published: () => false,
    catalogue: () => CATALOGUE,
    confirm: async () => true,
    sendHeldText: async () => undefined,
    checkComponent: async () => ({ status: "failed" }),
    madeUp: madeUpRecord(),
    codeWritten: () => undefined,
    linksLeft: () => undefined,
  };
  return { site, history, api: createCommandApi(host) };
}
