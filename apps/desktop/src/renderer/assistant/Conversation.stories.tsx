import type { Meta, StoryObj } from "@storybook/react-vite";
import type { AssistantStatus } from "../../shared/ipc/assistant.js";
import { ConversationView, type TurnView } from "./ConversationView.js";

// The assistant's conversation (6.9c, ADR 0026 §7) at the width of a side panel: replies in
// limited Markdown, what they did, why they stopped, and their cost.
const meta = { title: "Assistant/Conversation" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const DONE: TurnView = {
  replyId: "r1",
  message: "Make the Hero's title shorter and add our opening hours under it",
  reply: [
    "I shortened the title to **Fresh bread daily** and added the hours:",
    "",
    "- Monday to Friday, 7am to 6pm",
    "- Saturday, 8am to 2pm",
    "",
    "See the [Google Business page](https://business.example.com/bakery) to check they match.",
  ].join("\n"),
  state: "done",
  stop: "end",
  costUsd: 0.0042,
  tools: [
    { callId: "a", state: "done" },
    { callId: "b", state: "done" },
    {
      callId: "c",
      state: "done",
      step: { entryId: "e1", label: "AI (Assistant): Edited Hero title" },
    },
    {
      callId: "d",
      state: "done",
      step: { entryId: "e2", label: "AI (Assistant): Added Text to Hero" },
    },
  ],
};

/** The conversation, in a box a side panel's width, from `provider` when it's given. */
const panel = (turns: TurnView[], provider?: AssistantStatus["provider"]): Story => ({
  render: () => (
    <div className="w-80 rounded-md border border-border bg-panel">
      <ConversationView turns={turns} onOpenLink={() => undefined} provider={provider} />
    </div>
  ),
});

/** A first message whose reply failed as `offline`. */
const UNANSWERED: TurnView = {
  replyId: "r1",
  message: "Make the Hero's title shorter",
  reply: "",
  state: "failed",
  error: "offline",
  costUsd: null,
  tools: [],
};

/** Nothing asked yet. */
export const Empty: Story = panel([]);

/** A reply streaming, a change under way. */
export const Replying: Story = panel([
  {
    replyId: "r1",
    message: "Make the Hero's title shorter",
    reply: "I'll shorten it to **Fresh",
    state: "replying",
    costUsd: null,
    tools: [
      { callId: "a", state: "done" },
      { callId: "b", state: "running" },
    ],
  },
]);

/** A reply that changed two things, with a link showing its address, and its cost. */
export const Done: Story = panel([DONE]);

/**
 * Replies that stopped early or failed, a change declined, one stopped part-way that cost at least
 * what it says (#2670), and one with no cost shown.
 */
export const StoppedAndFailed: Story = panel([
  {
    ...DONE,
    replyId: "r1",
    message: "Translate every page into French",
    reply: "I translated the Home page.",
    stop: "tool-cap",
    tools: [{ callId: "x", state: "declined" }],
  },
  {
    ...DONE,
    replyId: "r3",
    message: "Write a longer About page",
    reply: "Rise Bakery started in 2009, when",
    stop: "stopped",
    costUsd: 0.0031,
    tools: [],
  },
  {
    replyId: "r2",
    message: "Carry on",
    reply: "",
    state: "failed",
    error: "no-credit",
    costUsd: null,
    tools: [],
  },
]);

/** A reply that ran out of room while it wrote a section's code (#2169): the site is as it was. */
export const CodeTooLong: Story = panel([
  {
    ...DONE,
    message: "Make a price list with an image beside each dish",
    reply: "I'll make a section for it.",
    stop: "code-too-long",
    tools: [],
  },
]);

/**
 * LM Studio on another computer on the local network didn't answer (#2652): named by its address,
 * with what to check there, not the internet.
 */
export const LocalServerDidntAnswer: Story = panel([UNANSWERED], {
  kind: "lmstudio",
  baseUrl: "http://192.168.1.101:1234/v1",
  onLocalNetwork: true,
});

/**
 * The same from a server with a long name, all one word, on the local network: the message wraps
 * inside the panel, with no sideways scroll.
 */
export const LocalServerLongName: Story = panel([UNANSWERED], {
  kind: "server",
  baseUrl: "http://theofficeworkstationunderthestairsbythebakerysbackdoor.local:8080/v1",
  hasKey: false,
  onLocalNetwork: true,
});

/** A reply that couldn't be read again once it was done (#3138): what there is, and that said. */
export const PartMissing: Story = panel([
  { ...DONE, reply: "I shortened the title to **Fresh bread**.", partMissing: true },
]);
