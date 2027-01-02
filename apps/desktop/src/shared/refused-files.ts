import { sitePathSchema } from "@webforge/model";
import { z } from "zod";

// The files of an earlier publish that the web host refused to remove (#3197), on their way from the
// export worker to *Your site is live*. They're the site's own content: shown, never logged.

/** The most pages and documents listed: how many more there are is counted. */
export const MAX_REFUSED_LISTED = 20;

/** How many of each kind there are. */
const counts = {
  pages: z.int().nonnegative(),
  /** Documents the person added, in `files/`. */
  documents: z.int().nonnegative(),
  /** The rest: pictures, styles and such, whose names nobody chose. */
  others: z.int().nonnegative(),
};

/** What a publish job says was refused: the pages' files first, then the documents'. */
export const refusedPathsSchema = z.strictObject({
  ...counts,
  paths: z.array(sitePathSchema).max(MAX_REFUSED_LISTED),
});

/** See {@link refusedPathsSchema}. */
export type RefusedPaths = z.infer<typeof refusedPathsSchema>;

/** The same for the window, each by where visitors may still open it, and a page's title if found. */
export const refusedFilesSchema = z.strictObject({
  ...counts,
  listed: z
    .array(z.strictObject({ address: z.string().min(1), title: z.string().min(1).optional() }))
    .max(MAX_REFUSED_LISTED),
});

/** See {@link refusedFilesSchema}. */
export type RefusedFiles = z.infer<typeof refusedFilesSchema>;
