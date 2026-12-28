import { reason } from "@webforge/i18n";
import type { NodeDoc } from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { describe, expect, it } from "vitest";
import { usableFields } from "./usable-fields.js";

const { Faq } = siteLibrary.components;
if (Faq === undefined) throw new Error("no FAQ");
/** An FAQ whose title can be beside its questions unless it's told to be narrow. */
const wide = {
  ...Faq,
  defaults: { ...Faq.defaults, contentWidth: "wide" },
  fields: {
    ...Faq.fields,
    titlePlace: {
      ...Faq.fields.titlePlace,
      kind: "select",
      label: "Title place",
      options: [],
      unavailable: ({ contentWidth }: Readonly<Record<string, unknown>>) =>
        contentWidth === "wide" ? undefined : reason("style.command.none"),
    },
  },
} as const;
const narrow: NodeDoc = { type: "Faq", props: { id: "to", contentWidth: "narrow" } };

describe("the fields a copied style can set (#1607)", () => {
  it("go by the default a value left unset goes back to, not by what the target had", () => {
    const usable = usableFields(wide, undefined, narrow, { contentWidth: undefined });
    expect(usable("titlePlace")).toBe(true);
    expect(usableFields(wide, undefined, narrow, {})("titlePlace")).toBe(false);
  });
});
