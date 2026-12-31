import { t } from "@webforge/i18n";
import { button, type CallEntry, twice } from "./call-judge.test-helper.js";
import { startScreen } from "./start.test-helper.js";

// The templates' list (#3162), from the start screen's two ways to make a site.

const OPENS_AGAIN = {
  // One of them the screen's own, for Try an Example.
  ...twice("Each press reads the list for the dialog, and the last one's is shown"),
  what: "main is asked 3 times",
};

export const templatesEntries = {
  list: [
    {
      name: "New Site's templates",
      draw: startScreen("templates"),
      press: () => button(t("site.start.new")),
      excused: [OPENS_AGAIN],
    },
    {
      name: "Start a Site's kinds of site",
      draw: startScreen("templates"),
      press: () => button(t("site.start.quickStart")),
      excused: [
        OPENS_AGAIN,
        {
          when: "fails",
          what: "nothing is said",
          why: "It's said at the Look step, in place of the looks: the steps before need no list",
        },
      ],
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
