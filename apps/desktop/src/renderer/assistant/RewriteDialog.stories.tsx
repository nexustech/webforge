import type { Meta, StoryObj } from "@storybook/react-vite";
import { RewriteDialog, type RewriteState } from "./RewriteDialog.js";

// The format toolbar's Rewrite (G25a, #873): the assistant's suggestion beside the person's text,
// for review before it's used; the site's question first, and why there's no suggestion.
const meta = { title: "Assistant/Rewrite", tags: ["full-window"] } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const TEXT =
  "We are open every single day of the week from nine o'clock in the morning until five in the afternoon.";

/** The dialog at `state`. */
const at = (state: RewriteState, loses = false, original = TEXT): Story => ({
  render: () => (
    <RewriteDialog
      open
      how="shorter"
      original={original}
      loses={loses}
      state={state}
      onSiteAnswer={() => undefined}
      onUse={() => undefined}
      onAgain={() => undefined}
      onCancel={() => undefined}
    />
  ),
});

/** The suggestion, ready to use; some of the selection was bold, which it loses. */
export const Suggestion: Story = at({ step: "draft", text: "Open daily, 9am to 5pm." }, true);

/**
 * A suggestion longer than its box, beside a text with line breaks and bullets, which it keeps in part
 * (#3111): the suggestion scrolls in its box, over what's lost.
 */
export const LongSuggestion: Story = at(
  {
    step: "draft",
    text: `Come and see us at 12 Mill Lane,\nLeeds.\n\n${Array.from(
      { length: 9 },
      (_, nth) => `Loaf ${nth + 1}: baked before you're up, and warm when we open.`,
    ).join("\n\n")}`,
  },
  true,
  "12 Mill Lane\nLeeds\n\nWe sell:\n\nBread\n\nCakes",
);

/** Waiting for the assistant. */
export const Writing: Story = at({ step: "writing" });

/** This site hasn't been asked yet. */
export const SiteQuestion: Story = at({
  step: "site",
  site: "Rosie's Bakery",
  reach: { kind: "openrouter", maker: "Anthropic" },
});

/** The person said no to this site: Try Again asks its question again (#3212). */
export const SiteDenied: Story = at({ step: "denied" });

/** The provider refused: why, and Try Again. */
export const Failed: Story = at({ step: "failed", error: "no-credit" });
