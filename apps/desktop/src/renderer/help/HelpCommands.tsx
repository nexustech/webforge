import type { HelpIndexPage } from "@webforge/help";
import { t } from "@webforge/i18n";
import { graphemes } from "@webforge/model";
import { HELP_SEARCH_MOST, type HelpApi, type HelpTarget } from "../../shared/ipc/help.js";
import { openThroughMain } from "../call-main.js";
import { disposers } from "../editor/disposers.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import type { CommandRegistry } from "../shell/commands.js";
import { type HelpTopic, helpLinkOf } from "./HelpButton.js";
import { bundledHelpIndex } from "./help-index.js";

/** What Search Commands shows of a page. */
type HelpPageSummary = Pick<HelpIndexPage, "id" | "title" | "summary">;

/**
 * `search` cut to what a Help target holds ({@link HELP_SEARCH_MOST}), between characters as a
 * reader counts them, never inside one (#1938): main refuses a longer one.
 */
function searchCut(search: string): string {
  if (search.length <= HELP_SEARCH_MOST) return search;
  let cut = "";
  for (const character of graphemes(search)) {
    if (cut.length + character.length > HELP_SEARCH_MOST) break;
    cut += character;
  }
  return cut;
}

/**
 * Opens the Help window at `target` through `help`, saying so if it didn't open. A search longer than
 * a Help target holds is cut to fit (#1938).
 */
export function openHelpWith(help: Pick<HelpApi, "open">, target: HelpTarget): void {
  void openThroughMain(
    () =>
      help.open(
        target.search === undefined ? target : { ...target, search: searchCut(target.search) },
      ),
    { context: "help.open", failed: t("help.openFailed") },
  );
}

/** {@link openHelpWith} at `topic`'s page and heading, for what isn't drawn by React: a notice. */
export const openHelpAt = (help: Pick<HelpApi, "open">, topic: HelpTopic): void =>
  openHelpWith(help, helpLinkOf(topic));

/**
 * Help's commands (5.4b, HP-6): **Help › {appName} Help** (F1), which opens the Help window at its
 * contents, and each help page as a topic in Search Commands' *Help* group, found by its title and
 * summary. Registered before the shell's own Help items, so it heads the Help menu. Returns what
 * removes them.
 */
export function registerHelpCommands(
  commands: Pick<CommandRegistry, "register">,
  help: Pick<HelpApi, "open">,
  index: { readonly ordered: readonly HelpPageSummary[] } = bundledHelpIndex(),
): () => void {
  const open = (target: HelpTarget) => openHelpWith(help, target);
  return disposers(
    commands.register({
      id: COMMAND_IDS.help,
      label: t("command.help"),
      menu: "help",
      run: () => open({}),
    }),
    ...index.ordered.map((page) =>
      commands.register({
        id: `help.page.${page.id}`,
        label: page.title,
        palette: "help",
        paletteLabel: t("help.topic", { title: page.title }),
        keywords: [page.summary],
        run: () => open({ page: page.id }),
      }),
    ),
  ).dispose;
}
