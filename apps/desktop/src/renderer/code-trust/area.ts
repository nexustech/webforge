import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { SiteCodePiece, SiteDoc } from "@webforge/model";
import type { ComponentLibrary } from "@webforge/site-components";
import { createElement } from "react";
import type { Area, WindowContext } from "../editor/areas.js";
import { createCodeTrust } from "../editor/code-trust.js";
import { disposers } from "../editor/disposers.js";
import { provide } from "../editor/services.js";
import { TrustedCode } from "../editor/window-services.js";
import { describePlace, jumpTo } from "../site-check/index.js";
import { siteSession } from "../storage/index.js";
import { CodeTrustDialog } from "./CodeTrustDialog.js";
import { KeepCodeDialog } from "./KeepCodeDialog.js";

/**
 * Where the prompt says a Custom Code element is: as Site Check says, but "Custom Code element on
 * Home" on a page (product owner, 1 Nov 2026, #732).
 */
export function codeElementPlace(
  { on, nodeId }: Extract<SiteCodePiece, { kind: "element" }>,
  site: SiteDoc,
  library: ComponentLibrary,
): string {
  return describePlace(
    { key: "", place: { kind: "element", on, nodeId } },
    site,
    library,
    (element, page) => t("site.code.trust.place.page", { element, page }),
  );
}

/**
 * The code trust step's prompt (#649), drawn once in the window: export and Preview ask through
 * the window's `codeTrust` before the site's code runs. It follows what the owner writes while the
 * window's areas are connected.
 */
export const codeTrustArea: Area<WindowContext> = {
  id: "codeTrust",
  provides: [
    provide(TrustedCode, ({ api, session, panels, settings, commands }: WindowContext) =>
      createCodeTrust({
        api: api.trust,
        session,
        sessionId: siteSession,
        // Review: Settings' Custom Code, or the element (an own component's first), as Site Check shows a finding there.
        review: (piece) =>
          jumpTo(
            piece.kind === "element" || piece.kind === "component"
              ? { kind: "element", on: piece.on, nodeId: piece.nodeId }
              : { kind: "code", part: piece.kind === "code" ? piece.part : "head" },
            { session, panels, settings, commands, openGuide: () => {} },
          ),
        notify: (message) =>
          toast.error(
            message === "code-changed"
              ? t("componentImport.keep.changed")
              : t("site.code.trust.failed"),
          ),
      }),
    ),
  ],
  register: ({ session, windowDialogs, use }) => {
    const codeTrust = use(TrustedCode);
    const disconnect = codeTrust.connect();
    const removeDialog = windowDialogs.register({
      id: "codeTrust",
      component: () =>
        createElement(CodeTrustDialog, {
          state: codeTrust.question,
          elementPlace: (piece) =>
            codeElementPlace(piece, session.history.document.getState(), session.library),
        }),
      close: () => codeTrust.question.getState().question?.answer("cancel"),
    });
    const answerNo = () => codeTrust.componentQuestion.getState().question?.answer(false);
    const removeKeepDialog = windowDialogs.register({
      id: "keepCode",
      component: () => createElement(KeepCodeDialog, { state: codeTrust.componentQuestion }),
      close: answerNo,
    });
    return disposers(disconnect, removeDialog, removeKeepDialog).dispose;
  },
};
