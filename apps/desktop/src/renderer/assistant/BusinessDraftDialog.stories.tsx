import type { Meta, StoryObj } from "@storybook/react-vite";
import type { PageId } from "@webforge/model";
import type { AssistantStatus } from "../../shared/ipc/assistant.js";
import { FAKE_STATUS } from "../testing/fake-assistant.js";
import { BusinessDraftDialog } from "./BusinessDraftDialog.js";
import type { BusinessText } from "./business-draft.js";
import type { DraftState } from "./use-draft.js";

// The quick start's business step (QS-7, #873): the home and About pages' words the assistant
// drafted from what the person said about their business, for review before they're used.
const meta = { title: "Assistant/Words for Your Pages", tags: ["full-window"] } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const HOME = "home" as PageId;
const ABOUT = "about" as PageId;

/** A text of the template's, at `role`. */
const text = (
  pageId: PageId,
  nodeId: string,
  role: string,
  sample: string,
  rich = false,
): BusinessText => ({ pageId, nodeId, field: "text", rich, price: false, role, sample });

const TEXTS: readonly BusinessText[] = [
  text(HOME, "hero-title", "Home · Hero · Title", "Fresh coffee, slow mornings"),
  text(HOME, "hero-text", "Home · Hero · Text", "A neighbourhood café by the river.", true),
  text(ABOUT, "story-heading", "About us · Heading · Text", "Our story"),
  text(ABOUT, "story-text", "About us · Text · Text", "Hannah and Sam opened in 2015.", true),
];

/** What each text is rewritten as, for the stories of a draft part-way (#3155). */
const WRITTEN = [
  "Sourdough worth the walk",
  "Bread and cakes baked every morning on Kirkgate, Leeds.",
];

/** The dialog at `state`, with `words` written, and `examples` marked among them (#1228). */
const at = (
  state: DraftState,
  {
    words = [],
    examples,
    stopped = false,
    parts = 1,
    changedTo = null,
  }: {
    readonly words?: readonly string[];
    readonly examples?: readonly boolean[];
    readonly stopped?: boolean;
    /** How many parts the words come in, one of them written once there are words. */
    readonly parts?: number;
    /** The assistant's status, once its settings have changed since the failure (#3181). */
    readonly changedTo?: AssistantStatus | null;
  } = {},
): Story => ({
  render: () => (
    <BusinessDraftDialog
      open
      progress={{
        texts: TEXTS,
        parts: Array.from({ length: parts }, () => []),
        partsWritten: words.length === 0 ? 0 : 1,
        draft: { texts: words, examples: examples ?? [], told: "" },
        words,
      }}
      state={state}
      stopped={stopped}
      changedTo={changedTo}
      examples={examples}
      onSiteAnswer={() => undefined}
      onWord={() => undefined}
      onSettings={() => undefined}
      onStop={() => undefined}
      onRest={() => undefined}
      onUse={() => undefined}
      onAgain={() => undefined}
      onCancel={() => undefined}
    />
  ),
});

/** The words, ready to change and use. */
export const Draft: Story = at(
  { step: "draft", texts: [] },
  {
    words: [
      ...WRITTEN,
      "How we started",
      "Two friends and one oven.\n\nWe still bake every loaf by hand, before the sun is up.",
    ],
  },
);

/**
 * Words with examples for details the person didn't give (#1228, WN-3): a price and an opening
 * time, listed above the texts, each with its badge.
 */
export const WithExamples: Story = at(
  { step: "draft", texts: [] },
  {
    words: [
      "Sourdough worth the walk",
      "Loaves from £3.50, baked every morning from 7am on Kirkgate, Leeds.",
      "How we started",
      "Two friends and one oven, open Tuesday to Sunday.",
    ],
    examples: [false, true, false, true],
  },
);

/** Waiting for the assistant. */
export const Writing: Story = at({ step: "writing" });

/** Waiting for the first of several parts (#3155). */
export const WritingFirstPart: Story = at({ step: "writing" }, { parts: 4 });

/** A later part being written (#3155): the words so far, to read. */
export const WritingLaterPart: Story = at(
  { step: "writing" },
  { parts: 4, words: WRITTEN, examples: [false, true] },
);

/** Stopped part-way (#3155): the words written, to change and use, then the template's left. */
export const Stopped: Story = at({ step: "writing" }, { parts: 2, words: WRITTEN, stopped: true });

/** A later part that failed (#3155). */
export const LaterPartFailed: Story = at(
  { step: "failed", error: "provider-error", provider: { kind: "openrouter", signedIn: true } },
  { parts: 2, words: WRITTEN },
);

const LIMIT_REACHED: DraftState = {
  step: "failed",
  error: "limit-reached",
  provider: FAKE_STATUS.provider,
};

/** The month's limit met before anything was written (#3181): Settings opens from the message. */
export const LimitReached: Story = at(LIMIT_REACHED);

/** The limit met part-way (#3181): the words written stay, and Settings opens over them. */
export const LimitReachedPartWay: Story = at(LIMIT_REACHED, { parts: 2, words: WRITTEN });

/** The limit raised since (#3181): the message says how to go on. */
export const SettingsChanged: Story = at(LIMIT_REACHED, {
  parts: 2,
  words: WRITTEN,
  changedTo: FAKE_STATUS,
});

/** Not Now to this site's question part-way: the settings, or the rest once they've changed (#3181). */
export const SiteDeniedPartWay: Story = at({ step: "denied" }, { parts: 2, words: WRITTEN });

/** This new site hasn't been asked yet. */
export const SiteQuestion: Story = at({
  step: "site",
  site: "Rise Bakery",
  reach: { kind: "openrouter", maker: "Anthropic" },
});
