import { render } from "@testing-library/react";
import { Button } from "@webforge/editor-ui";
import type { ComponentId } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { createStore } from "zustand/vanilla";
import type { ComponentsApi } from "../../../shared/ipc/components.js";
import { ComponentImportDialog } from "../../component-import/ComponentImportDialog.js";
import { createComponentImport } from "../../component-import/component-import.js";
import { sessionWith } from "../fixtures.js";
import { button, type CallEntry } from "./call-judge.test-helper.js";

// Add from a File…'s calls (#2165): the system's file dialog, then the check of the file picked.

const { source, contract, descriptor } = testComponent("card000000000000", { label: "Price card" });

/** Its row in the Add panel, which runs the controller's `pick`, and its dialog. */
const draw: CallEntry["draw"] = (give) => {
  const api: Pick<ComponentsApi, "chooseFile" | "check" | "cancelCheck"> = {
    chooseFile: async () => ({ status: "chosen", name: "price-card.tsx", source }),
    check: async () => ({
      status: "passed",
      draft: { source, contract, descriptor },
      warnings: [],
    }),
    cancelCheck: async () => null,
  };
  give(api);
  const session = sessionWith();
  const controller = createComponentImport({
    // As they're called: the judge puts its fault in after.
    api: {
      chooseFile: (sessionId) => api.chooseFile(sessionId),
      check: (...asked) => api.check(...asked),
      cancelCheck: (operationId) => api.cancelCheck(operationId),
    },
    session,
    sessionId: () => "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
    trust: { trustSource: async () => true },
    onAdded: () => undefined,
  });
  render(
    <>
      <Button type="button" onClick={() => void controller.pick()}>
        Add from a File…
      </Button>
      <ComponentImportDialog
        controller={controller}
        untrustedComponents={createStore<ReadonlySet<ComponentId>>(() => new Set())}
        keepCode={() => undefined}
        copyText={async () => undefined}
        copyFailed={() => undefined}
      />
    </>,
  );
  return { site: () => session.history.document.getState() };
};

const press = () => button("Add from a File…");

export const componentEntries = {
  // The system's file dialog is what shows while it's open.
  chooseFile: [{ name: "Add from a File…, in the Add panel", draw, press }],
  check: [
    {
      name: "Add from a File…, once a file is picked",
      draw,
      press,
      long: { stoppedBy: () => button("Cancel") },
      excused: [
        {
          when: "pressed twice",
          what: "main is asked 2 times",
          why: "The dialog covers the button, and a second press picks a file again, whose check takes over",
        },
      ],
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
