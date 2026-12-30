import { findNode } from "@webforge/model";
import { readTemplates } from "@webforge/templates/node";
import { describe, expect, it } from "vitest";
import { onTemplate } from "./on-template.test-helper.js";

const app = { app: "Claude" };

/** An app on a new site from the template `id`: what it adds to its Home page, and the marks. */
function writingOn(id: string) {
  const folder = readTemplates().find(({ template }) => template.id === id);
  if (folder === undefined) throw new Error(`No template ${id}`);
  const { api, history, site } = onTemplate(folder);
  const location = { kind: "page", pageId: site.homePageId };
  const plansInput = (prices: readonly string[]) => ({
    location,
    type: "Pricing",
    parentId: null,
    slot: null,
    values: {
      title: "What it costs",
      items: prices.map((price) => ({ type: "PricingPlan", values: { name: "Visit", price } })),
    },
  });
  const run = async (name: string, input: object) => {
    const done = await api.run(name, input, app);
    if (done.status !== "done") throw new Error(JSON.stringify(done));
    return done;
  };
  const say = (text: string) => ({
    location,
    type: "Hero",
    parentId: null,
    slot: null,
    values: { title: text },
  });
  /** The prices written so far, of `prices`, that aren't marked: they'd pass for the business's. */
  const unmarked = (prices: readonly string[]) => {
    const found: string[] = [];
    findNode(history.document.getState().pages[site.homePageId]?.doc.content ?? [], (node) => {
      const { price, examples } = node.props;
      const written = typeof price === "string" && prices.includes(price);
      if (node.type === "PricingPlan" && written && examples?.price !== true) found.push(price);
      return false;
    });
    return found;
  };
  return { run, say, plansInput, unmarked, pageId: site.homePageId };
}

describe("prices an app makes up on a template's new site (#3069, PR 3107's review)", () => {
  it.each([
    ["restaurant", ["£6", "£8", "£5", "£9"]],
    ["photographer", ["£60", "£250", "£25"]],
    ["salon", ["£2", "£4", "£6", "£12"]],
    ["trades", ["£7", "£10"]],
  ])("%s: each is marked, whatever its texts count", async (id, prices) => {
    const { run, plansInput, unmarked } = writingOn(id);
    await run("addNode", plansInput(prices));
    expect(unmarked(prices)).toEqual([]);
  });

  it("are marked though the app wrote their numbers before: in a command, or a plan", async () => {
    const prices = ["£45", "£12", "£850"];
    const texts = ["We have 12 tables and 45 kinds of cake", "Boiler swaps from 850"];
    const apart = writingOn("trades");
    for (const text of texts) await apart.run("addNode", apart.say(text));
    await apart.run("addNode", apart.plansInput(prices));
    expect(apart.unmarked(prices)).toEqual([]);

    const planned = writingOn("trades");
    const inputs = [...texts.map(planned.say), planned.plansInput(prices)];
    await planned.run("plan", {
      title: "Prices",
      commands: inputs.map((input) => ({ name: "addNode", input })),
    });
    expect(planned.unmarked(prices)).toEqual([]);
  });

  it("are marked though a page's title or description, or Site Settings, has the amount, which can't be marked", async () => {
    const { run, plansInput, unmarked, pageId } = writingOn("trades");
    await run("renamePage", { pageId, title: "Boiler swaps from 850" });
    await run("updatePageSettings", { pageId, description: "Full service from 900" });
    await run("addNode", plansInput(["£850", "£900"]));
    expect(unmarked(["£850", "£900"])).toEqual([]);
    // With a currency too, and in Site Settings.
    await run("updatePageSettings", { pageId, description: "Full service from £950" });
    const contact = { openingHoursNote: "Late visits are £60" };
    await run("updateSettings", { contact });
    await run("addNode", plansInput(["£950", "£60"]));
    expect(unmarked(["£950", "£60"])).toEqual([]);
  });
});
