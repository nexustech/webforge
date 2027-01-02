// @vitest-environment happy-dom
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { afterEach, expect, it } from "vitest";
import { createStore } from "zustand/vanilla";
import type { WebforgeApi } from "../../shared/webforge-api.js";
import { preferencesForTest, registriesForTest, sessionWith } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { registerStylesheetPanel } from "./register-stylesheet-panel.js";

afterEach(cleanup);

it(
  "takes the mark off one of Tailwind's variables once their list arrives, without a key pressed",
  async () => {
    type Listed = Awaited<ReturnType<WebforgeApi["canvas"]["classCatalogue"]>>;
    let arrive: (listed: Listed) => void = () => undefined;
    const api = fakePreloadApi({
      canvas: {
        classCatalogue: () =>
          new Promise<Listed>((resolve) => {
            arrive = resolve;
          }),
      },
    });
    const session = sessionWith();
    const { panels, commands } = registriesForTest();
    registerStylesheetPanel({
      session,
      panels,
      commands,
      preferences: preferencesForTest({ preferences: { editorLevel: "advanced" } }),
      canvas: () => api.canvas,
      allowListConfirmed: createStore(() => false),
    });
    act(() =>
      session.edit("props", "Edited site CSS", (draft) => {
        draft.code.css = ".nowhere { font-size: var(--text-xl); }";
      }),
    );
    const Panel = panels.list()[0]?.component;
    if (Panel === undefined) throw new Error("No panel");
    const { container } = render(<Panel />);
    const marked = () =>
      [...container.querySelectorAll(".cm-lintRange")].map((each) => each.textContent);

    // Marked as unused only once the pages are read, so no check is still to come by itself.
    await waitFor(() => expect(marked()).toEqual([".nowhere", "--text-xl"]), { timeout: 60_000 });
    await act(async () =>
      arrive({ status: "loaded", classes: [], variants: [], variables: ["--text-xl"] } as Listed),
    );

    await waitFor(() => expect(marked()).toEqual([".nowhere"]), { timeout: 10_000 });
  },
  scaledTestTimeout(90_000),
);
