import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sameJson } from "@webforge/model";
import {
  imageManifestSchema,
  TEMPLATE_IDS,
  type Template,
  type TemplateImage,
  templateSchema,
} from "./template.js";

/** A template as its folder holds it: the template, its images, and where their files are. */
export type TemplateFolder = {
  readonly template: Template;
  readonly images: readonly TemplateImage[];
  /** The `images/` folder the manifest's files are in. */
  readonly imagesDir: string;
  /**
   * The template's home page as a 1280×800 PNG (2.14b), which `pnpm template-thumbnails` writes
   * and CI checks is current.
   */
  readonly thumbnail: string;
};

/** This package's templates, in its `templates/` folder in the repository. */
export const TEMPLATES_DIR = join(import.meta.dirname, "..", "templates");

/**
 * Reads and checks the template `id` from `dir` (the package's `templates/`, or the copy the
 * installer ships beside app.asar): its `template.json` and `images.json`. Throws for a template
 * that is missing or doesn't pass its schemas: templates are part of the app, never a user's.
 */
export function readTemplate(id: string, dir: string = TEMPLATES_DIR): TemplateFolder {
  const folder = join(dir, id);
  const read = (file: string): unknown => JSON.parse(readFileSync(join(folder, file), "utf8"));
  const template = templateSchema.parse(read("template.json"));
  if (template.id !== id) {
    throw new Error(`The template in ${folder} says it is ${template.id}`);
  }
  return {
    template,
    images: imageManifestSchema.parse(read("images.json")),
    imagesDir: join(folder, "images"),
    thumbnail: join(folder, "thumbnail.png"),
  };
}

/** Every template the app ships ({@link TEMPLATE_IDS}), from `dir`. */
export function readTemplates(dir: string = TEMPLATES_DIR): TemplateFolder[] {
  return TEMPLATE_IDS.map((id) => readTemplate(id, dir));
}

/**
 * A template's `template.json` as the app reads it (#1998): its site migrated to the current site
 * format and validated by {@link templateSchema}, as JSON. A template stored like this is read
 * without a migration, and shows the shape its components' props have today.
 */
export function currentTemplateJson(raw: unknown): unknown {
  return JSON.parse(JSON.stringify(templateSchema.parse(raw)));
}

/**
 * Rewrites each template's `template.json` in `dir` at the current site format (#1998), as
 * `pnpm templates-upgrade` does after the format moves on: {@link currentTemplateJson}, written
 * only where it differs. Every template is read and checked before any is written, so one that
 * can't be read leaves them all as they were. Returns the ids it changed, so a second run changes
 * none.
 */
export function upgradeTemplates(dir: string = TEMPLATES_DIR): string[] {
  const changed = TEMPLATE_IDS.flatMap((id) => {
    const file = join(dir, id, "template.json");
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    const current = currentTemplateJson(raw);
    return sameJson(raw, current) ? [] : [{ id, file, current }];
  });
  for (const { file, current } of changed) {
    writeFileSync(file, `${JSON.stringify(current, null, 2)}\n`);
  }
  return changed.map(({ id }) => id);
}
