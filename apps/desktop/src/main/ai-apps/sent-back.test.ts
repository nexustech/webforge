import { type CommandHost, createCommandApi } from "@webforge/commands";
import { createHistoryManager } from "@webforge/history";
import { itemFieldsOfKind, type NodeDoc, type SiteDoc, TEXTS } from "@webforge/model";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import { siteFromTemplate } from "@webforge/templates";
import { readTemplates } from "@webforge/templates/node";
import { describe, expect, it } from "vitest";

/** Where an element is, as the commands name it. */
type Location =
  | { readonly kind: "page"; readonly pageId: string }
  | { readonly kind: "layout"; readonly part: "header" | "footer" };

/** Every element of `site` with its location. */
function placedIn(site: SiteDoc): { readonly location: Location; readonly node: NodeDoc }[] {
  const lists: readonly (readonly [Location, readonly NodeDoc[]])[] = [
    [{ kind: "layout", part: "header" }, site.layout.header],
    [{ kind: "layout", part: "footer" }, site.layout.footer],
    ...Object.values(site.pages).map(
      (page) => [{ kind: "page", pageId: page.id }, page.doc.content] as const,
    ),
  ];
  const inside = (node: NodeDoc): NodeDoc[] => [
    node,
    ...Object.values(node.props).flatMap((value) =>
      Array.isArray(value)
        ? value.filter((item): item is NodeDoc => item?.props !== undefined).flatMap(inside)
        : [],
    ),
  ];
  return lists.flatMap(([location, nodes]) =>
    nodes.flatMap(inside).map((node) => ({ location, node })),
  );
}

/** Every mark in `site`, by element. */
const marksOf = (site: SiteDoc) =>
  Object.fromEntries(
    placedIn(site).flatMap(({ location, node }) =>
      node.props.examples === undefined
        ? []
        : [[`${JSON.stringify(location)} ${node.props.id}`, node.props.examples]],
    ),
  );

describe("a template's texts sent back by an AI app as it reads them (#3081)", () => {
  const app = { app: "Claude" };
  it.each(readTemplates().map((each) => [each.template.id, each] as const))(
    "%s: no example is added or lost",
    async (_, { template, images }) => {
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
      };
      const api = createCommandApi(host);
      const before = marksOf(history.document.getState());
      let sent = 0;
      for (const { location, node } of placedIn(site)) {
        const nodeId = node.props.id;
        const read = api.query("fields", { location, nodeId });
        if (read.status !== "done") throw new Error(`${nodeId}: ${read.message}`);
        const { fields } = read.data as { fields: Record<string, { value?: unknown }> };
        const component = CATALOGUE[node.type];
        const values = Object.fromEntries(
          Object.entries(component?.fields ?? {}).flatMap(([name, field]) => {
            const judged =
              TEXTS.has(field.kind) ||
              component?.ratings?.includes(name) === true ||
              itemFieldsOfKind(field, TEXTS).length > 0;
            const value = fields[name]?.value;
            // A list written without ids for its items (Restaurant's *How many of you?*) is refused
            // whole, so nothing in it is marked or cleared.
            const refused =
              field.kind === "list" &&
              Array.isArray(value) &&
              value.some((item) => typeof item?.id !== "string");
            return judged && !refused && value !== undefined ? [[name, value]] : [];
          }),
        );
        if (Object.keys(values).length === 0) continue;
        const done = await api.run("updateFields", { location, nodeId, values }, app);
        expect(done.status, `${node.type} ${nodeId}: ${JSON.stringify(done)}`).toBe("done");
        sent += 1;
      }
      expect(sent).toBeGreaterThan(0);
      expect(marksOf(history.document.getState())).toEqual(before);
    },
  );
});
