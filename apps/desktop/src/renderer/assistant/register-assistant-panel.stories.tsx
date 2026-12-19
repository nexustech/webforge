import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";
import {
  createFakeAssistant,
  FAKE_STATUS,
  type FakeAssistantOptions,
  type FakeReply,
} from "../testing/fake-assistant.js";
import { panelStory } from "../testing/stories.js";
import { registerAssistantPanel } from "./register-assistant-panel.js";

// The assistant's panel (6.9c, UX-28) on 6.9a's stand-in for main: what it shows off, on a site not
// asked yet, and with a reply that changed the site.
const meta = { title: "Panels/Assistant" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** The panel on the stand-in, with `message` sent first when given, its reply with `more`. */
const story = (
  options: FakeAssistantOptions,
  message?: string,
  more: Partial<FakeReply> = {},
  height?: number,
): Story =>
  panelStory(
    (panels, session) => {
      // The reply's change, in the site's Undo History, so its card can undo it.
      session.history.run("AI (Assistant): Edited Hero text", (site) => {
        site.settings.general.name = "Rosie's Bakery";
      });
      const entryId = session.history.entries().at(-1)?.id ?? "";
      const api = createFakeAssistant({
        delayMs: 0,
        reply: {
          text: "I've rewritten the Hero's heading to say you open on Saturdays.",
          steps: [
            { entryId, label: "AI (Assistant): Edited Hero text", target: { pageId: "home" } },
          ],
          costUsd: 0.12,
          ...more,
        },
        ...options,
      });
      if (message !== undefined) void api.send("story", message, {});
      return registerAssistantPanel({
        panels,
        session,
        api,
        sessionId: "story",
        openSettings: () => undefined,
        openCredits: () => undefined,
        openExamples: () => undefined,
      }).remove;
    },
    height === undefined ? {} : { height },
  );

/** Not set up yet: Settings turns it on. */
export const Off: Story = story({
  status: { ...FAKE_STATUS, enabled: false, consentVersion: null },
});

/** The first time on a site: its own yes first. */
export const SiteNotAsked: Story = story({ siteConsent: { asked: false, allowed: false } });

/** A reply that changed the site: its text, its cost and the review card. */
export const Replied: Story = story({}, "Say we open on Saturdays");

/** A reply that failed: why, and what the person can do about it (5.20, OL-5). */
export const ReplyFailed: Story = story(
  { reply: { text: "Let me look at your opening hours.", fail: "no-credit" } },
  "Say we open on Saturdays",
);

/** A reply that changed the site, then what to ask next under its review card (5.17, OL-2). */
export const RepliedWithSuggestions: Story = story({}, "Say we open on Saturdays", {
  suggestions: [
    "Add our opening hours to the Contact page",
    "Make the welcome text friendlier",
    "Add a photo of the shop to the Hero",
  ],
});

/**
 * A message typed while a reply is under way (5.19, OL-4): held above the box, to be sent when the
 * reply finishes, with Edit and Remove. The reply here doesn't finish, so it stays held.
 */
export const MessageWaiting: Story = {
  ...story({ delayMs: 1_000_000 }),
  play: async ({ canvas, userEvent }) => {
    const box = await canvas.findByRole("textbox", { name: "Message the assistant" });
    await userEvent.type(box, "Say we open on Saturdays{Enter}");
    await userEvent.type(box, "And on Sundays, from 9am");
    await userEvent.click(await canvas.findByRole("button", { name: "Send After This Reply" }));
    await canvas.findByRole("region", { name: "Message waiting to send" });
  },
};

// The message box grows with its text (#2648), to a third of the panel, then scrolls inside itself.
// The panel at its slot's height in the app: 307 px at 960 × 600, the smallest a window lays out at
// any text size (1200 × 750 at 125% and 1440 × 900 at 150% lay out as 960 × 600 does), and 408 px
// at 1366 × 768. The story's frame adds its padding, border and title, 52 px, to the panel's.
const FRAME = 52;
const SMALLEST = 307;
const LARGER = 408;

/** A business described, as the trial's briefs were (trial 5.63): longer than the box can show. */
const BRIEF =
  "We're Rosie's Bakery, a family bakery on the high street in Ludlow since 1987. We bake bread, " +
  "cakes and pastries every morning from 5am, and we're open Tuesday to Saturday, 7am to 4pm. We " +
  "make celebration cakes to order, with two weeks' notice, and we can do gluten-free and vegan " +
  "versions of most of them. Please write a friendly welcome for the Home page that mentions our " +
  "sourdough, our Saturday market stall and that we deliver within five miles for orders over £20. " +
  "Keep it short, warm and local, and add our phone number, 01584 000000, at the end.";

/**
 * Pastes `text` into `box` as the browser does: its value set, then an `input` event, which React
 * reads as a change. user-event's `paste` set the value without React seeing it here, so the box
 * showed the brief while the panel had nothing to send.
 */
function pasteInto(box: HTMLTextAreaElement, text: string) {
  const value = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  value?.set?.call(box, text);
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

/** The panel, its conversation, the message box and the box's usual height, as drawn. */
async function shownBox(canvasElement: HTMLElement) {
  const box = canvasElement.querySelector<HTMLTextAreaElement>(
    'textarea[aria-label="Message the assistant"]',
  );
  const log = canvasElement.querySelector<HTMLElement>(
    '[role="log"][aria-label="Conversation with the assistant"]',
  );
  // The conversation's scroller: the log's parent, which the box takes its height from.
  const conversation = log?.parentElement;
  const panel = conversation?.parentElement;
  if (box === null || conversation == null || panel == null) {
    throw new Error("the panel isn't drawn with its conversation and its box");
  }
  // Its usual height: three lines, its padding and its border, as `rows={3}` drew it before #2648.
  const style = getComputedStyle(box);
  const usual =
    3 * Number.parseFloat(style.lineHeight) +
    Number.parseFloat(style.paddingTop) +
    Number.parseFloat(style.paddingBottom) +
    Number.parseFloat(style.borderTopWidth) +
    Number.parseFloat(style.borderBottomWidth);
  return { box, conversation, panel, usual };
}

/** A conversation with a reply, the box empty; then the box with `typed` in it. */
const typed = (text: string | undefined, height: number): Story => ({
  ...story({}, "Say we open on Saturdays", {}, height),
  play: async ({ canvas, canvasElement, userEvent }) => {
    // The reply drawn whole, its review card last.
    await canvas.findByRole("button", { name: "Keep" });
    const { box, conversation, panel, usual } = await shownBox(canvasElement);
    // Scrolled to its foot, as it is after a reply, the conversation keeps it as the box grows.
    const fromFoot = () =>
      conversation.scrollHeight - conversation.scrollTop - conversation.clientHeight;
    await waitFor(() => {
      conversation.scrollTop = conversation.scrollHeight;
      // Said at once, as the browser would by the next frame, so the paste can't come first.
      conversation.dispatchEvent(new Event("scroll"));
      expect(fromFoot()).toBeLessThanOrEqual(1);
    });
    await expect(box.getBoundingClientRect().height).toBeCloseTo(usual, 0);
    if (text === undefined) return;
    await userEvent.click(box);
    // Pasted, as a brief would be: typed letter by letter, it takes the play seconds.
    pasteInto(box, text);
    // The panel has it: Send is on.
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "Send" })).not.toHaveAttribute(
        "aria-disabled",
        "true",
      ),
    );
    const limit = Math.max(usual, panel.clientHeight / 3);
    if (text.length < 40) {
      await expect(box.getBoundingClientRect().height).toBeCloseTo(usual, 0);
    } else {
      // Taller than its three lines, up to a third of the panel, past which it scrolls.
      await waitFor(() => expect(box.offsetHeight).toBeGreaterThan(usual + 1));
      await expect(box.offsetHeight).toBeLessThanOrEqual(Math.ceil(limit));
      await expect(box.scrollHeight).toBeGreaterThan(box.clientHeight);
    }
    // The panel fits its slot and never scrolls; the conversation gives up the height, at its foot.
    await expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
    await expect(conversation.clientHeight).toBeGreaterThanOrEqual(60);
    await waitFor(() => expect(fromFoot()).toBeLessThanOrEqual(1));
  },
});

