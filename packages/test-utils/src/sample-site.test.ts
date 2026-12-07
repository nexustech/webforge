import { siteSnapshotSchema } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { heroPhoto, sampleSite, withEntrancesOnly } from "./sample-site.js";

describe("sampleSite", () => {
  it("is a valid site snapshot with a home page, an about page and a thank-you page", () => {
    const site = siteSnapshotSchema.parse(sampleSite());

    expect(site.pages.map((page) => page.path)).toEqual(["index", "about", "thanks"]);
  });

  it("includes the hero photo as a JPEG", () => {
    const photo = heroPhoto();

    // JPEG files start with the SOI marker FF D8.
    expect([photo[0], photo[1]]).toEqual([0xff, 0xd8]);
    expect(sampleSite().media[0]?.data).toEqual(photo);
  });
});

describe("withEntrancesOnly", () => {
  it("drops every element's own entrance, gives the one named by id one, and keeps a file's bytes", () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const content = [
      {
        type: "Hero",
        props: { id: "h", entrance: "fade", entranceDelay: "long", title: undefined },
      },
      {
        type: "Faq",
        props: { id: "f", items: [{ type: "FaqItem", props: { id: "q", entrance: "zoom" } }] },
      },
    ];

    expect(withEntrancesOnly({ content, bytes }, { f: "none" })).toEqual({
      content: [
        { type: "Hero", props: { id: "h", title: undefined } },
        {
          type: "Faq",
          props: { id: "f", items: [{ type: "FaqItem", props: { id: "q" } }], entrance: "none" },
        },
      ],
      bytes,
    });
    expect(withEntrancesOnly({ bytes }).bytes).toBe(bytes);
    expect(JSON.stringify(withEntrancesOnly(sampleSite()))).not.toContain('"entrance"');
  });
});
