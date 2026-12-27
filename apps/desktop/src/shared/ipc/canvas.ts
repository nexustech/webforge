import { themeSchema } from "@webforge/model";
import { z } from "zod";
import {
  classNameSchema,
  cssVariableNamesSchema,
  itemHtmlRequestSchema,
  MAX_CLASS_CSS,
} from "../export-worker-protocol.js";
import type { ApiOf } from "../ipc-api.js";

/** The longest class name a compile of the canvas styles takes: it refuses every one with a longer. */
export const CANDIDATE_LENGTH_MAX = 200;

/** The classes the site uses and its theme: what the canvas styles are compiled from. */
const canvasCssRequestSchema = z.strictObject({
  theme: themeSchema,
  /** Class names found in the site's rendered pages, Header and Footer. */
  candidates: z.array(z.string().min(1).max(CANDIDATE_LENGTH_MAX)).max(20_000),
  /** Those in what the site's own components drew, each checked before it's compiled (#2163). */
  ownCandidates: z.array(z.string().min(1).max(CANDIDATE_LENGTH_MAX)).max(20_000).optional(),
  /** The custom properties the site's own custom.css reads, which the build keeps (6.8). */
  variables: cssVariableNamesSchema.optional(),
});

/** What the canvas styles are compiled from. */
export type CanvasCssRequest = z.infer<typeof canvasCssRequestSchema>;

/** The compiled site CSS for the canvas, or a failure (the canvas then keeps its last styles). */
const canvasCssResultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("compiled"),
    /** Fonts are referenced as `url("webforge-font://fonts/<file>")`; see {@link CANVAS_FONT_URL}. */
    css: z.string(),
    /** Classes the exported pages put on `<body>`, for the canvas document's body. */
    bodyClass: z.string(),
  }),
  z.strictObject({
    status: z.literal("failed"),
    /**
     * Whether the same request may pass if sent again (#2595): the worker exited, couldn't start,
     * ran out of time or sent a wrong message, and the next job starts a new one. Not when the
     * compile itself failed, the job was invalid or main's handler threw, which fail the same way
     * each time.
     */
    retry: z.boolean(),
  }),
]);

/** The compiled site CSS for the canvas. */
export type CanvasCssResult = z.infer<typeof canvasCssResultSchema>;

/**
 * Every class the site's styles support (#276): Tailwind's and daisyUI's, with the theme's colours,
 * and the variants that go before them (`md`, `hover`). A failure leaves the field without
 * suggestions; anything can still be typed.
 */
const classCatalogueResultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("loaded"),
    classes: z.array(classNameSchema).max(100_000),
    variants: z.array(classNameSchema).max(1_000),
    /** Tailwind's theme variables (`--text-xl`), for the stylesheet's lint (6.8). */
    variables: cssVariableNamesSchema.max(10_000),
  }),
  z.strictObject({ status: z.literal("failed") }),
]);

/** Every class the site's styles support. */
export type ClassCatalogueResult = z.infer<typeof classCatalogueResultSchema>;

/** The CSS each class produces, in the order asked; `null` for a class that produces none. */
const classCssResultSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("css"),
    css: z.array(z.string().max(100_000).nullable()).max(MAX_CLASS_CSS),
  }),
  z.strictObject({ status: z.literal("failed") }),
]);

/** The CSS each class produces. */
export type ClassCssResult = z.infer<typeof classCssResultSchema>;

/**
 * An item's HTML as the export writes it (3.14): `""` for a hidden item, `null` when the page or the
 * item isn't there; or a failure.
 */
const itemHtmlResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("html"), html: z.string().max(1_000_000).nullable() }),
  z.strictObject({ status: z.literal("failed") }),
]);

/** An item's HTML as the export writes it. */
export type ItemHtmlResult = z.infer<typeof itemHtmlResultSchema>;

/**
 * Where compiled canvas CSS points for its fonts (2.2): the main process serves the installer's
 * font files through this scheme, as it serves Media images through `webforge-media:`.
 */
export const CANVAS_FONT_URL = "webforge-font://fonts/";

/** IPC channels of the `canvas` domain (`canvas:*`). */
export const canvasChannels = {
  /** Compiles the site's Tailwind and daisyUI CSS for the canvas, in a utility process (1.12). */
  compileCss: {
    channel: "canvas:compile-css",
    request: z.tuple([canvasCssRequestSchema]),
    response: canvasCssResultSchema,
  },
  /** Lists every class the site's styles support, for the CSS classes field (#276). */
  classCatalogue: {
    channel: "canvas:class-catalogue",
    request: z.tuple([themeSchema]),
    response: classCatalogueResultSchema,
  },
  /**
   * The CSS some classes produce, at most {@link MAX_CLASS_CSS} at once: previews in the class
   * browser, and unknown-class warnings.
   */
  classCss: {
    channel: "canvas:class-css",
    request: z.tuple([themeSchema, z.array(classNameSchema).max(MAX_CLASS_CSS)]),
    response: classCssResultSchema,
  },
  /** An item of a page as the export writes it, for Advanced mode's CSS tab (3.14). */
  itemHtml: {
    channel: "canvas:item-html",
    request: z.tuple([itemHtmlRequestSchema]),
    response: itemHtmlResultSchema,
  },
} as const;

/** `window.webforge.canvas`. One method for each of its calls (#1987). */
export type CanvasApi = ApiOf<typeof canvasChannels>;