/** The box empty, after a reply, in the panel at 960 × 600: its usual three lines. */
export const MessageEmpty: Story = typed(undefined, SMALLEST + FRAME);

/** One line typed: the box keeps its usual height. */
export const MessageOneLine: Story = typed("And on Sundays, from 9am", SMALLEST + FRAME);

/** A brief pasted at 960 × 600: the box grows to a third of the panel and scrolls inside itself. */
export const MessageLong: Story = typed(BRIEF, SMALLEST + FRAME);

/** The same brief at 1366 × 768: a taller panel, so a taller box. */
export const MessageLongLargerWindow: Story = typed(BRIEF, LARGER + FRAME);

/** The brief sent with Enter: the box is back to its usual height. */
export const MessageLongSent: Story = {
  ...story({}, "Say we open on Saturdays", {}, SMALLEST + FRAME),
  play: async ({ canvas, canvasElement, userEvent }) => {
    // The reply finished, its review card last: sent now, the brief isn't held for after it.
    await canvas.findByRole("button", { name: "Keep" });
    const { box, usual } = await shownBox(canvasElement);
    await userEvent.click(box);
    pasteInto(box, BRIEF);
    await waitFor(() => expect(box.offsetHeight).toBeGreaterThan(usual + 1));
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(box.value).toBe(""));
    await waitFor(() => expect(box.getBoundingClientRect().height).toBeCloseTo(usual, 0));
  },
};
