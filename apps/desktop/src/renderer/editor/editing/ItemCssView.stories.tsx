import type { Meta, StoryObj } from "@storybook/react-vite";
import { FieldRenderersProvider } from "@webforge/editor-ui";
import { inAdvancedMode } from "@webforge/editor-ui/simple-mode";
import { pressKeepsSizes } from "@webforge/editor-ui/stories";
import { createTextEditor } from "@webforge/engine";
import type { NodeDoc, SiteDoc } from "@webforge/model";
import { useState } from "react";
import { userEvent, within } from "storybook/test";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../../shared/starter-site.js";
import { fieldRenderers } from "../../fields/index.js";
import { CODE_FOR_TEST, preferencesForTest } from "../../testing/fixtures.js";
import { dialogStory } from "../../testing/stories.js";
import { storyPreloadApi } from "../../testing/story-preload.js";
import { EditPanelHost } from "./EditPanelHost.js";
import type { ItemCssServices } from "./ItemCssView.js";

// Advanced mode's CSS tab (3.14, CT-7), at the end of the Edit panel's Advanced tab, on a Heading
// with a colour and a shadow of its own. Storybook has no canvas styles worker: a stand-in writes
// the item and its rules as the export would.
const meta = { title: "Edit/CSS tab", decorators: [inAdvancedMode] } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** What the stand-in compiles each class to, as the site's stylesheet has it. */
const RULES: Readonly<Record<string, string>> = {
  "text-3xl":
    ".text-3xl {\n  font-size: var(--text-3xl);\n  line-height: var(--tw-leading, var(--text-3xl--line-height));\n}",
  "font-bold":
    ".font-bold {\n  --tw-font-weight: var(--font-weight-bold);\n  font-weight: var(--font-weight-bold);\n}",
  "text-primary!": ".text-primary\\! {\n  color: var(--color-primary) !important;\n}",
  "shadow-lg!": ".shadow-lg\\! {\n  box-shadow: var(--shadow-lg) !important;\n}",
};

/** The stand-in worker: the Heading as the export writes it, or `html` instead. */
const services = (
  html = '<h2 class="text-3xl font-bold text-primary! shadow-lg!">Fresh bread every morning</h2>\n',
): ItemCssServices => ({
  api: {
    itemHtml: async () => ({ status: "html", html }),
    classCss: async (_theme, classes) => ({
      status: "css",
      css: classes.map((name) => RULES[name] ?? null),
    }),
  },
  copyText: async () => null,
  onOpenStylesheet: () => undefined,
});

/** The starter site, its Heading's props with `appearance` added. */
function siteWithHeading(appearance: Readonly<Record<string, unknown>>): SiteDoc {
  const site = starterSite();
  const section = site.pages[site.homePageId]?.doc.content[0];
  const heading = (section?.props.content as NodeDoc[] | undefined)?.[0];
  if (heading !== undefined) Object.assign(heading.props, appearance);
  return site;
}

/** The Edit panel on the Heading in Advanced mode, as the app draws it. */
function Panel({
  session,
  css,
}: {
  readonly session: Parameters<typeof fieldRenderers>[0]["session"];
  readonly css: ItemCssServices;
}) {
  const [renderers] = useState(() => {
    session.select("heading-1");
    return fieldRenderers({
      code: CODE_FOR_TEST,
      // The CSS classes field's list, still being read: answered nothing, it would say it can't be.
      api: storyPreloadApi({ canvas: { classCatalogue: () => new Promise(() => undefined) } }),
      session,
      preferences: preferencesForTest({
        preferences: { editorLevel: "advanced" },
      }),
      imagePicks: { request: () => undefined, take: () => false, subscribe: () => () => undefined },
      itemToShow: createStore(() => ({})),
      createTextEditor,
    });
  });
  return (
    <FieldRenderersProvider renderers={renderers}>
      <div className="h-[900px] w-80 bg-panel text-foreground">
        <EditPanelHost session={session} flush={() => undefined} itemCss={css} />
      </div>
    </FieldRenderersProvider>
  );
}

/** Opens the Advanced tab, and waits for the CSS. */
const advancedTab =
  (shown: string): NonNullable<Story["play"]> =>
  async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("tab", { name: "Advanced" }));
    await canvas.findByText(shown, {}, { timeout: 5000 });
  };

/** Its markup, its colour and shadow's classes with the tokens behind them, and their rules. */
export const Item: Story = {
  ...dialogStory((session) => <Panel session={session} css={services()} />, {
    site: siteWithHeading({ lookColor: "primary", lookShadow: "large" }),
  }),
  play: advancedTab("Stylesheet rules"),
};

/**
 * Its markup copied: Copy says Copied, with a tick, in the same size, and its heading's row keeps
 * its size too, so nothing moves under the pointer (#2692). The play ends once it says Copy again,
 * 1.5 s on, so its picture is always that state, never a race with the reset: Copied with its tick
 * is Base/CopyButton's PressedWithIcon.
 */
export const Copied: Story = {
  ...Item,
  play: async (context) => {
    await advancedTab("Stylesheet rules")(context);
    const copy = within(context.canvasElement).getByRole("button", { name: "Copy Markup" });
    await pressKeepsSizes(copy, "Copied", "section > div");
    await within(copy).findByText("Copy", undefined, { timeout: 3000 });
  },
};

/** Hidden in Layers: the export leaves it out, and the tab says so. */
export const Hidden: Story = {
  ...dialogStory((session) => <Panel session={session} css={services("")} />, {
    site: siteWithHeading({}),
  }),
  play: advancedTab("This item is hidden here or can’t be shown, so the export leaves it out."),
};

/** Its CSS still being written, past the one delay: the shared loading line (#2009). */
export const Writing: Story = {
  ...dialogStory(
    (session) => {
      const css = services();
      return (
        <Panel
          session={session}
          css={{ ...css, api: { ...css.api, itemHtml: () => new Promise(() => undefined) } }}
        />
      );
    },
    { site: siteWithHeading({}) },
  ),
  play: advancedTab("Writing the CSS…"),
};
