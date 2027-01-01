import { t } from "@webforge/i18n";
import { DEFAULT_THEME, themeIdSchema } from "@webforge/model";
import type { OwnTheme } from "../../../shared/ipc/themes.js";
import { themePanelArea } from "../../theme/area.js";
import { sessionWith } from "../fixtures.js";
import { fakePreloadApi } from "../preload.js";
import { drawArea } from "./area.test-helper.js";
import { button, type CallEntry, click, settle, type } from "./call-judge.test-helper.js";

// My themes' calls (#3162): the person's own themes on this computer, from Theme Studio.

const MINE: OwnTheme = {
  ...structuredClone(DEFAULT_THEME),
  own: { id: themeIdSchema.parse("theme0000000001"), name: "Bakery" },
};

const draw: CallEntry["draw"] = (give) => {
  const api = fakePreloadApi({
    themes: {
      list: async () => ({ themes: [MINE], damaged: false }),
      keep: async () => "kept",
      remove: async () => null,
    },
  });
  give(api.themes);
  return drawArea({ area: themePanelArea, api, session: sessionWith(), panel: "theme" });
};

/** Theme Studio, and one of the person's own themes' dialogs in it. */
const studio = (own: string) => async () => {
  await click(button(t("theme.studio.open")));
  await settle();
  await click(button(own));
  await settle();
};

export const themesEntries = {
  list: [
    {
      name: "My themes, as the Theme tab opens",
      draw,
      // The file they're in can't be read (#3165): an answer, as trying again wouldn't mend it.
      answers: { damaged: { themes: [], damaged: true } },
    },
  ],
  keep: [
    {
      name: "Rename, in one of My themes",
      draw,
      alsoWell: {
        "new-list":
          "renamed, in a list started in a damaged one's place, which a notice says (#3165)",
      },
      before: async () => {
        await studio(t("theme.own.rename", { name: "Bakery" }))();
        await type(t("theme.own.name"), "Bakery, warmer");
      },
      press: () => button(t("theme.own.renameButton")),
    },
  ],
  remove: [
    {
      name: "Delete Theme, once asked",
      draw,
      before: studio(t("theme.own.delete", { name: "Bakery" })),
      press: () => button(t("theme.own.deleteButton")),
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
