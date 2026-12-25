import { readFile } from "node:fs/promises";
import { PICTURE_VIEW_SCHEME } from "../../shared/picture-view-protocol.js";
import type { AppFeature } from "../app-feature.js";
import type { AppElectron } from "../app-parts.js";
import { logFailure } from "../log.js";
import type { PictureConverter } from "./picture-converter.js";

/** What makes added pictures usable, as a site's imports ask it (#2861). */
export type Pictures = Pick<PictureConverter, "convert">;

/** What {@link createPictures} works with. */
export type PicturesDeps = {
  readonly electron: Pick<AppElectron, "BrowserWindow" | "session">;
  /** The built script of the window's page. */
  readonly pageScript: string;
  readonly mayStart: () => boolean;
  /** The window's process crashed before it had a picture. */
  readonly reportCrash: (exitCode: number) => void;
};

/**
 * What makes added pictures usable (#2861), loaded as the first picture needs it, so nothing at
 * start-up waits for it (#892); and it as a feature: its window goes with the site and with the
 * editor's window, so it never keeps Webforge open.
 */
export function createPictures(deps: PicturesDeps): Pictures & { readonly feature: AppFeature } {
  let converter: Promise<PictureConverter> | undefined;
  const make = async () => {
    const [{ createPictureConverter }, { sealedWindows }] = await Promise.all([
      import("./picture-converter.js"),
      import("../sealed-windows.js"),
    ]);
    return createPictureConverter({
      open: sealedWindows(
        deps.electron,
        { scheme: PICTURE_VIEW_SCHEME, partitions: ["webforge-picture"] },
        (error) => logFailure("Webforge could not load the window that converts pictures", error),
      ),
      script: () => readFile(deps.pageScript, "utf8"),
      mayStart: deps.mayStart,
      onStartCrash: deps.reportCrash,
    });
  };
  const close = () => void converter?.then((made) => made.close());
  return {
    async convert(picture, to, signal) {
      converter ??= make();
      return (await converter).convert(picture, to, signal);
    },
    feature: { site: { closed: close }, page: { gone: close } },
  };
}
