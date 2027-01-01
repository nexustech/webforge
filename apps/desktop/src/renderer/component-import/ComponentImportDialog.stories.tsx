import type { Meta, StoryObj } from "@storybook/react-vite";
import { LOADING_DELAY_MS } from "@webforge/editor-ui";
import { type ComponentId, componentProblem } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { useState } from "react";
import { screen } from "storybook/test";
import { createStore } from "zustand/vanilla";
import { LONGEST_COMPONENT_NAME } from "../testing/fixtures.js";
import { ComponentImportDialog } from "./ComponentImportDialog.js";
import type { ImportState } from "./component-import.js";

/** The dialog at `state`, whose buttons do nothing. */
function Shown({ state, untrusted = false }: { state: ImportState; untrusted?: boolean }) {
  const [controller] = useState(() => ({
    state: createStore<ImportState>(() => state),
    pick: async () => undefined,
    checkAgain: async () => undefined,
    keepAndAdd: async () => undefined,
    close: () => undefined,
  }));
  const [untrustedComponents] = useState(() =>
    createStore<ReadonlySet<ComponentId>>(() => new Set(untrusted ? [card.id] : [])),
  );
  return (
    <ComponentImportDialog
      controller={controller}
      untrustedComponents={untrustedComponents}
      keepCode={() => undefined}
      copyText={async () => undefined}
      copyFailed={() => undefined}
    />
  );
}

const meta = {
  title: "Dialogs/Add from a File",
  component: Shown,
  // In the app's smallest window, 960 × 600.
  tags: ["short-window"],
} satisfies Meta<typeof Shown>;

export default meta;
type Story = StoryObj<typeof meta>;

const card = testComponent("card000000000000", { label: "Price card", place: "section" });
const { source, descriptor, contract } = card;
const passed = {
  step: "passed",
  draft: { source, descriptor, contract },
  name: "Price card",
  warnings: [],
  busy: false,
} as const;

/** The file being checked, once that has taken long enough to say so. */
export const Checking: Story = {
  args: { state: { step: "checking", file: "price-card.tsx" } },
  play: async () => {
    const timeout = LOADING_DELAY_MS + 2_000;
    await screen.findByText("Checking “price-card.tsx”…", {}, { timeout });
  },
};

/** One with nothing wrong: what keeping its code means. */
export const Passed: Story = { args: { state: passed } };

/**
 * One that loses a lot on the way to the website, under the longest name: its form is said first,
 * above the rest, which scroll.
 */
export const LeftOut: Story = {
  args: {
    state: {
      ...passed,
      name: LONGEST_COMPONENT_NAME,
      warnings: [
        componentProblem("form", { line: 48 }),
        componentProblem("handler", { line: 12, name: "onClick" }),
        componentProblem("taken-out", { name: "<progress>" }),
        componentProblem("class-page", { name: "modal" }),
        componentProblem("no-such-field", { name: "subtitle" }),
        componentProblem("dead-button"),
      ],
    },
  },
};

/** One that has the same mistakes on many lines, shows the date and has an effect: the most a warning says. */
export const OnManyLines: Story = {
  args: {
    state: {
      ...passed,
      warnings: [
        componentProblem("clock", { lines: [9, 21], when: "emptied" }),
        componentProblem("taken-out", {
          lines: [12, 48, 57, 63, 88, 91, 104],
          name: "tabindex",
          guessed: true,
        }),
        componentProblem("dead-button"),
        componentProblem("effect", { line: 33, name: "useEffect" }),
      ],
    },
  },
};

/** One being added, once that has taken long enough to say so. */
export const Adding: Story = {
  args: { state: { ...passed, busy: true } },
  play: async () => {
    const timeout = LOADING_DELAY_MS + 2_000;
    await screen.findByText("Adding “Price card”…", {}, { timeout });
  },
};

/** One taking another's place, once that has taken long enough to say so. */
export const Replacing: Story = {
  args: {
    state: {
      ...passed,
      busy: true,
      replaces: { id: card.id, name: "Price card", pages: 3, losing: [] },
    },
  },
  play: async () => {
    const timeout = LOADING_DELAY_MS + 2_000;
    await screen.findByText("Replacing “Price card”…", {}, { timeout });
  },
};

/** It couldn't be added, which changed nothing. */
export const NotAdded: Story = { args: { state: { ...passed, failed: "add" } } };

/** Its code couldn't be trusted, so it isn't added. */
export const NotTrusted: Story = { args: { state: { ...passed, failed: "trust" } } };

/** One with mistakes, a list to send to whoever made it. */
export const Refused: Story = {
  args: {
    state: {
      step: "refused",
      file: "price-card.tsx",
      problems: [
        componentProblem("import", { line: 2, name: "axios" }),
        componentProblem("network", { line: 14, name: "fetch" }),
        componentProblem("threw", { line: 22, details: "Cannot read properties of undefined" }),
        componentProblem("loose-list-item"),
        componentProblem("network", { line: 31, name: "WebSocket" }),
        componentProblem("import", { line: 3, name: "lodash" }),
      ],
    },
  },
};

/** A file that isn't one. */
export const NotAFile: Story = {
  args: { state: { step: "unread", file: "shop-front.png", reason: "kind" } },
};

/** Webforge couldn't check it, which is no fault of the file's. */
export const NotChecked: Story = {
  args: { state: { step: "unchecked", picked: { name: "price-card.tsx", source: "" } } },
};

/** A newer file of one the site has: which it replaces, and what goes, over something to look at. */
export const Replaces: Story = {
  args: {
    state: {
      ...passed,
      warnings: [componentProblem("form", { line: 48 }), componentProblem("dead-button")],
      replaces: { id: card.id, name: "Price card", pages: 3, losing: ["Small print", "Prices"] },
    },
  },
};

/** One that takes something with it, and nothing else to look at. */
export const ReplacesAndLoses: Story = {
  args: {
    state: {
      ...passed,
      replaces: { id: card.id, name: "Price card", pages: 3, losing: ["Small print", "Prices"] },
    },
  },
};

/** The same as _Replaces_ with everything at its longest: the names, what goes and what to look at, which scrolls. */
export const ReplacesTheMost: Story = {
  args: {
    state: {
      ...passed,
      name: LONGEST_COMPONENT_NAME,
      warnings: [
        componentProblem("form", { line: 48 }),
        componentProblem("handler", { line: 12, name: "onClick" }),
        componentProblem("dead-button"),
      ],
      replaces: {
        id: card.id,
        name: LONGEST_COMPONENT_NAME,
        pages: 120,
        losing: ["1", "2", "3", "4"].map((at) => `${LONGEST_COMPONENT_NAME.slice(0, -2)} ${at}`),
      },
    },
  },
};

/** The site has two by its name. */
export const SeveralNamed: Story = {
  args: { state: { step: "severalNamed", name: "Price card", place: "section" } },
};

/** The site has it already, its code kept on this computer. */
export const Already: Story = {
  args: { state: { step: "already", id: card.id, name: "Price card", place: "section" } },
};

/** The site has it already, from another computer: its code can be kept here. */
export const AlreadyThere: Story = {
  args: {
    state: { step: "already", id: card.id, name: "Price card", place: "section" },
    untrusted: true,
  },
};
