import { render } from "@testing-library/react";
import { t } from "@webforge/i18n";
import type { HelpWindowApi } from "../../../shared/ipc/help.js";
import { HelpWindow } from "../../help/HelpWindow.js";
import { helpLibraryOf } from "../../help/help-library.js";
import { HelpButton, HelpProvider, openHelpWith } from "../../help/index.js";
import { COMMAND_IDS } from "../../shell/command-ids.js";
import { shellArea } from "../../shell/shell-area.js";
import { sessionWith } from "../fixtures.js";
import { fakePreloadApi } from "../preload.js";
import { drawArea } from "./area.test-helper.js";
import { button, type CallEntry, link, twice } from "./call-judge.test-helper.js";

// Help's calls (#3162): its window opened from the editor, and a page on the web from that window.

const OPENED_TWICE = twice("It's one window: the second press shows the same page again");

const LIBRARY = helpLibraryOf(
  {
    "/help/forms.md":
      "---\nid: forms\ntitle: Forms\nsummary: All about forms.\nrelated: []\nupdated: 2026-12-01\n---\n\n# Forms\n\nSee [the web](https://www.example.org/).",
  },
  "## Contents\n\n**Checking**\n- [Forms](forms.md)\n",
);

export const helpEntries = {
  open: [
    {
      name: "Help, in the Help menu",
      draw: (give) => {
        const api = fakePreloadApi({ help: { open: async () => true } });
        give(api.help);
        return drawArea({
          area: shellArea,
          api,
          session: sessionWith(),
          commands: [COMMAND_IDS.help],
        });
      },
      press: () => button(t("command.help")),
      excused: [OPENED_TWICE],
    },
    {
      name: "A ? beside a control",
      draw: (give) => {
        const { help } = fakePreloadApi({ help: { open: async () => true } });
        give(help);
        render(
          <HelpProvider open={(target) => openHelpWith(help, target)}>
            <HelpButton topic="codeTrust" about="this code" />
          </HelpProvider>,
        );
        return undefined;
      },
      press: () => button(t("help.button", { topic: "this code" })),
      excused: [OPENED_TWICE],
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;

export const helpWindowEntries = {
  openExternal: [
    {
      name: "A link to a page on the web, in the Help window",
      draw: (give) => {
        const api: Pick<HelpWindowApi, "openExternal"> = { openExternal: async () => true };
        give(api);
        Element.prototype.scrollIntoView = () => undefined;
        render(
          <HelpWindow
            library={LIBRARY}
            start={{ page: "forms" }}
            openExternal={(url) => api.openExternal(url)}
            onShow={() => () => undefined}
          />,
        );
        return undefined;
      },
      press: () => link("the web"),
      excused: [twice("It opens in the browser again, as pressed")],
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
