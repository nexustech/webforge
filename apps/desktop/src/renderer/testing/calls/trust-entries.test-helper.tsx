import { render } from "@testing-library/react";
import { Button, toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { testComponent } from "@webforge/model/testing";
import { useState } from "react";
import type { TrustApi } from "../../../shared/ipc/trust.js";
import { CodeTrustDialog } from "../../code-trust/CodeTrustDialog.js";
import { KeepCodeDialog } from "../../code-trust/KeepCodeDialog.js";
import { createCodeTrust } from "../../editor/code-trust.js";
import { sessionWith } from "../fixtures.js";
import { button, type CallEntry, click, settle, twice } from "./call-judge.test-helper.js";

// The code question's calls (#3162): whether the person has kept a site's code on this computer.

const COMPONENT = testComponent("card000000000000", { label: "Price card" });

/** Preview, which asks about the site's code first, and what the Edit panel asks of a component. */
const draw =
  (untrusted: readonly number[]): CallEntry["draw"] =>
  (give) => {
    const api: TrustApi = {
      untrusted: async () => ({ status: "checked", untrusted: [...untrusted] }),
      trust: async () => ({ status: "trusted" }),
    };
    give(api);
    const session = sessionWith();
    session.edit("props", "Edited code", (site) => {
      site.code.js = "count()";
      site.components[COMPONENT.id] = COMPONENT;
    });
    const trust = createCodeTrust({
      api,
      session,
      sessionId: () => "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
      review: () => undefined,
      notify: () => void toast.error(t("site.code.trust.failed")),
    });
    function Window() {
      const [shown, setShown] = useState("");
      const preview = async () => {
        const { go } = await trust.confirm(session.history.document.getState());
        if (go) setShown("Previewed");
      };
      return (
        <>
          <Button onClick={() => void preview()}>{t("command.preview")}</Button>
          <Button onClick={() => void trust.confirmComponent(COMPONENT.id)}>
            {t("componentImport.keep.command")}
          </Button>
          <output>{shown}</output>
          <CodeTrustDialog state={trust.question} elementPlace={() => "Custom Code"} />
          <KeepCodeDialog state={trust.componentQuestion} />
        </>
      );
    }
    render(<Window />);
    return { site: () => session.history.document.getState() };
  };

export const trustEntries = {
  untrusted: [
    {
      name: "Preview, of a site with code this computer trusts",
      draw: draw([]),
      press: () => button(t("command.preview")),
      excused: [
        twice("It's asked again, which changes nothing"),
        ...["fails", "answers failed"].map((when) => ({
          when,
          what: "nothing is said",
          why: "None of it counts as trusted then, so the person is asked about it before it runs",
        })),
      ],
    },
  ],
  trust: [
    {
      name: "Keep the Code, in the question before a preview",
      draw: draw([0]),
      before: async () => {
        await click(button(t("command.preview")));
        await settle();
      },
      press: () => button(t("site.code.trust.keep")),
    },
    {
      name: "Keep the Code, of one of the site's own components",
      draw: draw([]),
      before: () => click(button(t("componentImport.keep.command"))),
      press: () => button(t("site.code.trust.keep")),
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
