import type { MediaId } from "@webforge/model";
import { heroPhoto } from "@webforge/test-utils";
import type { SiteFile } from "./test.js";

/**
 * Media with Shop front.jpg in it, its alt text "Our shop front", and a Hero titled "Fresh bread":
 * the photo placed on the Hero with `placed`, and cropped round a focal point with `cropped`, as
 * the Media and Edit panels leave it. `data` is another photo's bytes, saved at the same size.
 */
export const shopFront = ({
  placed,
  cropped = false,
  data = heroPhoto(),
}: {
  placed: boolean;
  cropped?: boolean;
  data?: Uint8Array;
}): Pick<SiteFile, "build"> => ({
  build: (site, store) => {
    site.settings.general.language = "en-GB";
    const { hash } = store.putAsset({
      mediaId: "shop",
      data,
      mime: "image/jpeg",
      width: 1600,
      height: 1000,
      originalName: "Shop front.jpg",
    });
    site.media = {
      ["shop" as MediaId]: {
        id: "shop" as MediaId,
        hash,
        name: "shop-front",
        fileName: "Shop front.jpg",
        kind: "image",
        mimeType: "image/jpeg",
        width: 1600,
        height: 1000,
        alt: "Our shop front",
        ...(cropped
          ? { focal: { x: 0.5, y: 0.4 }, crop: { x: 0.1875, y: 0, width: 0.625, height: 1 } }
          : {}),
      },
    };
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = [
      {
        type: "Hero",
        props: {
          id: "hero",
          title: "Fresh bread",
          ...(placed ? { image: { mediaId: "shop" } } : {}),
        },
      },
    ];
  },
});
