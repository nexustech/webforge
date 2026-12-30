// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type { CodeQuestion } from "../editor/code-trust.js";
import { CodeTrustDialog } from "./CodeTrustDialog.js";

afterEach(cleanup);

it("names one of the site's own components whose name can't be seen (#2165)", () => {
  const piece = { kind: "component", on: "header", nodeId: "card", text: "card()" } as const;
  const question = {
    pieces: [{ ...piece, name: "", place: "element" as const }],
    answer: vi.fn(),
  };
  const state = createStore<{ readonly question: CodeQuestion }>(() => ({ question }));
  render(<CodeTrustDialog state={state} elementPlace={() => ""} />);
  expect(screen.getByRole("listitem").textContent).toContain("Untitled element");
});
