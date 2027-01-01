import { z } from "zod";

/**
 * What a phone downloads for each page of a built site (SEO-13, #2286): what the export worker works
 * out from a build's files, and Site Check's page-size rules and the export's report read. Sizes,
 * page paths, font names and Media ids only, but still the person's: never logged, and never saved
 * with the site.
 */

/** What a part of a page's weight is. `other` is a file kept with the site that Custom Code loads. */
const PAGE_PART_KINDS = ["html", "styles", "scripts", "fonts", "picture", "other"] as const;

/** A number of bytes. */
const bytesSchema = z.int().nonnegative();

const pagePartSchema = z.strictObject({
  kind: z.enum(PAGE_PART_KINDS),
  bytes: bytesSchema,
  /** For a picture from Media: which. */
  mediaId: z.string().min(1).max(64).optional(),
});

/** A part of a page's weight: its code of one kind, its fonts, or one picture. */
export type PagePart = z.infer<typeof pagePartSchema>;

const fontWeightSchema = z.strictObject({
  family: z.string().max(200),
  bytes: bytesSchema,
});

const pageWeightSchema = z.strictObject({
  /** The page's path in the site, as its snapshot has it: `index`, `blog/first-post`. */
  path: z.string().min(1).max(1024),
  /** Its title, one the build makes itself included: a Blog's lists, the thank-you page. */
  title: z.string().max(1024),
  /** Everything the page loads by its end, pictures further down included. */
  total: bytesSchema,
  /** How much of `total` loads only as a visitor scrolls to it. */
  later: bytesSchema,
  /** `total`'s heaviest part. */
  largest: pagePartSchema,
  /** What the page loads before its first view is drawn, and the heaviest part of that. */
  firstView: z.strictObject({ bytes: bytesSchema, largest: pagePartSchema }),
  /** Its fonts, heaviest first. */
  fonts: z.array(fontWeightSchema).max(64),
});

/** What a phone downloads for one page. */
export type PageWeight = z.infer<typeof pageWeightSchema>;

/** What a phone downloads for each page of a site, as one build of it measured. */
export const siteWeightsSchema = z.strictObject({
  pages: z.array(pageWeightSchema).max(10_000),
  /** Whether the build left items out, so nothing of them was measured. */
  leftOut: z.strictObject({
    /** Some of the site's own, whose code its owner hasn't chosen to keep. */
    untrusted: z.boolean(),
    /** Some for any other reason: the website doesn't have them. */
    other: z.boolean(),
  }),
});

/** What a phone downloads for each page of a site. */
export type SiteWeights = z.infer<typeof siteWeightsSchema>;
