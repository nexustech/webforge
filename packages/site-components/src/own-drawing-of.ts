/**
 * Why an element of one of the site's own components has nothing to show: its code isn't
 * confirmed on this computer, it can't be drawn with the values it has now, its code is at fault,
 * or it was written for a newer Webforge.
 */
export type OwnDrawingProblem = "untrusted" | "values" | "code" | "newer";

/**
 * What came of drawing one element of a site's own components (C4, ADR 0028): its HTML as its code
 * wrote it, not cleaned yet, or why there's none. One object for each answer: what it's cleaned to
 * is kept by it.
 */
export type OwnDrawing = { readonly html: string } | { readonly problem: OwnDrawingProblem };
