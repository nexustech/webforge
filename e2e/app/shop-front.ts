import type { MediaId, SiteDoc } from "@webforge/model";
import type { ProjectStore } from "@webforge/storage";
import { heroPhoto } from "@webforge/test-utils";
import type { SiteFile } from "./test.js";

/** The shop's picture, in Media with {@link addShopPicture}. */
export const SHOP = "shop" as MediaId;

/** Puts Shop front.jpg in the site's Media, and nothing else: `data`, saved as 1600 × 1000. */
export function addShopPicture(site: SiteDoc, store: ProjectStore, data = heroPhoto()): void {
  const { hash } = store.putAsset({
    mediaId: SHOP,
    data,
    mime: "image/jpeg",
    width: 1600,
    height: 1000,
    originalName: "Shop front.jpg",
  });
  site.media = {
    [SHOP]: {
      id: SHOP,
      hash,
      name: "shop-front",
      fileName: "Shop front.jpg",
      kind: "image",
      mimeType: "image/jpeg",
      width: 1600,
      height: 1000,
      alt: "Our shop front",
    },
  };
}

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
    addShopPicture(site, store, data);
    const photo = site.media[SHOP];
    if (cropped && photo?.kind === "image") {
      site.media[SHOP] = {
        ...photo,
        focal: { x: 0.5, y: 0.4 },
        crop: { x: 0.1875, y: 0, width: 0.625, height: 1 },
      };
    }
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = [
      {
        type: "Hero",
        props: {
          id: "hero",
          title: "Fresh bread",
          ...(placed ? { image: { mediaId: SHOP } } : {}),
        },
      },
    ];
  },
});
