import { t } from "@webforge/i18n/main";
import { DOCUMENT_EXTENSIONS } from "@webforge/model";
import type { OpenDialogOptions } from "electron";
import type { MediaWanted } from "../../shared/ipc/media.js";

/** HEIC is listed so it can be chosen, and Media says how to save it as a JPEG (#2964). */
const IMAGES = ["jpg", "jpeg", "png", "webp", "heic", "heif", "hif"];
const DOCUMENTS = Object.values(DOCUMENT_EXTENSIONS);

/**
 * How the system's file dialog is opened for the files `wanted` (#2752): its title, the kinds it
 * lists, and whether several can be chosen. Loaded as the dialog is first opened.
 */
export function mediaDialogOptions({ files, kind }: MediaWanted): OpenDialogOptions {
  const filter = {
    image: { name: t("site.media.imageType"), extensions: IMAGES },
    file: { name: t("site.media.documentType"), extensions: DOCUMENTS },
    any: { name: t("site.media.fileType"), extensions: [...IMAGES, ...DOCUMENTS] },
  }[kind];
  if (files === "one") {
    return { title: t("site.media.replaceTitle"), filters: [filter], properties: ["openFile"] };
  }
  return {
    title: kind === "image" ? t("site.media.chooseImagesTitle") : t("site.media.chooseTitle"),
    filters: [filter],
    properties: ["openFile", "multiSelections"],
  };
}
