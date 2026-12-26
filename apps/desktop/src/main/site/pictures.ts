import type { ImageConversion } from "@webforge/model";
import type { PictureFailure } from "../../shared/picture-view-protocol.js";

/** What came of making a picture usable: its bytes, why there are none, or it was stopped. */
export type ConvertedPicture =
  | { readonly status: "made"; readonly data: Uint8Array<ArrayBuffer> }
  | { readonly status: "failed"; readonly reason: PictureFailure }
  | { readonly status: "canceled" };

/**
 * What makes an added picture usable, as a site's imports ask it (#2861). `media/` makes it
 * (`pictures.ts`), and `site/` never imports that folder (#2005).
 */
export type Pictures = {
  /** Makes `picture` as `to` says, once those before it are done. Never rejects. */
  convert(
    picture: Uint8Array,
    to: ImageConversion,
    signal?: AbortSignal,
  ): Promise<ConvertedPicture>;
};
