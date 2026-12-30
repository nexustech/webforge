import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { createElement } from "react";
import { useStore } from "zustand";
import type { Area, WindowContext } from "../editor/areas.js";
import { disposers } from "../editor/disposers.js";
import { NewAddItem, TrustedCode } from "../editor/window-services.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { followLayoutLock } from "../shell/preferences-store.js";
import { siteSession } from "../storage/index.js";
import { ComponentImportDialog } from "./ComponentImportDialog.js";
import { createComponentImport } from "./component-import.js";

/**
 * *Add from a File…* (C7, #2165): its command, which the Add panel's last row runs too, and its
 * dialog. In Design mode only, as the Add panel is.
 */
export const componentImportArea: Area<WindowContext> = {
  id: "componentImport",
  uses: [TrustedCode, NewAddItem],
  register: ({ api, session, commands, preferences, windowDialogs, use }) => {
    const trust = use(TrustedCode);
    const newItem = use(NewAddItem);
    const controller = createComponentImport({
      api: api.components,
      session,
      sessionId: siteSession,
      trust,
      onAdded: (type, place) => newItem.setState({ type, place }, true),
    });
    const removeDialog = windowDialogs.register({
      id: "componentImport",
      component: () =>
        createElement(ComponentImportDialog, {
          controller,
          useUntrusted: (id) =>
            useStore(trust.untrustedComponents, (all) => id !== undefined && all.has(id)),
          keepCode: (id) => void trust.confirmComponent(id),
          copyText: (text) => api.clipboard.copyText(text),
          copyFailed: () => toast.error(t("componentImport.copyFailed")),
        }),
      close: () => controller.close(),
    });
    let removeCommand: (() => void) | undefined;
    const stopLock = followLayoutLock(preferences, (locked) => {
      removeCommand?.();
      removeCommand = locked
        ? undefined
        : commands.register({
            id: COMMAND_IDS.addFromFile,
            label: t("componentImport.command"),
            palette: "add",
            keywords: [t("add.madeForSite")],
            run: () => controller.pick(),
          });
    });
    return disposers(removeDialog, stopLock, () => removeCommand?.()).dispose;
  },
};
