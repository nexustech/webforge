import type { Meta, StoryObj } from "@storybook/react-vite";
import { EditorLevelProvider, type FieldSpec } from "@webforge/editor-ui";
import { useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { CODE_FOR_TEST, sessionWith } from "../../testing/fixtures.js";
import { codeEditorsDrawn } from "../../testing/stories.js";
import { storyPreloadApi } from "../../testing/story-preload.js";
import { CodeField } from "./CodeField.js";

// The code field (#1223): the Edit panel's, and Settings' Custom Code.

type Args = {
  readonly code: string;
  readonly language: FieldSpec<"code">["language"];
  readonly advanced: boolean;
  /** The Edit panel's, with its button; otherwise a form's, as wide as Settings'. */
  readonly inPanel: boolean;
};

/** Each box's name, as the Edit panel and Settings have it. */
const LABELS = {
  html: "HTML",
  css: "Stylesheet (custom.css)",
  javascript: "Script (custom.js)",
} as const;

function Shown({ code, language, advanced, inPanel }: Args) {
  const label = LABELS[language];
  const [value, setValue] = useState<unknown>(code);
  const [source] = useState(() => ({
    ...CODE_FOR_TEST,
    session: sessionWith(),
    canvas: () =>
      storyPreloadApi({
        canvas: {
          classCatalogue: async () => ({
            status: "loaded",
            classes: ["hero", "hero-content", "btn"],
            variants: [],
            variables: [],
          }),
        },
      }).canvas,
  }));
  return (
    <EditorLevelProvider level={advanced ? "advanced" : "simple"}>
      <div
        className={`flex flex-col gap-1 border border-border-strong bg-panel p-2 ${inPanel ? "w-60" : "w-[32rem]"}`}
      >
        <span id="field-code-label" className="text-xs text-muted-foreground">
          {label}
        </span>
        <CodeField
          id="field-code"
          labelId="field-code-label"
          field={{
            kind: "code",
            label,
            language,
            ...(inPanel ? { openLarger: () => undefined } : {}),
          }}
          value={value}
          onChange={setValue}
          onCommit={() => undefined}
          source={source}
        />
      </div>
    </EditorLevelProvider>
  );
}

/** Waits until CodeMirror has taken the plain box's place. */
const editorShown = async (canvasElement: HTMLElement) => {
  await codeEditorsDrawn(canvasElement);
  await waitFor(() => expect(canvasElement.querySelector("textarea")).toBeNull());
};

const meta = {
  title: "Edit/Fields/Code",
  component: Shown,
  args: { code: "", language: "html", advanced: true, inPanel: true },
  play: async ({ canvasElement }) => editorShown(canvasElement),
} satisfies Meta<typeof Shown>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing set yet. */
export const Empty: Story = {};

/** In the Edit panel, a line longer than the box: it scrolls inside it. */
export const Filled: Story = {
  args: {
    code: '<div class="opening-hours">\n  <p>Open from <b>8 am</b> until we run out of bread</p>\n</div>',
  },
};

/** In Simple mode, the code a site already has shows in a plain box. */
export const SimpleMode: Story = {
  args: { code: "<p>Open until six</p>", advanced: false },
  play: async ({ canvasElement }) => {
    await within(canvasElement).findByRole("textbox", { name: "HTML" });
  },
};

const marked =
  (words: string) =>
  async ({ canvasElement }: { readonly canvasElement: HTMLElement }) => {
    await editorShown(canvasElement);
    await within(canvasElement).findByText(new RegExp(words), undefined, { timeout: 10_000 });
  };

/** A tag that isn't closed, marked and written under the box with its line. */
export const UnclosedTag: Story = {
  args: { code: '<section class="promo">\n  <div>\n    Sale on today\n</section>' },
  play: marked("Line 2"),
};

/** A file from another website. */
export const OutsideFile: Story = {
  args: { inPanel: false, code: '<img src="https://example.com/shop.jpg" alt="Our shop">' },
  play: marked("Line 1"),
};

/** A stylesheet, as in Settings. */
export const Css: Story = {
  args: {
    inPanel: false,
    language: "css",
    code: "/* The price list */\n.prices {\n  color: var(--color-primary);\n  margin: 0 2rem;\n}",
  },
  // The rule's own line, not the comment's above it.
  play: marked("Line 2: Nothing on your site"),
};

/** A script, as in Settings. */
export const Script: Story = {
  args: {
    inPanel: false,
    language: "javascript",
    code: '// Counts the days\nconst days = 3;\ndocument.querySelector(".sale").textContent = days + " days left";',
  },
};

/** The site's classes, suggested in a `class`. */
export const Suggestions: Story = {
  args: { inPanel: false, code: '<div class=""></div>' },
  play: async ({ canvasElement }) => {
    await editorShown(canvasElement);
    await userEvent.click(within(canvasElement).getByRole("textbox", { name: "HTML" }));
    await userEvent.keyboard("{Home}".concat("{ArrowRight}".repeat(12), "her"));
    // Asked for again until the pages have been read, as a site's own classes come with them.
    const shown = within(canvasElement.ownerDocument.body);
    await waitFor(
      async () => {
        await userEvent.keyboard("{Escape}{Control>} {/Control}");
        await shown.findByRole("option", { name: /site-header/ }, { timeout: 500 });
      },
      { timeout: 15_000, interval: 250 },
    );
  },
};
