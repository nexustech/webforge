import { basename } from "node:path";
import { t } from "@webforge/i18n/main";
import { safeFileName } from "@webforge/model";
import type { BaseWindow, Dialog, OpenDialogOptions } from "electron";
import type { E2eDialog } from "./e2e-dialogs.js";
import type { ExportDialogs } from "./export/export-ipc.js";
import type { MediaDialogs } from "./media/media-ipc.js";
import { messageBox } from "./message-box.js";
import type { ProjectDialogs } from "./project-ipc.js";
import type { PublishParts } from "./publish/publish-ipc.js";
import { nothingAt } from "./site/made-file.js";
import { PROJECT_EXTENSION, withExtension } from "./site/site-paths.js";

/** What the native dialogs are made with; fakes in tests. */
export type DialogParts = {
  /**
   * Electron's `dialog`. Its methods are looked up at call time: the unpacked E2E tests replace
   * `showSaveDialog`, `showOpenDialog` and `showMessageBox` on it.
   */
  readonly dialog: Pick<Dialog, "showSaveDialog" | "showOpenDialog" | "showMessageBox">;
  /** The window a dialog is modal to: the focused one, if any. */
  focusedWindow(): BaseWindow | null;
  /**
   * A test's answer for a file dialog, in `--mode e2e` builds only (e2e-dialogs.ts): the packaged
   * E2E tests can't replace `dialog`. `undefined` everywhere else, and the dialog opens.
   */
  testAnswer(kind: E2eDialog): Promise<{ path: string | undefined } | undefined>;
};

/** The native file dialogs of sites, the export, Media and publishing. */
export type NativeDialogs = {
  readonly project: ProjectDialogs;
  readonly export: ExportDialogs;
  readonly media: MediaDialogs;
  readonly publish: Pick<PublishParts, "chooseKeyFile">;
  /** *Import Posts…*'s files (6.10b): Markdown or CSV, several at once. */
  readonly posts: { choosePostFiles(): Promise<readonly string[] | undefined> };
  /** *Add from a File…*'s file (C7, #2165): a component's code. */
  readonly components: { chooseComponentFile(): Promise<string | undefined> };
  /** Report a Problem's screenshot (OL-10), saved for the person to attach. */
  readonly report: { chooseScreenshotToSave(): Promise<string | undefined> };
  /** Diagnostics' report (5.41, BD-2): the usage summary and crash reports, to attach. */
  readonly diagnostics: { chooseReportToSave(): Promise<string | undefined> };
  /** A page saved as a picture or a PDF (5.22), named after it. */
  readonly preview: {
    choosePageFileToSave(pageName: string, kind: "png" | "pdf"): Promise<string | undefined>;
  };
};

/** What a file is saved as: what the save dialog says and offers. */
type FileToSave = {
  readonly title: string;
  /** The name offered, without its ending. */
  readonly name: string;
  /** The ending the file must have, as ".zip". */
  readonly extension: string;
  /** What files with that ending are called, in the dialog's list of kinds. */
  readonly fileType: string;
};

