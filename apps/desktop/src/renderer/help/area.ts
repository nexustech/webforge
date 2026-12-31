import { type DisabledReasonText, reason, t } from "@webforge/i18n";
import type { HelpTarget } from "../../shared/ipc/help.js";
import type { Area, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { fieldTarget } from "../editor/field-target.js";
import { oneElementRefusal } from "../editor/selection.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { availability, untilFirstUpdate } from "../shell/commands.js";
import { openHelpWith } from "./HelpCommands.js";
import { bundledHelpIndex } from "./help-index.js";

/**
 * The page and heading for a component `type` (UX-24), if it has one: from the index, so selecting
 * an element never reads the pages (#3004). A site's own component has none (#2158), so it keeps
 * the refusal any kind without one has.
 */
const elementHelp = (type: string): HelpTarget | undefined => bundledHelpIndex().elements.get(type);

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
      return target === undefined ? undefined : elementHelp(target.node.type);
    };
    /**
     * Why it's off, while it is: an element found nowhere isn't on the page (#2251), and only one
     * that is found can be of a kind with no help page.
     */
    const refusal = (): DisabledReasonText | undefined => {
      const target = found();
      const off = oneElementRefusal(session.ui.getState(), target !== undefined);
      if (off !== undefined || target === undefined) return off;
      return elementHelp(target.node.type) === undefined
        ? reason("help.forElement.none")
        : undefined;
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
