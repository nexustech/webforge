import { t } from "@webforge/i18n/main";
import { DOCUMENT_EXTENSIONS, safeFileName } from "@webforge/model";
import type { BaseWindow, Dialog, OpenDialogOptions, SaveDialogOptions } from "electron";
import type { E2eDialog } from "./e2e-dialogs.js";
import type { ExportDialogs } from "./export/export-ipc.js";
import type { MediaDialogs } from "./media/media-ipc.js";
import type { ProjectDialogs } from "./project-ipc.js";
import type { PublishParts } from "./publish/publish-ipc.js";
import { PROJECT_EXTENSION } from "./site/site-paths.js";

/** What the native dialogs are made with; fakes in tests. */
export type DialogParts = {
  /**
   * Electron's `dialog`. Its methods are looked up at call time: the unpacked E2E tests replace
   * `showSaveDialog` and `showOpenDialog` on it.
   */
  readonly dialog: Pick<Dialog, "showSaveDialog" | "showOpenDialog">;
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
  /** Report a Problem's screenshot (OL-10), saved for the person to attach. */
  readonly report: { chooseScreenshotToSave(): Promise<string | undefined> };
  /** Diagnostics' report (5.41, BD-2): the usage summary and crash reports, to attach. */
  readonly diagnostics: { chooseReportToSave(): Promise<string | undefined> };
  /** A page saved as a picture or a PDF (5.22), named after it. */
  readonly preview: {
    choosePageFileToSave(pageName: string, kind: "png" | "pdf"): Promise<string | undefined>;
  };
};

/** The native file dialogs, each modal to the focused window when there is one. */
export function createNativeDialogs(parts: DialogParts): NativeDialogs {
  const { dialog } = parts;
  const projectFilters = [{ name: t("site.fileType"), extensions: [PROJECT_EXTENSION.slice(1)] }];
  const siteZipFilters = [{ name: t("site.zip.fileType"), extensions: ["zip"] }];

  const save = (options: SaveDialogOptions) => {
    const parent = parts.focusedWindow();
    return parent === null
      ? dialog.showSaveDialog(options)
      : dialog.showSaveDialog(parent, options);
  };
  const open = (options: OpenDialogOptions) => {
    const parent = parts.focusedWindow();
    return parent === null
      ? dialog.showOpenDialog(options)
      : dialog.showOpenDialog(parent, options);
  };

  /**
   * Asks where to save: a test's answer, if it has one, else the system's dialog, which asks before
   * replacing a file of that name. None when cancelled.
   */
  const saveFile = async (options: SaveDialogOptions): Promise<string | undefined> => {
    const answer = await parts.testAnswer("save");
    if (answer !== undefined) return answer.path;
    const result = await save(options);
    return result.canceled || result.filePath === "" ? undefined : result.filePath;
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
          defaultPath: `${safeFileName(siteName, t("site.untitledName"))}${PROJECT_EXTENSION}`,
          filters: projectFilters,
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
          defaultPath: `${safeFileName(siteName, t("site.untitledName"))}.zip`,
          filters: siteZipFilters,
        }),
      chooseKeptCopyToSave: (fileName) =>
        saveFile({
          title: t("site.keptCopy.saveDialogTitle"),
          defaultPath: `${fileName}${PROJECT_EXTENSION}`,
          filters: projectFilters,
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
          defaultPath: `${safeFileName(siteName, t("site.untitledName"))}.zip`,
          filters: [{ name: t("export.zipFileType"), extensions: ["zip"] }],
        }),
    },
    media: {
      // No test answer: the answers file has one "open" answer, which Open Site uses, and a test
      // that opens a site and then adds files would get the site's path. The E2E tests stub this
      // dialog in main instead (`stubFileDialogs`). Import Posts' files and the publish key file
      // are asked for in an open site too, but no E2E test reaches them; one that does takes
      // their test answer out the same way, or stubs the dialog.
      chooseMediaFiles: async ({ files, kind }) => {
        const images = ["jpg", "jpeg", "png"];
        const documents = Object.values(DOCUMENT_EXTENSIONS);
        const filter = {
          image: { name: t("site.media.imageType"), extensions: images },
          file: { name: t("site.media.documentType"), extensions: documents },
          any: { name: t("site.media.fileType"), extensions: [...images, ...documents] },
        }[kind];
        const result = await open({
          title:
            files === "one"
              ? t("site.media.replaceTitle")
              : kind === "image"
                ? t("site.media.chooseImagesTitle")
                : t("site.media.chooseTitle"),
          filters: [filter],
          properties: files === "one" ? ["openFile"] : ["openFile", "multiSelections"],
        });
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
    diagnostics: {
      chooseReportToSave: () =>
        saveFile({
          title: t("diagnostics.save.title"),
          defaultPath: `${safeFileName(t("diagnostics.save.fileName"), "diagnostics")}.json`,
          filters: [{ name: t("diagnostics.save.fileType"), extensions: ["json"] }],
        }),
    },
    preview: {
      choosePageFileToSave: (pageName, kind) =>
        saveFile({
          title: t(kind === "png" ? "preview.save.imageTitle" : "preview.save.pdfTitle"),
          defaultPath: `${safeFileName(pageName, t("preview.save.untitled"))}.${kind}`,
          filters: [
            {
              name: t(kind === "png" ? "preview.save.imageType" : "preview.save.pdfType"),
              extensions: [kind],
            },
          ],
        }),
    },
    report: {
      chooseScreenshotToSave: () =>
        saveFile({
          title: t("help.report.screenshot.saveTitle"),
          defaultPath: `${safeFileName(t("help.report.screenshot.fileName"), "screenshot")}.png`,
          filters: [{ name: t("help.report.screenshot.fileType"), extensions: ["png"] }],
        }),
    },
    publish: {
      // Any file: key files often have no extension (`id_ed25519`).
      chooseKeyFile: () =>
        openFile({ title: t("publish.keyFile.chooseTitle"), properties: ["openFile"] }),
    },
  };
}
