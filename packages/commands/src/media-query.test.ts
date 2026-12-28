import { settingsWithPictures, testFile, testImage } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { createCommandApi } from "./api.js";
import { setup } from "./api.test-helper.js";

const photo = testImage("media-photo", {
  name: "workshop",
  fileName: "workshop.jpg",
  width: 1600,
  height: 900,
  alt: "The workshop",
  focal: { x: 0.5, y: 0.5 },
});

const prices = testFile("media-prices", 52_000, { name: "prices", fileName: "prices.pdf" });

describe("the media query (4.12b, AIB-7)", () => {
  it("lists each picture and file by id, with what an app needs to place it", () => {
    const { host } = setup(true, (doc) => {
      doc.media[photo.id] = photo;
      doc.media[prices.id] = prices;
    });

    expect(createCommandApi(host).query("media", {})).toEqual({
      status: "done",
      data: [
        {
          id: "media-photo",
          fileName: "workshop.jpg",
          kind: "image",
          mimeType: "image/jpeg",
          width: 1600,
          height: 900,
          alt: "The workshop",
        },
        {
          id: "media-prices",
          fileName: "prices.pdf",
          kind: "file",
          mimeType: "application/pdf",
          size: 52_000,
        },
      ],
    });
  });

  it("says which picture is a logo or the icon, which the settings query gives too (#1373)", () => {
    const { host } = setup(true, (doc) => {
      doc.media[photo.id] = photo;
      doc.settings.general.logo = photo.id;
      doc.settings.general.logoOnDark = photo.id;
      doc.settings.general.icon = photo.id;
    });
    const api = createCommandApi(host);

    const media = api.query("media", {});
    expect(media).toMatchObject({
      status: "done",
      // And the logo for dark backgrounds (HH-2).
      data: [{ id: photo.id, usedAs: ["logo", "logoOnDark", "icon"] }],
    });
    const settings = api.query("settings", {});
    expect(settings).toMatchObject({
      status: "done",
      data: { general: { logo: photo.id, icon: photo.id } },
    });
  });

  it("says so of every picture Site Settings can hold, the share image too (#2948)", () => {
    let paths: readonly string[] = [];
    const { host } = setup(true, (doc) => {
      const { settings, pictures } = settingsWithPictures(doc.settings);
      doc.settings = settings;
      for (const id of Object.values(pictures)) doc.media[id] = testImage(id);
      paths = Object.keys(pictures);
    });

    // Each by its field's name in Site Settings: "general.logo" as "logo".
    expect(createCommandApi(host).query("media", {})).toMatchObject({
      status: "done",
      data: paths.map((path) => ({ usedAs: [path.split(".").at(-1)] })),
    });
    expect(paths).toContain("social.shareImage");
  });

  it("answers an empty list for a site with no Media, and takes nothing", () => {
    const api = createCommandApi(setup().host);
    expect(api.query("media", {})).toEqual({ status: "done", data: [] });
    expect(api.query("media", { path: "C:/photos" }).status).toBe("invalid");
  });
});
