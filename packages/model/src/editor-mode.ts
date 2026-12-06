import { z } from "zod";

/**
 * The editor's mode for a site (M3, 1.10): Design changes the layout, Content edits text and
 * images only. Per-site UI state that the site's file keeps (its `editor_mode`, and a site ZIP's
 * `site.json`), so the site opens in the mode it was left in. Never versioned, undone or published:
 * it isn't part of the site. Here in model because storage, the IPC, the engine and commands all
 * read it, and model is the one package all of them can import (#1974).
 */
export const editorModeSchema = z.enum(["design", "content"]);

/** See {@link editorModeSchema}. */
export type EditorMode = z.infer<typeof editorModeSchema>;
