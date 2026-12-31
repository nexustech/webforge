import { t } from "@webforge/i18n";
import { DEFAULT_PREFERENCES } from "../../../shared/ipc/prefs.js";
import { viewTogglesArea } from "../../shell/area.js";
import { COMMAND_IDS } from "../../shell/command-ids.js";
import { windowPreferences } from "../../shell/window-preferences.js";
import { sessionWith } from "../fixtures.js";
import { fakePreloadApi } from "../preload.js";
import { drawArea } from "./area.test-helper.js";
import { button, type CallEntry, twice } from "./call-judge.test-helper.js";
import { windowStarting } from "./start.test-helper.js";

// The preferences' calls (#3162). Every change goes through one store, so one control stands for
// them all.

const draw: CallEntry["draw"] = (give) => {
  const api = fakePreloadApi({ prefs: { set: async () => DEFAULT_PREFERENCES } });
  give(api.prefs);
  return drawArea({
    area: viewTogglesArea,
    api,
    session: sessionWith(),
    commands: [COMMAND_IDS.editorLevel],
    preferences: windowPreferences(api, DEFAULT_PREFERENCES, null),
  });
};

export const prefsEntries = {
  get: [{ name: "The window, as it starts", draw: windowStarting("prefs") }],
  set: [
    {
      name: "Simple or Advanced mode, from the View menu",
      draw,
      press: () => button(t("command.advancedMode")),
      excused: [twice("It's switched on, then off again: each is a change to keep")],
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
