import { existsSync, readFileSync } from "node:fs";
import { staysPage, type TemplateCategory } from "@webforge/templates";
import { readTemplates, type TemplateFolder } from "@webforge/templates/node";
import type { TemplateSummary } from "../shared/ipc/templates.js";
import { templatesChannels } from "../shared/ipc/templates.js";
import type { AppFeature, CallsFeature } from "./app-feature.js";
import { registerDomain } from "./ipc.js";
import { shippedTemplateReader, type TemplateReader } from "./new-site.js";
import type { BriefTemplate } from "./site/site-brief.js";

/**
 * What New Site shows of a template (2.14a): never its content, which only main reads, but its
 * thumbnail (2.14b) as a data URL, or none if the folder has none.
 */
function templateSummary(
  { template, thumbnail }: TemplateFolder,
  category: TemplateCategory,
): TemplateSummary {
  const { site } = template;
  const pages = site.pageOrder.flatMap((id) => {
    const page = site.pages[id];
    return page?.kind === "page" ? [page] : [];
  });
  return {
    id: template.id,
    category,
    example: template.example,
    pages: pages.length,
    pageList: pages.map((page) => ({
      id: page.id,
      title: page.title,
      home: page.id === site.homePageId,
      staysPage: staysPage(page),
    })),
    theme: template.site.theme.preset,
    thumbnail: existsSync(thumbnail)
      ? `data:image/png;base64,${readFileSync(thumbnail).toString("base64")}`
      : null,
  };
}

/** What the templates' calls work with (#2003). */
export type TemplatesDeps = {
  /** The templates the app ships, read once. */
  readonly templates: () => readonly TemplateFolder[];
};

/**
 * The `templates` calls as a feature (2.14a, #2003): the templates the app ships, as `templates`
 * gives them (read once, from the folder the installer puts beside app.asar). Not Blank (2.15c),
 * which has no business type: New Site offers it on its own and makes it when no template is
 * chosen. Their summaries, thumbnails and all, are made once too, when first listed: they never
 * change while the app runs, and each New Site would otherwise read and encode every thumbnail
 * again on the main thread (#456 review).
 */
export function templatesFeature(deps: TemplatesDeps): CallsFeature {
  return {
    register(ipc, isTrustedSender) {
      const { templates } = deps;
      let summaries: readonly TemplateSummary[] | undefined;
      registerDomain(ipc, isTrustedSender, templatesChannels, {
        list: () => {
          summaries ??= templates().flatMap((folder) =>
            folder.template.category === null
              ? []
              : [templateSummary(folder, folder.template.category)],
          );
          return [...summaries];
        },
      });
    },
  };
}

/**
 * The templates New Site offers (2.14a, A12), in `dir`: the packaged app's resources, or where the
 * build copied them while developing. The list is read once, when first shown; New Site reads only
 * the template it makes (`template`, 2.15c), so a damaged one never stops Blank.
 *
 * This is the templates' feature in the app's list (`APP_FEATURE_ORDER`). It registers the
 * calls-only `templatesFeature` itself, as `siteFontsOf` registers the fonts', so nothing lists
 * both (#2003).
 */
export function createTemplatesFeature(dir: string): AppFeature & {
  readonly template: TemplateReader;
  /** The templates as an AI app's brief chooses from them (4.12a): Blank's left out. */
  readonly briefTemplates: () => readonly BriefTemplate[];
} {
  let shipped: readonly TemplateFolder[] | undefined;
  return {
    briefTemplates: () => {
      shipped ??= readTemplates(dir);
      return shipped.flatMap(({ template }) => {
        if (template.category === null) return [];
        const { site } = template;
        return [
          {
            id: template.id,
            category: template.category,
            theme: site.theme.preset,
            pages: site.pageOrder.flatMap((id) => {
              const page = site.pages[id];
              return page?.kind === "page"
                ? [{ id: page.id, title: page.title, home: page.id === site.homePageId }]
                : [];
            }),
          },
        ];
      });
    },
    register: (ipc, isTrustedSender) => {
      templatesFeature({
        templates: () => {
          shipped ??= readTemplates(dir);
          return shipped;
        },
      }).register(ipc, isTrustedSender);
    },
    template: shippedTemplateReader(dir),
  };
}
