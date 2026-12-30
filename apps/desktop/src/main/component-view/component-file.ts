import { open, stat } from "node:fs/promises";
import { basename, extname } from "node:path";
import { t } from "@webforge/i18n/main";
import { COMPONENT_SOURCE_MAX } from "@webforge/model";
import type { OpenDialogOptions } from "electron";
import {
  type ChosenComponentFile,
  COMPONENT_FILE_EXTENSIONS,
  COMPONENT_FILE_NAME_MAX,
} from "../../shared/ipc/components.js";

/** How the system's file dialog is opened for a component's file. Loaded as it's first opened. */
export const componentFileDialogOptions = (): OpenDialogOptions => ({
  title: t("componentImport.chooseTitle"),
  filters: [{ name: t("componentImport.fileType"), extensions: [...COMPONENT_FILE_EXTENSIONS] }],
  properties: ["openFile"],
});

/** The most bytes `COMPONENT_SOURCE_MAX` characters take as UTF-8, with a byte-order mark. */
const BYTES_MAX = 3 * COMPONENT_SOURCE_MAX + 3;

/** The first bytes of the file at `path`, one more than there may be at most. */
async function firstBytes(path: string): Promise<Buffer> {
  const file = await open(path, "r");
  try {
    const bytes = Buffer.alloc(BYTES_MAX + 1);
    let read = 0;
    while (read < bytes.length) {
      const { bytesRead } = await file.read(bytes, read, bytes.length - read, read);
      if (bytesRead === 0) break;
      read += bytesRead;
    }
    return bytes.subarray(0, read);
  } finally {
    await file.close();
  }
}

/**
 * The file at `path`, which the person has just chosen, as the text of a component to check (C7,
 * #2165), or why it can't be one. Only read: nothing of it is compiled or run here, and no more of
 * it is read than a component may have, however long the file is by then.
 */
export async function readComponentFile(path: string): Promise<ChosenComponentFile> {
  const name = basename(path).slice(0, COMPONENT_FILE_NAME_MAX);
  const refused = (reason: Extract<ChosenComponentFile, { status: "refused" }>["reason"]) =>
    ({ status: "refused", reason, name }) as const;
  const extension = extname(path).slice(1).toLowerCase();
  if (!COMPONENT_FILE_EXTENSIONS.some((each) => each === extension)) return refused("kind");
  try {
    // A folder, a pipe or a device: opening one could wait for ever.
    const found = await stat(path);
    if (!found.isFile()) return refused("kind");
    if (found.size > BYTES_MAX) return refused("too-large");
    const bytes = await firstBytes(path);
    if (bytes.length > BYTES_MAX) return refused("too-large");
    let text: string;
    try {
      // It takes a byte-order mark off, which is no part of the text.
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return refused("not-text");
    }
    if (text.includes("\0")) return refused("not-text");
    if (text.length > COMPONENT_SOURCE_MAX) return refused("too-large");
    if (text.trim() === "") return refused("empty");
    return { status: "chosen", name, source: text };
  } catch {
    // Gone, or not this person's to read. Its error names the path, so it isn't logged.
    return refused("unreadable");
  }
}
