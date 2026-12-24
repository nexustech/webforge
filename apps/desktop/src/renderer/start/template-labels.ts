import { t } from "@webforge/i18n";
import type { TemplateId } from "@webforge/templates";

// What New Site and the quick start show of templates (2.14a, 4.8b).

/** A template's name, from its id. */
export const templateName = (id: TemplateId): string => t(`template.${id}.name`);

/** The grid New Site and the quick start lay their starting points out in. */
export const TEMPLATE_GRID = "grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3";
