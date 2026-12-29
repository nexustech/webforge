import { toast } from "@webforge/editor-ui";
import type { HelpApi } from "../../shared/ipc/help.js";
import { openHelpAt } from "../help/index.js";
import type { Notify } from "./import-media.js";

/** Shows an import's messages as notices, whose button opens Help through `help` (#2964). */
export const importNotices =
  (help: Pick<HelpApi, "open">): Notify =>
  (message, options) => {
    const { action, ...rest } = options ?? {};
    toast(message, {
      ...rest,
      ...(action === undefined
        ? {}
        : { action: { label: action.label, onClick: () => openHelpAt(help, action.help) } }),
    });
  };
