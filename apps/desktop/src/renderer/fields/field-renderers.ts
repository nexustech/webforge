import type { FieldRenderers } from "@webforge/editor-ui";
import type { FontsApi } from "../../shared/ipc/fonts.js";
import { classesField } from "./classes/field.js";
import { codeField } from "./code/field.js";
import { colourField } from "./color/field.js";
import type { FieldRendererContext } from "./field-context.js";
import { fontField } from "./font/field.js";
import { iconField } from "./icon/field.js";
import { imageField } from "./image/field.js";
import { linkField } from "./link/field.js";
import { listField } from "./list/field.js";
import { pagesField } from "./pages/field.js";
import { richTextField } from "./richtext/field.js";
import { themeColorField } from "./theme-color/field.js";
import type { ThemeColorPreview } from "./theme-color/ThemeColorField.js";

/**
 * The Edit panel's renderers the app draws itself (R11, 2.20 B5), one per kind, each from its
 * folder (`fields/<kind>/`): images, links, icons, and colours and lists its way. The
 * Edit panel has its own for the other kinds; `FIELD_KINDS` (field-kinds.ts) says which kind each field is drawn by.
 */
export function fieldRenderers(context: FieldRendererContext): FieldRenderers {
  return {
    image: imageField(context),
    link: linkField(context),
    icon: iconField(),
    color: colourField(context),
    code: codeField({
      ...context.code,
      session: context.session,
      canvas: () => context.api.canvas,
    }),
    classes: classesField(context),
    pages: pagesField(context),
    richtext: richTextField(context),
    list: listField(context),
  };
}

/**
 * The renderers of the Theme tab's own kinds (2.3a): a theme colour, with its contrast warnings,
 * shown while it's dragged through `preview` (5.30), and a font from the font picker, through
 * `fonts` (the preload API's, #668). The Edit panel never draws these kinds.
 */
export function themeFieldRenderers(
  fonts?: () => FontsApi,
  preview?: (name: string) => ThemeColorPreview | undefined,
): FieldRenderers {
  return { themeColor: themeColorField(preview), font: fontField(fonts) };
}