/** The native file dialogs, each modal to the focused window when there is one. */
export function createNativeDialogs(parts: DialogParts): NativeDialogs {
  const { dialog } = parts;
  const projectFilters = [{ name: t("site.fileType"), extensions: [PROJECT_EXTENSION.slice(1)] }];
  const siteZipFilters = [{ name: t("site.zip.fileType"), extensions: ["zip"] }];

  const open = (options: OpenDialogOptions) => {
    const parent = parts.focusedWindow();
    return parent === null
      ? dialog.showOpenDialog(options)
      : dialog.showOpenDialog(parent, options);
  };

  /**
   * Whether to replace the file at `path`, whose ending the person didn't type, so the system didn't
   * ask about it. Esc and the box's X keep it.
   */
  const agreesToReplace = async (
    parent: BaseWindow | undefined,
    path: string,
    extension: string,
  ): Promise<boolean> => {
    const response = await messageBox(dialog, parent, {
      type: "warning",
      message: t("site.replaceFile.question", { file: basename(path) }),
      detail: t("site.replaceFile.detail", { ending: extension }),
      buttons: [t("site.replaceFile.another"), t("site.replaceFile.replace")],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    return response === 1;
  };

  /**
   * Asks where to save: a test's answer, if it has one, else the system's dialog. The path has the
   * file's ending, and on Windows and macOS any file there is one the person agreed to replace. None
   * when cancelled.
   *
   * Windows and macOS ask before replacing a file of the name they give back; Linux, which isn't
   * supported yet, may not. That name may have no ending: Windows adds none to "bakery.com", nor to
   * a name in quotation marks (macOS adds it itself, and asks about the whole name). So it's added
   * here, and the file it then names is asked about here too, or it would be lost without a word
   * (#3208). Choose Another Name… shows the dialog again with the whole name in it, which the
   * system asks about.
   */
  const saveFile = async (file: FileToSave): Promise<string | undefined> => {
    const { title, name, extension, fileType } = file;
    const answer = await parts.testAnswer("save");
    if (answer !== undefined) {
      return answer.path === undefined ? undefined : withExtension(answer.path, extension);
    }
    // Once, for all of it: no window may have the focus just after one of the system's closes.
    const parent = parts.focusedWindow() ?? undefined;
    let defaultPath = `${name}${extension}`;
    for (;;) {
      const options = {
        title,
        defaultPath,
        filters: [{ name: fileType, extensions: [extension.slice(1)] }],
      };
      const { canceled, filePath } = await (parent === undefined
        ? dialog.showSaveDialog(options)
        : dialog.showSaveDialog(parent, options));
      if (canceled || filePath === "") return undefined;
      const path = withExtension(filePath, extension);
      if (path === filePath || nothingAt(path)) return path;
      if (await agreesToReplace(parent, path, extension)) return path;
      defaultPath = path;
    }
  };
  /** Asks for one file, or a folder: a test's answer, if it has one, else the system's dialog. */
  const openFile = async (
    options: OpenDialogOptions,
    kind: "open" | "folder" = "open",
  ): Promise<string | undefined> => {
    const answer = await parts.testAnswer(kind);
    if (answer !== undefined) return answer.path;
    const result = await open(options);
    return result.canceled ? undefined : result.filePaths[0];
  };
  /** Asks for files: a test's answer, as one file, if it has one, else the system's dialog. */
  const openFiles = async (options: OpenDialogOptions): Promise<string[] | undefined> => {
    const answer = await parts.testAnswer("open");
    if (answer !== undefined) return answer.path === undefined ? undefined : [answer.path];
    const result = await open(options);
    return result.canceled ? undefined : result.filePaths;
  };

  return {
    project: {
      chooseNewProjectPath: (siteName) =>
        saveFile({
          title: t("site.newDialogTitle"),
          name: safeFileName(siteName, t("site.untitledName")),
          extension: PROJECT_EXTENSION,
          fileType: t("site.fileType"),
        }),
      chooseProjectToOpen: () =>
        openFile({
          title: t("site.openDialogTitle"),
          filters: projectFilters,
          properties: ["openFile"],
        }),
      chooseSiteZipToSave: (siteName) =>
        saveFile({
          title: t("site.zip.saveDialogTitle"),
          name: safeFileName(siteName, t("site.untitledName")),
          extension: ".zip",
          fileType: t("site.zip.fileType"),
        }),
      chooseKeptCopyToSave: (fileName) =>
        saveFile({
          title: t("site.keptCopy.saveDialogTitle"),
          name: fileName,
          extension: PROJECT_EXTENSION,
          fileType: t("site.fileType"),
        }),
      chooseSiteZipToOpen: () =>
        openFile({
          title: t("site.zip.openDialogTitle"),
          filters: siteZipFilters,
          properties: ["openFile"],
        }),
    },
    export: {
      chooseExportFolder: () =>
        openFile(
          {
            title: t("export.dialogTitle"),
            properties: ["openDirectory", "createDirectory", "promptToCreate"],
          },
          "folder",
        ),
      chooseExportZip: (siteName) =>
        saveFile({
          title: t("export.zipDialogTitle"),
          name: safeFileName(siteName, t("site.untitledName")),
          extension: ".zip",
          fileType: t("export.zipFileType"),
        }),
    },
    media: {
      // No test answer: the answers file has one "open" answer, which Open Site uses, and a test
      // that opens a site and then adds files would get the site's path. The E2E tests stub this
      // dialog in main instead (`stubFileDialogs`). Import Posts' files and the publish key file
      // are asked for in an open site too, but no E2E test reaches them; one that does takes
      // their test answer out the same way, or stubs the dialog.
      chooseMediaFiles: async (wanted) => {
        const { mediaDialogOptions } = await import("./media/media-dialog.js");
        const result = await open(mediaDialogOptions(wanted));
        return result.canceled ? undefined : result.filePaths;
      },
    },
    posts: {
      choosePostFiles: () =>
        openFiles({
          title: t("blog.import.chooseTitle"),
          filters: [
            { name: t("blog.import.fileType"), extensions: ["md", "markdown", "txt", "csv"] },
          ],
          properties: ["openFile", "multiSelections"],
        }),
    },
    components: {
      // No test answer, as Media's: it's asked for in an open site.
      chooseComponentFile: async () => {
        const { componentFileDialogOptions } = await import("./component-view/component-file.js");
        const result = await open(componentFileDialogOptions());
        return result.canceled ? undefined : result.filePaths[0];
      },
    },
    diagnostics: {
      chooseReportToSave: () =>
        saveFile({
          title: t("diagnostics.save.title"),
          name: safeFileName(t("diagnostics.save.fileName"), "diagnostics"),
          extension: ".json",
          fileType: t("diagnostics.save.fileType"),
        }),
    },
    preview: {
      choosePageFileToSave: (pageName, kind) =>
        saveFile({
          title: t(kind === "png" ? "preview.save.imageTitle" : "preview.save.pdfTitle"),
          name: safeFileName(pageName, t("preview.save.untitled")),
          extension: `.${kind}`,
          fileType: t(kind === "png" ? "preview.save.imageType" : "preview.save.pdfType"),
        }),
    },
    report: {
      chooseScreenshotToSave: () =>
        saveFile({
          title: t("help.report.screenshot.saveTitle"),
          name: safeFileName(t("help.report.screenshot.fileName"), "screenshot"),
          extension: ".png",
          fileType: t("help.report.screenshot.fileType"),
        }),
    },
    publish: {
      // Any file: key files often have no extension (`id_ed25519`).
      chooseKeyFile: () =>
        openFile({ title: t("publish.keyFile.chooseTitle"), properties: ["openFile"] }),
    },
  };
}
