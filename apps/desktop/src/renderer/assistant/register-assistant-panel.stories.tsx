import type { Meta, StoryObj } from "@storybook/react-vite";
import { expectWithinHeight, takingClicks } from "@webforge/editor-ui/stories";
import type { ComponentId, StoredComponent } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { configure, expect, getConfig, screen, waitFor, within } from "storybook/test";
import { createStore } from "zustand/vanilla";
import type { EditorSession } from "../editor/editor-session.js";
import {
  createFakeAssistant,
  earlierTurn,
  FAKE_STATUS,
  type FakeAssistantOptions,
  type FakeReply,
  NEWER_VERSION_STATUS,
  serverStatus,
} from "../testing/fake-assistant.js";
import { LONGEST_COMPONENT_NAME } from "../testing/fixtures.js";
import { scrolledTo } from "../testing/scrolled-to.js";
import { panelStory } from "../testing/stories.js";
import { atFoot } from "./keep-foot.js";
import { registerAssistantPanel } from "./register-assistant-panel.js";

// The assistant's panel (6.9c, UX-28) on 6.9a's stand-in for main: what it shows off, on a site not
// asked yet, and with a reply that changed the site.

/**
 * Time enough for the panel to be drawn and a whole reply to be written, on a busy machine: about
 * 2 s on an idle one.
 */
const WRITTEN = 30_000;

