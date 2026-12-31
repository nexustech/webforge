import { render } from "@testing-library/react";
import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { componentProblem } from "@webforge/model";
import { createStore } from "zustand/vanilla";
import type { ClipboardApi } from "../../../shared/ipc/clipboard.js";
import { tellNotUsed } from "../../assistant/rewrite-notice.js";
import { clipboardCommandsArea } from "../../clipboard/area.js";
import { componentImportArea } from "../../component-import/area.js";
import { ItemCssView } from "../../editor/editing/ItemCssView.js";
import { reportProblemArea } from "../../shell/area.js";
import { COMMAND_IDS } from "../../shell/command-ids.js";
import { PHOTO, sessionWith } from "../fixtures.js";
import { fakePreloadApi } from "../preload.js";
import { drawArea } from "./area.test-helper.js";
import {
  button,
  type CallEntry,
  click,
  noticeButton,
  settle,
  twice,
  type,
} from "./call-judge.test-helper.js";
import { added, aiApps, openAiApps } from "./mcp-entries.test-helper.js";
import { liveSite, publishing } from "./publish-entries.test-helper.js";

// The clipboard's calls (#3162): Cut, Copy and Paste on the canvas, and each Copy button's text.

type Draw = CallEntry["draw"];

/** The Edit menu's Cut, Copy and Paste, with the page's first section selected. */
const editing =
  (given: Partial<ClipboardApi> = {}): Draw =>
  (give) => {
    const api = fakePreloadApi({
      clipboard: {
        write: async () => ({ status: "copied" }),
        read: async () => ({ status: "media", items: [PHOTO], rejected: [] }),
        ...given,
      },
      media: { onImportProgress: () => () => undefined, cancelImport: async () => null },
    });
    give(api.clipboard);
    const session = sessionWith();
    const { pages, homePageId } = session.history.document.getState();
    const first = pages[homePageId]?.doc.content[0]?.props.id;
    if (first === undefined) throw new Error("The starter site has no section");
    session.select(first);
    return drawArea({
      area: clipboardCommandsArea,
      api,
      session,
      commands: [COMMAND_IDS.cut, COMMAND_IDS.copy, COMMAND_IDS.paste],
    });
  };

const COPIED_TWICE = twice("The same words are copied again, which changes nothing");

export const clipboardEntries = {
  write: [
    {
      name: "Copy, on the canvas",
      draw: editing(),
      press: () => button(t("edit.copy")),
      excused: [twice("The same section is copied again, which changes nothing")],
    },
    {
      name: "Cut, on the canvas",
      draw: editing(),
      press: () => button(t("edit.cut")),
      excused: [twice("The second finds the section gone, and changes nothing")],
    },
  ],
  read: [
    {
      name: "Paste, on the canvas",
      draw: editing(),
      reasons: ["read-only", "newer-format", "older-format"],
      alsoWell: {
        elements: "A copied section, which is placed",
        address: "A video's address, for an Embed video",
      },
      press: () => button(t("edit.paste")),
      excused: [twice("It's pasted twice, as pressed")],
    },
  ],
  copyText: [
    {
      name: "Copy My Message, in Report a Problem",
      draw: (give) => {
        const api = fakePreloadApi({
          app: {
            getReportInfo: async () => ({ version: "1.0.0", system: "Windows 11", mail: false }),
          },
          clipboard: { copyText: async () => null },
        });
        give(api.clipboard);
        return drawArea({
          area: reportProblemArea,
          api,
          session: sessionWith(),
          commands: [COMMAND_IDS.reportProblem],
        });
      },
      before: async () => {
        await click(button(t("command.reportProblem")));
        await settle();
        await type(t("help.report.message"), "The menu went away.");
      },
      press: () => button(t("help.report.copy")),
      excused: [COPIED_TWICE],
    },
    {
      name: "Copy Link, in Your Site Is Live",
      draw: publishing("clipboard", liveSite.destinations),
      before: liveSite.published,
      press: () => button(t("publish.live.copy")),
      excused: [COPIED_TWICE],
    },
    {
      name: "Copy, in a part of the CSS tab",
      draw: (give) => {
        const { clipboard } = fakePreloadApi({ clipboard: { copyText: async () => null } });
        give(clipboard);
        const session = sessionWith();
        const { pages, homePageId } = session.history.document.getState();
        session.select(pages[homePageId]?.doc.content[0]?.props.id ?? "");
        render(
          <ItemCssView
            session={session}
            api={{
              itemHtml: async () => ({ status: "html", html: "<h2>Fresh bread</h2>" }),
              classCss: async () => ({ status: "css", css: [] }),
            }}
            drawings={createStore(() => 0)}
            copyText={(text) => clipboard.copyText(text)}
            groups={[]}
            labelOf={(field) => field}
            onOpenStylesheet={() => undefined}
          />,
        );
        return undefined;
      },
      before: () => settle(1000),
      press: () => button(t("itemCss.copy.label", { part: t("itemCss.markup") })),
      excused: [COPIED_TWICE],
    },
    {
      name: "Copy Address, in AI Apps",
      draw: aiApps("clipboard"),
      before: openAiApps,
      press: () => button(t("aiApps.address.copy")),
      excused: [COPIED_TWICE],
    },
    {
      name: "Copy, in the setup of an app just added",
      draw: aiApps("clipboard"),
      before: async () => {
        await added(t("aiApps.client.claudeCode.label"));
      },
      press: () => button(t("aiApps.added.copyAddress")),
      excused: [COPIED_TWICE],
    },
    {
      name: "Copy the List, of what's wrong with a component's file",
      draw: (give) => {
        const api = fakePreloadApi({
          clipboard: { copyText: async () => null },
          components: {
            chooseFile: async () => ({ status: "chosen", name: "card.tsx", source: "nothing" }),
            check: async () => ({
              status: "refused",
              problems: [componentProblem("import", { line: 2, name: "axios" })],
            }),
            cancelCheck: async () => null,
          },
        });
        give(api.clipboard);
        return drawArea({
          area: componentImportArea,
          api,
          session: sessionWith(),
          commands: [COMMAND_IDS.addFromFile],
        });
      },
      before: async () => {
        await click(button(t("componentImport.command")));
        await settle();
      },
      press: () => button(t("componentImport.copyList")),
      excused: [COPIED_TWICE],
    },
    {
      name: "Copy Suggestion, in the notice of a rewrite that came too late",
      draw: (give) => {
        const { clipboard } = fakePreloadApi({ clipboard: { copyText: async () => null } });
        give(clipboard);
        toast.dismiss();
        tellNotUsed("Open every day.", (text) => clipboard.copyText(text));
        return undefined;
      },
      press: () => noticeButton(t("assistant.rewrite.copy")),
      excused: [COPIED_TWICE],
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
