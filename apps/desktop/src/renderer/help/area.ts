import { componentHelp, helpComponentsOf } from "@webforge/help";
import { type DisabledReasonText, reason, t } from "@webforge/i18n";
import { CATALOGUE } from "@webforge/site-components/catalogue-data";
import type { HelpTarget } from "../../shared/ipc/help.js";
import type { Area, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { fieldTarget } from "../editor/field-target.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, untilFirstUpdate } from "../shell/commands.js";
import { openHelpWith } from "./HelpCommands.js";
import { bundledHelpLibrary } from "./help-library.js";

/** Each component type's page and heading (UX-24), worked out once: neither changes as the app runs. */
let links: ReadonlyMap<string, HelpTarget> | undefined;
function elementHelp(): ReadonlyMap<string, HelpTarget> {
  links ??= componentHelp(bundledHelpLibrary().ordered, helpComponentsOf(CATALOGUE));
  return links;
}

/**
 * *Help for this element* (5.4b, UX-24): in the canvas's and Layers' right-click menu, and Search
 * Commands, it opens the Help window at the selected element's page and heading; a Gallery's image
 * at the Gallery's. Off while nothing, or more than one thing, is selected, or the element's kind
 * has no page, saying which (#2187).
 */
export const helpForElementArea: Area<WindowContext> = {
  id: "helpForElement",
  register: ({ api, session, commands }) => {
    /** The element selected, found on its page, if one is: never several. */
    const found = () => {
      const { pageId, nodeId, others = [] } = session.ui.getState();
      if (others.length > 0) return undefined;
      return fieldTarget(session.history.document.getState(), session.library, pageId, nodeId);
    };
    const selected = (): HelpTarget | undefined => {
      const target = found();
      return target === undefined ? undefined : elementHelp().get(target.node.type);
    };
    /**
     * Why it's off, while it is: an element found nowhere isn't on the page (#2251), and only one
     * that is found can be of a kind with no help page.
     */
    const refusal = (): DisabledReasonText | undefined => {
      const { nodeId, others = [] } = session.ui.getState();
      if (nodeId === null) return reason("shell.disabled.noSelection");
      if (others.length > 0) return reason("shell.disabled.several");
      const target = found();
      if (target === undefined) return reason("shell.disabled.notOnPage");
      return elementHelp().has(target.node.type) ? undefined : reason("help.forElement.none");
    };
    // What it was last set to: set again only when that changes.
    let last: DisabledReasonText | undefined | null = null;
    const update = () => {
      const why = refusal();
      if (why === last) return;
      last = why;
      commands.update(COMMAND_IDS.helpForElement, availability(why));
    };
    const removers = disposers(
      commands.register({
        id: COMMAND_IDS.helpForElement,
        label: t("command.helpForElement"),
        ...untilFirstUpdate(),
        run: () => {
          const target = selected();
          if (target !== undefined) openHelpWith(api.help, target);
        },
      }),
      session.ui.subscribe(update),
      session.history.document.subscribe(update),
    );
    update();
    return () => {
      removers.dispose();
    };
  },
};