const meta = {
  title: "Panels/Assistant",
  // Every wait below, the ones that say nothing too: a second, their default, was too short for a
  // reply on a busy machine (#2912).
  beforeEach: () => {
    const { asyncUtilTimeout } = getConfig();
    configure({ asyncUtilTimeout: WRITTEN });
    return () => configure({ asyncUtilTimeout });
  },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** The stand-in the story on show was drawn with, for a play that sends what main would. */
let drawnWith: ReturnType<typeof createFakeAssistant> | undefined;

/**
 * One of the site's own components on the home page, its code not kept: as the reply left it, with
 * its step's `component`.
 */
const withNewCode = (session: EditorSession) => {
  const card = testComponent("pricecard0000000", { label: "Price card", place: "section" });
  session.history.run("AI (Assistant): Changed “Price card”", (site) => {
    site.components[card.id] = card;
    site.pages[site.homePageId]?.doc.content.push({ type: card.type, props: { id: "card" } });
  });
  return [card];
};

/** Three the reply made, on no page, one with the longest name. */
const withThreeMade = (session: EditorSession) => {
  const made = ["Price card", "Opening times", LONGEST_COMPONENT_NAME].map((label, at) =>
    testComponent(`made00000000000${at}`, { label, place: "section" }),
  );
  for (const component of made) {
    session.history.run("AI (Assistant): Added one", (site) => {
      site.components[component.id] = component;
    });
    session.writtenCode.add({ component, losing: [], by: { app: "Assistant" } });
  }
  return made;
};

/** The panel on the stand-in, with `message` sent first when given, its reply with `more`. */
const story = (
  options: FakeAssistantOptions,
  message?: string,
  more: Partial<FakeReply> = {},
  height?: number,
  /** Changes the site as the reply's steps did, for its own components. */
  changed?: (session: EditorSession) => readonly StoredComponent[],
  width?: number,
): Story =>
  panelStory(
    (panels, session) => {
      // The reply's change, in the site's Undo History, so its card can undo it.
      session.history.run("AI (Assistant): Edited Hero text", (site) => {
        site.settings.general.name = "Rosie's Bakery";
      });
      const cards = changed?.(session) ?? [];
      const entryId = session.history.entries().at(-1)?.id ?? "";
      const api = createFakeAssistant({
        delayMs: 0,
        reply: {
          text: "I've rewritten the Hero's heading to say you open on Saturdays.",
          steps:
            cards.length === 0
              ? [
                  {
                    entryId,
                    label: "AI (Assistant): Edited Hero text",
                    target: { pageId: "home" },
                  },
                ]
              : cards.map((card) => ({
                  entryId,
                  label: `AI (Assistant): Changed “${card.descriptor.label}”`,
                  component: card.type,
                })),
          costUsd: 0.12,
          ...more,
        },
        ...options,
      });
      drawnWith = api;
      if (message !== undefined) void api.send("story", message, {});
      return registerAssistantPanel({
        panels,
        session,
        api,
        untrustedComponents: createStore<ReadonlySet<ComponentId>>(
          () => new Set(cards.map(({ id }) => id)),
        ),
        reviewComponent: () => undefined,
        sessionId: "story",
        openSettings: () => undefined,
        openCredits: () => undefined,
        openExamples: () => undefined,
      }).remove;
    },
    { ...(height === undefined ? {} : { height }), ...(width === undefined ? {} : { width }) },
  );

/** Not set up yet: Settings turns it on. */
export const Off: Story = story({
  status: { ...FAKE_STATUS, enabled: false, consentVersion: null },
});

/** A provider only a newer version knows was chosen (6.37a): Settings chooses another. */
export const NewerVersionProvider: Story = story({ status: NEWER_VERSION_STATUS });

/**
 * Asked again for a new provider, and Turn On couldn't be done (#2754): the question gives way to
 * the line above the panel's button, which asks it again, in the app's smallest window.
 */
export const TurnOnFailed: Story = {
  ...story({ status: serverStatus("ai.example.org"), settingsFail: true }),
  tags: ["short-window"],
  play: async ({ canvas, userEvent }) => {
    // The consent's own button: the panel's is behind it.
    const consent = await screen.findByRole("dialog", { name: "Turn On the Assistant?" });
    await userEvent.click(
      await takingClicks(within(consent).findByRole("button", { name: "Turn On" })),
    );
    expect((await canvas.findByRole("alert")).textContent).toMatch(/couldn't turn the assistant/);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(canvas.getByRole("button", { name: "Turn On" })).toBeVisible();
  },
};

/** Asked again, as the assistant now reads and writes the site's own code (#2171). */
export const AskedAgainForCode: Story = {
  ...story({ status: { ...FAKE_STATUS, enabled: false, consentVersion: 1 } }),
  tags: ["short-window"],
  play: async () => {
    const consent = await screen.findByRole("dialog", { name: "Turn On the Assistant?" });
    // Once it has faded in.
    await waitFor(() =>
      expect(within(consent).getByText(/the code of sections and elements/)).toBeVisible(),
    );
  },
};

/** The same, once its question is closed: what's new is said over the panel's Turn On. */
export const AskedAgainForCodeClosed: Story = {
  ...story({ status: { ...FAKE_STATUS, enabled: false, consentVersion: 1 } }),
  play: async ({ canvas, userEvent }) => {
    const consent = await screen.findByRole("dialog", { name: "Turn On the Assistant?" });
    await userEvent.click(
      await takingClicks(within(consent).findByRole("button", { name: "Cancel" })),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(canvas.getByText(/can now read and write the code/)).toBeVisible();
  },
};

/** A reply that changed a section made for the site (#2169): its new code is still to keep. */
export const NewCodeToKeep: Story = {
  ...story(
    {},
    "Make the price card's border thicker",
    { text: "The price card has a thicker border now, once you keep its new code." },
    undefined,
    withNewCode,
  ),
  play: async ({ canvas }) => {
    expect(await canvas.findByText(/Keep the new code in “Price card”/)).toBeVisible();
  },
};

/** A reply that made three sections (#2170): each can be looked at, and kept or discarded. */
export const MadeToReview: Story = {
  ...story(
    {},
    "Make me a price card and our opening times",
    { text: "I've made them. Look at each, and keep the ones you like." },
    undefined,
    withThreeMade,
  ),
  play: async ({ canvas }) => {
    expect(await canvas.findByRole("button", { name: "Review “Price card”…" })).toBeVisible();
    expect(canvas.getAllByRole("button", { name: /^Review “/ })).toHaveLength(3);
  },
};

/** The first time on a site: its own yes first. */
export const SiteNotAsked: Story = story({ siteConsent: { asked: false, allowed: false } });

/**
 * The site's yes couldn't be kept (#2749): said in the question, which stays to answer again, in
 * the app's smallest window.
 */
export const SiteAnswerFailed: Story = {
  ...story({ siteConsent: { asked: false, allowed: false }, fails: ["setSiteConsent"] }),
  tags: ["short-window"],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Use on This Site" }));
    expect((await canvas.findByRole("alert")).textContent).toMatch(/couldn't keep your answer/);
    expect(canvas.getByRole("button", { name: "Use on This Site" })).toBeVisible();
  },
};

/**
 * Stop Using on This Site couldn't be kept (#2749): said under the panel's controls, which stay
 * where they were; the conversation moves down by its line, no more.
 */
export const StopUsingFailed: Story = {
  // A conversation from before, so Stop Using isn't off while a reply is under way.
  ...story({
    fails: ["setSiteConsent"],
    conversation: [
      earlierTurn(
        "Say we open on Saturdays",
        "I've rewritten the Hero's heading to say you open on Saturdays.",
      ),
    ],
  }),
  tags: ["short-window"],
  play: async ({ canvas, userEvent }) => {
    const stop = await canvas.findByRole("button", { name: "Stop Using on This Site" });
    // The conversation: the panel's scrolling region, reached by keyboard.
    const conversation = canvas.getByText("Say we open on Saturdays").closest('[tabindex="0"]');
    expect(conversation).not.toBeNull();
    const conversationTop = () => conversation?.getBoundingClientRect().top;
    const before = { stop: stop.getBoundingClientRect().top, conversation: conversationTop() };

    await userEvent.click(stop);
    const alert = await canvas.findByRole("alert");
    expect(alert.textContent).toMatch(/still in use here/);
    expect(stop.getBoundingClientRect().top).toBe(before.stop);
    const line = alert.parentElement?.getBoundingClientRect().height ?? 0;
    expect((conversationTop() ?? 0) - (before.conversation ?? 0)).toBeCloseTo(line, 0);
  },
};

/**
 * What the panel opens with couldn't be read (#3085): said in place of Loading…, with Try Again,
 * which fails again here and has the focus back, in the app's smallest window.
 */
export const CouldNotOpen: Story = {
  ...story({ fails: ["conversation"] }),
  tags: ["short-window"],
  play: async ({ canvas, userEvent }) => {
    const said = await canvas.findByRole("alert");
    expect(said.textContent).toMatch(/couldn't open the assistant for this site/);
    await userEvent.click(await takingClicks(canvas.findByRole("button", { name: "Try Again" })));
    await waitFor(() => expect(canvas.getByRole("alert")).not.toBe(said));
    await waitFor(() => expect(canvas.getByRole("button", { name: "Try Again" })).toHaveFocus());
  },
};

/** New Conversation couldn't be made (#3085): said under the controls, the conversation kept. */
export const NewConversationFailed: Story = {
  ...story({
    fails: ["newConversation"],
    conversation: [
      earlierTurn(
        "Say we open on Saturdays",
        "I've rewritten the Hero's heading to say you open on Saturdays.",
      ),
    ],
  }),
  tags: ["short-window"],
  play: async ({ canvas, userEvent }) => {
    const start = await canvas.findByRole("button", { name: "New Conversation" });
    const top = start.getBoundingClientRect().top;
    await userEvent.click(start);
    expect((await canvas.findByRole("alert")).textContent).toMatch(/couldn't start a new/);
    expect(canvas.getByText("Say we open on Saturdays")).toBeVisible();
    expect(start.getBoundingClientRect().top).toBe(top);
  },
};

/** A reply that asks a question, whose Stop and answers don't reach main. */
const askingStory = story({ fails: ["stop", "answer"] }, undefined, {
  question: { question: "Which look would you like?", answers: ["Calm and light", "Bold"] },
});

/** Stop didn't reach main (#3085): said above the box, and Stop stays to press again. */
export const StopFailed: Story = {
  ...askingStory,
  tags: ["short-window"],
  play: async (context) => {
    const { canvas, userEvent } = context;
    await sentFromBox(context, "Make it look better");
    await userEvent.click(await canvas.findByRole("button", { name: "Stop" }));
    expect((await canvas.findByRole("alert")).textContent).toMatch(/couldn't stop this reply/);
    expect(canvas.getByRole("button", { name: "Stop" })).toBeVisible();
  },
};

/** An answer didn't reach main (#3085): said above the box, the note and the answers still there. */
export const AnswerFailed: Story = {
  ...askingStory,
  tags: ["short-window"],
  play: async (context) => {
    const { canvas, userEvent } = context;
    await sentFromBox(context, "Make it look better");
    await userEvent.type(await canvas.findByRole("textbox", { name: /Add a note/ }), "Our logo");
    await userEvent.click(canvas.getByRole("button", { name: "Bold" }));
    expect((await canvas.findByRole("alert")).textContent).toMatch(/couldn't send your answer/);
    expect(canvas.getByRole("textbox", { name: /Add a note/ })).toHaveValue("Our logo");
    expect(canvas.getByRole("button", { name: "Bold" })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  },
};

/** An answer came as the reply ended (#3085): said above the box, the note still there to copy. */
export const AnswerTooLate: Story = {
  ...story({ endsAsAnswered: true }, undefined, {
    question: { question: "Which look would you like?", answers: ["Calm and light", "Bold"] },
  }),
  tags: ["short-window"],
  play: async (context) => {
    const { canvas, userEvent } = context;
    await sentFromBox(context, "Make it look better");
    await userEvent.type(await canvas.findByRole("textbox", { name: /Add a note/ }), "Our logo");
    await userEvent.click(canvas.getByRole("button", { name: "Bold" }));
    expect((await canvas.findByRole("alert")).textContent).toMatch(/isn't waiting for this answer/);
    expect(canvas.getByText("Our logo")).toBeVisible();
  },
};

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
function shownBox(canvasElement: HTMLElement) {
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
  /** The box's height as drawn, to the fraction of a pixel. */
  const height = () => box.getBoundingClientRect().height;
  return { box, conversation, panel, usual, height };
}

/** What a story's play is given. */
type PlayContext = Parameters<NonNullable<Story["play"]>>[0];

/** Pastes `message` into the box and sends it with Enter; returns the panel as {@link shownBox}. */
async function sentFromBox({ canvas, canvasElement, userEvent }: PlayContext, message: string) {
  const box = await canvas.findByRole("textbox", { name: "Message the assistant" });
  if (!(box instanceof HTMLTextAreaElement)) throw new Error("the message box isn't drawn");
  await userEvent.click(box);
  pasteInto(box, message);
  await userEvent.keyboard("{Enter}");
  await canvas.findByRole("log", { name: "Conversation with the assistant" });
  return shownBox(canvasElement);
}

/**
 * A conversation with a reply in the panel `slot` px tall (#2648), the box empty; then the box with
 * `text` in it, growing past its three lines when `grows`.
 */
const typed = (slot: number, text?: string, grows = false): Story => ({
  ...story({}, "Say we open on Saturdays", {}, slot + FRAME),
  play: async ({ canvas, canvasElement, userEvent }) => {
    // The reply drawn whole, its review card last.
    await canvas.findByRole("button", { name: "Keep" });
    const { box, conversation, panel, usual, height } = shownBox(canvasElement);
    // Scrolled to its foot, as the person leaves it after reading the reply, the conversation
    // keeps it as the box grows.
    await waitFor(() => {
      scrolledTo(conversation, conversation.scrollHeight);
      expect(atFoot(conversation)).toBe(true);
    });
    await expect(height()).toBeCloseTo(usual, 0);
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
    if (grows) {
      // Taller than its three lines, up to a third of the panel, past which it scrolls.
      await waitFor(() => expect(height()).toBeGreaterThan(usual + 1));
      await expect(height()).toBeLessThanOrEqual(
        Math.ceil(Math.max(usual, panel.clientHeight / 3)),
      );
      await expect(box.scrollHeight).toBeGreaterThan(box.clientHeight);
    } else {
      await expect(height()).toBeCloseTo(usual, 0);
    }
    // The panel fits its slot and never scrolls; the conversation gives up the height, at its foot.
    await expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
    await expect(conversation.clientHeight).toBeGreaterThanOrEqual(60);
    await waitFor(() => expect(atFoot(conversation)).toBe(true));
  },
});

/** The box empty, after a reply, in the panel at 960 × 600: its usual three lines. */
export const MessageEmpty: Story = typed(SMALLEST);

/** One line typed: the box keeps its usual height. */
export const MessageOneLine: Story = typed(SMALLEST, "And on Sundays, from 9am");

/** A brief pasted at 960 × 600: the box grows to a third of the panel and scrolls inside itself. */
export const MessageLong: Story = typed(SMALLEST, BRIEF, true);

/** The same brief at 1366 × 768: a taller panel, so a taller box. */
export const MessageLongLargerWindow: Story = typed(LARGER, BRIEF, true);

/** The brief sent with Enter: the box is back to its usual height. */
export const MessageLongSent: Story = {
  ...MessageLong,
  play: async (context) => {
    await MessageLong.play?.(context);
    const { box, usual, height } = shownBox(context.canvasElement);
    await context.userEvent.keyboard("{Enter}");
    await waitFor(() => expect(box.value).toBe(""));
    await waitFor(() => expect(height()).toBeCloseTo(usual, 0));
  },
};

/** Pastes `text` into `box` and holds it to send after the reply; returns the button that did. */
async function holdOne({ canvas, userEvent }: PlayContext, box: HTMLTextAreaElement, text: string) {
  pasteInto(box, text);
  const sendAfter = await canvas.findByRole("button", { name: "Send After This Reply" });
  await waitFor(() => expect(sendAfter).not.toHaveAttribute("aria-disabled", "true"));
  await userEvent.click(sendAfter);
  return sendAfter;
}

/**
 * A brief waiting to send while the reply runs, and another pasted into the box, at 960 × 600: the
 * tightest the panel gets. The box keeps to its three lines, the waiting message gives way, both
 * scroll inside themselves, and the panel doesn't scroll, so Send After This Reply stays in view.
 */
export const MessageLongWhileOneWaits: Story = {
  ...story({ delayMs: 1_000_000 }, undefined, {}, SMALLEST + FRAME),
  play: async (context) => {
    const { canvas } = context;
    const { box, panel, usual, height } = await sentFromBox(context, "Say we open on Saturdays");
    const sendAfter = await holdOne(context, box, BRIEF);
    const waiting = await canvas.findByRole("region", { name: "Message waiting to send" });
    await waitFor(() => expect(box.value).toBe(""));
    pasteInto(box, BRIEF);
    await waitFor(() => expect(sendAfter).not.toHaveAttribute("aria-disabled", "true"));
    // Both scroll inside themselves; the box keeps to its three lines.
    const text = waiting.querySelector("p:nth-of-type(2)");
    if (text === null) throw new Error("the waiting message's text isn't drawn");
    await expect(text.scrollHeight).toBeGreaterThan(text.clientHeight);
    await expect(box.scrollHeight).toBeGreaterThan(box.clientHeight);
    await expect(height()).toBeCloseTo(usual, 0);
    // The panel doesn't scroll, and Send After This Reply is inside it.
    await expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
    await expect(sendAfter.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      panel.getBoundingClientRect().bottom,
    );
  },
};

/**
 * Stop fails while a brief waits to send, in the panel `slot` px tall (#3085): its line comes in
 * above the waiting message, the box has `lines`, the panel doesn't scroll, the waiting message
 * keeps its buttons inside it, and Stop stays in view.
 */
const stopFailedWhileOneWaits = (slot: number, lines: 1 | 3): Story => ({
  ...story({ delayMs: 1_000_000, fails: ["stop"] }, undefined, {}, slot + FRAME),
  play: async (context) => {
    const { canvas, userEvent } = context;
    const { box, panel, usual, height } = await sentFromBox(context, "Say we open on Saturdays");
    await holdOne(context, box, BRIEF);
    const waiting = await canvas.findByRole("region", { name: "Message waiting to send" });
    const stop = canvas.getByRole("button", { name: "Stop" });
    await userEvent.click(stop);
    await canvas.findByRole("alert");
    const line = Number.parseFloat(getComputedStyle(box).lineHeight);
    await expect(height()).toBeCloseTo(usual - (3 - lines) * line, 0);
    await expect(waiting.scrollHeight).toBeLessThanOrEqual(waiting.clientHeight);
    await expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
    await expect(stop.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      panel.getBoundingClientRect().bottom,
    );
  },
});

/** At 960 × 600 there's room for both only with one line for the box. */
export const StopFailedWhileOneWaits: Story = stopFailedWhileOneWaits(SMALLEST, 1);

/** At 1366 × 768 the box keeps its three lines, so what's being typed can still be read. */
export const StopFailedWhileOneWaitsLargerWindow: Story = stopFailedWhileOneWaits(LARGER, 3);

/**
 * Sends a message, holds `text` to send after its reply, and ends the reply with changes waiting to
 * be applied or discarded; returns the panel as {@link shownBox}.
 */
async function heldWhileOneWaits(context: PlayContext, text: string) {
  const { canvas } = context;
  const shown = await sentFromBox(context, "Say we open on Saturdays");
  await holdOne(context, shown.box, text);
  const [replying] = (await drawnWith?.conversation("story")) ?? [];
  if (replying === undefined) throw new Error("no reply is under way");
  drawnWith?.emit({
    session: "story",
    type: "reply-done",
    replyId: replying.replyId,
    stop: "end",
    costUsd: 0.12,
    month: { spentUsd: 1.2, limitUsd: 10 },
    steps: [],
    links: [],
    held: [{ label: "AI (Assistant): Edited Hero text" }],
  });
  await canvas.findByText(/^Sends after you apply or discard/);
  return shown;
}

/**
 * New Conversation fails while a brief waits for a reply's changes to be applied, in the panel
 * `slot` px tall (#3085): two lines come in under the controls, the box has one line, the panel
 * doesn't scroll, the waiting message keeps its buttons inside it, and Send stays in view.
 */
const newConversationFailedWhileOneWaits = (slot: number): Story => ({
  ...story({ delayMs: 1_000_000, fails: ["newConversation"] }, undefined, {}, slot + FRAME),
  play: async (context) => {
    const { canvas, userEvent } = context;
    const { box, panel, usual, height } = await heldWhileOneWaits(context, BRIEF);
    await userEvent.click(canvas.getByRole("button", { name: "New Conversation" }));
    await canvas.findByRole("alert");
    const line = Number.parseFloat(getComputedStyle(box).lineHeight);
    await expect(height()).toBeCloseTo(usual - 2 * line, 0);
    const waiting = canvas.getByRole("region", { name: "Message waiting to send" });
    await expect(waiting.scrollHeight).toBeLessThanOrEqual(waiting.clientHeight);
    await expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
    await expect(
      canvas.getByRole("button", { name: "Send" }).getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(panel.getBoundingClientRect().bottom);
  },
});

/** At 960 × 600 there's room for both only with one line for the box. */
export const NewConversationFailedWhileOneWaits: Story =
  newConversationFailedWhileOneWaits(SMALLEST);

/** A little taller, as in a window 620 px high, there's still not room for three. */
export const NewConversationFailedWhileOneWaitsTallerPanel: Story =
  newConversationFailedWhileOneWaits(325);

// A reply's changes wait to be applied while a message waits for them (#3134), in the column at its
// default width: 300 px, its edges included.
const COLUMN = 300;
/** A panel between the two sizes measured: just over the height where a waiting message is one row. */
const BETWEEN = 355;

/** What the person pressed that couldn't be done, its line over or under the conversation. */
type Failure = "Stop Using on This Site" | "Send";

/**
 * `text` waits for a reply's changes, in the panel `slot` px tall, with `failure` said if given:
 * Apply Changes and Discard are in view where the conversation is left, its list is there to scroll
 * to, Remove, Edit and Send are in view too, and the panel doesn't scroll.
 */
const changesWait = (
  slot: number,
  text: string,
  failure?: Failure,
  column: number = COLUMN,
): Story => ({
  ...story(
    {
      delayMs: 1_000_000,
      ...(failure === "Stop Using on This Site" ? { fails: ["setSiteConsent"] } : {}),
    },
    undefined,
    {},
    slot + FRAME,
    undefined,
    column,
  ),
  play: async (context) => {
    const { canvas, userEvent } = context;
    const { box, panel, conversation, usual, height } = await heldWhileOneWaits(context, text);
    await expect(panel.clientHeight).toBe(slot);
    await expect(panel.clientWidth).toBe(column - 2);
    if (failure === "Send") {
      if (drawnWith === undefined) throw new Error("the panel isn't drawn");
      drawnWith.send = async () => ({ status: "limit-reached" });
      pasteInto(box, "And on Sundays");
      const send = canvas.getByRole("button", { name: "Send" });
      await waitFor(() => expect(send).not.toHaveAttribute("aria-disabled", "true"));
    }
    if (failure !== undefined) {
      await userEvent.click(canvas.getByRole("button", { name: failure }));
      await canvas.findByRole("alert");
    }
    const inView = (name: string, around: HTMLElement) =>
      expectWithinHeight(canvas.getByRole("button", { name }), around);
    await waitFor(() => {
      inView("Apply Changes", conversation);
      inView("Discard", conversation);
    });
    const waiting = canvas.getByRole("region", { name: "Message waiting to send" });
    inView("Send", panel);
    // In a column dragged narrower there isn't room for it all: the waiting message scrolls.
    if (column === COLUMN) {
      inView("Remove", waiting);
      inView("Edit", waiting);
      await expect(waiting.scrollHeight).toBeLessThanOrEqual(waiting.clientHeight);
    }
    const words = waiting.querySelector<HTMLElement>("[tabindex='0']");
    if (words === null) throw new Error("the waiting message's text isn't there");
    if (slot === SMALLEST || (slot === BETWEEN && failure !== undefined)) {
      await expect(words).not.toBeVisible();
    } else {
      // A line of its text at most: the room it gives up is the conversation's.
      await expect(words).toBeVisible();
      const line = Number.parseFloat(getComputedStyle(words).lineHeight);
      await expect(words.clientHeight).toBeLessThanOrEqual(Math.ceil(line));
    }
    await expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
    // One line for the box in a short panel; the rest of the room is the conversation's.
    const line = Number.parseFloat(getComputedStyle(box).lineHeight);
    await expect(height()).toBeCloseTo(slot === SMALLEST ? usual - 2 * line : usual, 0);
    // The card's list is above its buttons, and can be scrolled to.
    conversation.scrollTop = 0;
    await expect(conversation.scrollTop).toBe(0);
    await expect(conversation.scrollHeight).toBeGreaterThan(conversation.clientHeight);
    scrolledTo(conversation, conversation.scrollHeight);
  },
});

/** At 960 × 600 the waiting message is one row: its heading, Remove and Edit. */
export const ChangesWait: Story = changesWait(SMALLEST, "And on Sundays, from 9am");
export const ChangesWaitLong: Story = changesWait(SMALLEST, BRIEF);
export const ChangesWaitStopUsingFailed: Story = changesWait(
  SMALLEST,
  "And on Sundays, from 9am",
  "Stop Using on This Site",
);
export const ChangesWaitLongStopUsingFailed: Story = changesWait(
  SMALLEST,
  BRIEF,
  "Stop Using on This Site",
);
export const ChangesWaitLongRefused: Story = changesWait(SMALLEST, BRIEF, "Send");

/** The column dragged to 250 px: Apply Changes and Send keep their place. */
export const ChangesWaitNarrowColumn: Story = changesWait(
  SMALLEST,
  BRIEF,
  "Stop Using on This Site",
  252,
);

/**
 * Between the two sizes, as in a maximised window at 1366 × 768, a line of it shows, and not beside
 * something that couldn't be done, where it wouldn't fit.
 */
export const ChangesWaitLongBetween: Story = changesWait(BETWEEN, BRIEF);
export const ChangesWaitLongStopUsingFailedBetween: Story = changesWait(
  BETWEEN,
  BRIEF,
  "Stop Using on This Site",
);
export const ChangesWaitLongRefusedBetween: Story = changesWait(BETWEEN, BRIEF, "Send");

/** At 1366 × 768 a line of it shows, which scrolls. */
export const ChangesWaitLargerWindow: Story = changesWait(LARGER, "And on Sundays, from 9am");
export const ChangesWaitLongLargerWindow: Story = changesWait(LARGER, BRIEF);
export const ChangesWaitStopUsingFailedLargerWindow: Story = changesWait(
  LARGER,
  "And on Sundays, from 9am",
  "Stop Using on This Site",
);
export const ChangesWaitLongStopUsingFailedLargerWindow: Story = changesWait(
  LARGER,
  BRIEF,
  "Stop Using on This Site",
);
export const ChangesWaitLongRefusedLargerWindow: Story = changesWait(LARGER, BRIEF, "Send");

// A reply followed while the person is at the conversation's end (#2663), and left alone once they
// scroll up. The fake writes it a word every 20 ms, so it runs well past the conversation at
// 960 × 600 while the play watches.
const LONG_REPLY = [
  "I've rewritten the Hero's heading to say you open on Saturdays, and moved your opening hours " +
    "into the text under it, so visitors see them as soon as the page opens.",
  "Your Saturday market stall now has a line of its own, with the market's name and where to " +
    "find you. I kept the wording short and warm, as the rest of the page is, and left your " +
    "phone number where it was, at the end.",
  "If you'd like the hours on the Contact page too, I can add them there in the same words, so " +
    "the two pages always agree. I can also make the welcome text a little friendlier, or add a " +
    "photo of the shop beside it.",
  "Have a look at the Home page in the preview, and tell me anything you'd like changed. Undo " +
    "These Changes, below, puts the page back as it was before this reply.",
].join("\n\n");

/** The panel at 960 × 600, its reply long and written slowly enough to watch. */
const following = story({ delayMs: 20 }, undefined, { text: LONG_REPLY }, SMALLEST + FRAME);

/**
 * Sends a message from the box; returns the conversation and the box once the reply has written
 * enough to run past the conversation's foot.
 */
async function sentAndRunning(context: PlayContext) {
  const shown = await sentFromBox(context, "Say we open on Saturdays");
  const { conversation } = shown;
  await waitFor(() =>
    expect(conversation.scrollHeight).toBeGreaterThan(conversation.clientHeight + 40),
  );
  return shown;
}

/**
 * Waits for the conversation to hold more than it did, as the reply writes on: each check is made
 * once React has drawn a delta, and so once the conversation has followed it, never after a sleep.
 */
async function grown(conversation: HTMLElement) {
  const before = conversation.scrollHeight;
  await waitFor(() => expect(conversation.scrollHeight).toBeGreaterThan(before));
}

/**
 * A long reply written while the person is at the conversation's end, at 960 × 600: the
 * conversation follows it, as it's written, as the person types in the box, and as its review card
 * arrives; the panel doesn't scroll.
 */
export const ReplyFollowed: Story = {
  ...following,
  play: async (context) => {
    const { canvas, userEvent } = context;
    const { box, conversation, panel } = await sentAndRunning(context);
    await expect(atFoot(conversation)).toBe(true);
    await grown(conversation);
    await expect(atFoot(conversation)).toBe(true);
    // Typed while the reply runs: the box keeps it, and its focus, and the conversation follows on.
    // Pasted: user-event's typing isn't seen by React here while the reply draws (see pasteInto).
    await userEvent.click(box);
    pasteInto(box, "Thanks");
    await grown(conversation);
    await expect(atFoot(conversation)).toBe(true);
    await expect(box.value).toBe("Thanks");
    await expect(box).toHaveFocus();
    // Its review card, the action's result, last: still at the end, and the panel never scrolled.
    await canvas.findByRole("button", { name: "Keep" });
    await waitFor(() => expect(atFoot(conversation)).toBe(true));
    await expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
    await expect(box.value).toBe("Thanks");
  },
};

/**
 * The same reply, the person scrolled up to read their message once it has started, at 960 × 600:
 * the conversation stays where they left it as the reply writes on.
 */
export const ReplyScrolledUp: Story = {
  ...following,
  play: async (context) => {
    const { conversation, panel } = await sentAndRunning(context);
    scrolledTo(conversation, 0);
    await grown(conversation);
    await expect(conversation.scrollTop).toBe(0);
    await context.canvas.findByRole("button", { name: "Keep" });
    await expect(conversation.scrollTop).toBe(0);
    await expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
  },
};

/**
 * The panel drawn on a long conversation it held from before, as its tab switched back to or the
 * site's window reopened draws it, at 960 × 600 (#2663): it starts at the conversation's end, and
 * follows the next reply to its review card.
 */
export const ConversationShownAgain: Story = {
  ...story(
    { delayMs: 20, conversation: [earlierTurn("Say we open on Saturdays", LONG_REPLY)] },
    undefined,
    {},
    SMALLEST + FRAME,
  ),
  play: async (context) => {
    const { canvas, canvasElement } = context;
    await canvas.findByRole("log", { name: "Conversation with the assistant" });
    const { conversation, panel } = shownBox(canvasElement);
    await expect(conversation.scrollHeight).toBeGreaterThan(conversation.clientHeight + 100);
    await expect(atFoot(conversation)).toBe(true);
    await sentFromBox(context, "And on Sundays, from 9am");
    await canvas.findByRole("button", { name: "Keep" });
    await waitFor(() => expect(atFoot(conversation)).toBe(true));
    await expect(panel.scrollHeight).toBeLessThanOrEqual(panel.clientHeight);
  },
};
