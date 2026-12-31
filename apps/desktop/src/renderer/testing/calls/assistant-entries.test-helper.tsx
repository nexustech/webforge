import { render } from "@testing-library/react";
import type { TextRewriter } from "@webforge/engine";
import { siteLibrary } from "@webforge/site-components";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { vi } from "vitest";
import type { ConversationTurn } from "../../../shared/ipc/assistant.js";
import { starterSite } from "../../../shared/starter-site.js";
import { AssistantSettingsDialog } from "../../assistant/AssistantSettingsDialog.js";
import { RewriteHost } from "../../assistant/RewriteHost.js";
import { createEditorSession } from "../../editor/editor-session.js";
import { shown } from "../assistant-panel.test-helper.js";
import {
  createFakeAssistant,
  earlierTurn,
  FAKE_MODEL,
  type FakeAssistantOptions,
} from "../fake-assistant.js";
import {
  button,
  type CallEntry,
  click,
  control,
  link,
  quiet,
  settle,
  twice,
  type,
} from "./call-judge.test-helper.js";

// The assistant's calls (#3100, #3085): one entry for each place that shows what one of them does.
// How long a call takes is checked where it waits for the network or for the assistant.

type Draw = CallEntry["draw"];

/** The assistant's panel, on a site. */
const panel =
  (options: FakeAssistantOptions = {}): Draw =>
  (give) => {
    const { session } = shown(options, give);
    return { site: () => session.history.document.getState() };
  };

const OPENING = {};

/** Assistant Settings, open. */
const settings =
  (options: FakeAssistantOptions = {}): Draw =>
  (give) => {
    const api = createFakeAssistant({ delayMs: 0, ...options });
    give(api);
    render(<AssistantSettingsDialog opened={OPENING} onOpenChange={() => undefined} api={api} />);
    return undefined;
  };

/** Rewrite's dialog, and what the toolbar's Rewrite menu does: here, a button. */
const rewriting =
  (options: FakeAssistantOptions = {}): Draw =>
  (give) => {
    const session = createEditorSession(() => siteLibrary, starterSite());
    const engine = createFakeEngine();
    const api = createFakeAssistant({ delayMs: 0, ...options });
    give(api);
    const rewrite = () => {
      const rewriter = vi.mocked(engine.setTextRewriter).mock.calls.at(-1)?.[0] as TextRewriter;
      void rewriter({
        how: "shorter",
        text: "We are open every single day.",
        losesFormatting: () => false,
        at: { nodeId: "text-1", field: "text" },
      });
    };
    render(
      <>
        <button type="button" onClick={rewrite}>
          Rewrite
        </button>
        <RewriteHost
          session={session}
          engine={engine}
          api={api}
          sessionId="1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5"
          copyText={async () => null}
        />
      </>,
    );
    return { site: () => session.history.document.getState() };
  };

const SIGNED_OUT: FakeAssistantOptions = {
  status: { provider: { kind: "openrouter", signedIn: false } },
  signInWaits: true,
};

const KEY_CHECK = {
  noStop: "Main gives up after 30 seconds: it then says so, and the key is still in its field",
};

const NOT_ASKED = { asked: false, allowed: false };

const BOX = "Message the assistant";

/** A reply whose changes wait for Apply Changes. */
const HOLDING: ConversationTurn = {
  ...earlierTurn("Say we open on Saturdays", "I'd change the Hero's heading."),
  held: [{ label: "AI (Assistant): Edited Hero text" }],
};

const TALKED: FakeAssistantOptions = {
  conversation: [earlierTurn("Hi", "See [our hours](https://bakery.example/hours).")],
};

const ASKING: FakeAssistantOptions = {
  reply: { question: { question: "Which look?", answers: ["Calm", "Bold"] } },
};

/** Sends a message whose reply asks a question, and so is still under way. */
const askedSomething = async () => {
  await type(BOX, "Make it look better");
  await click(button("Send"));
  await settle(200);
};

const TURN = earlierTurn("Hi", "Hello.");

const SAME_CHOICE = twice("It chooses the same again, which changes nothing");

const SAME_ANSWER = twice("It gives main the same answer again, which changes nothing");

export const assistantEntries = {
  status: [{ name: "Assistant Settings, as it opens", draw: settings() }],
  setEnabled: [
    {
      name: "Turn On, in Assistant Settings",
      draw: settings({ status: { enabled: false, consentVersion: null } }),
      before: () => click(button("Turn On…")),
      press: () => button("Turn On"),
    },
    {
      name: "Turn Off, in Assistant Settings",
      draw: settings(),
      press: () => button("Turn Off"),
      excused: [twice("It's safe to ask again: off stays off, and its key stays deleted")],
    },
    {
      name: "Turn On, in the panel",
      draw: panel({ status: { enabled: false } }),
      before: () => click(button("Turn On")),
      press: () => button("Turn On", true),
      excused: [twice("It's safe to ask again: on stays on, for the same provider")],
    },
  ],
  deleteKeysLeft: [
    {
      name: "Delete Key, in Assistant Settings",
      draw: settings({ status: { enabled: false, keyNotDeleted: true } }),
      press: () => button("Delete Key"),
    },
  ],
  update: [
    {
      name: "Set Limit, in Assistant Settings",
      draw: settings(),
      before: () => type("Limit in US dollars", "20"),
      press: () => button("Set Limit"),
      typedMeanwhile: { field: "Limit in US dollars", text: "35" },
      excused: [twice("It sets the same limit again, which changes nothing")],
    },
    {
      name: "Where requests go, in Assistant Settings",
      draw: settings(),
      press: () => control("Ollama on this computer"),
    },
    {
      name: "The model that answers, in Assistant Settings",
      draw: settings({ models: [FAKE_MODEL, { ...FAKE_MODEL, id: "example/other" }] }),
      press: () => control("The model that answers"),
      picks: "example/other",
      excused: [SAME_CHOICE],
    },
    {
      name: "Review changes before they're made, in Assistant Settings",
      draw: settings(),
      press: () => control("Review changes before they're made"),
      excused: [SAME_CHOICE],
    },
    {
      name: "Allow models that may keep requests, in Assistant Settings",
      draw: settings(),
      before: () => click(control("Allow models that may keep requests")),
      press: () => button("Allow Them"),
    },
  ],
  signIn: [
    {
      name: "Sign In with OpenRouter…, in Assistant Settings",
      // Answered at once: the judge holds it, and says when it's still waiting.
      draw: settings({ status: { provider: { kind: "openrouter", signedIn: false } } }),
      press: () => button("Sign In with OpenRouter…"),
      long: { stoppedBy: () => button("Cancel") },
    },
  ],
  finishSignIn: [
    {
      name: "Sign In with a code, in Assistant Settings",
      draw: settings(SIGNED_OUT),
      before: async () => {
        await click(button("Sign In with a Code…"));
        await type("The code OpenRouter shows", "sample-code");
      },
      press: () => button("Sign In"),
      long: { stoppedBy: () => button("Cancel") },
    },
  ],
  cancelSignIn: [
    {
      name: "Cancel while signing in, in Assistant Settings",
      draw: settings(SIGNED_OUT),
      before: () => click(button("Sign In with OpenRouter…")),
      press: () => button("Cancel"),
      excused: [
        twice("It cancels the same sign-in, which changes nothing"),
        quiet("The sign-in it ends says that it was cancelled"),
      ],
    },
  ],
  setKey: [
    {
      name: "Save Key for OpenRouter, in Assistant Settings",
      draw: settings({ status: { provider: { kind: "openrouter", signedIn: false } } }),
      before: () => type("An OpenRouter key, instead of signing in", "sample-key"),
      press: () => button("Save Key"),
      typedMeanwhile: { field: "An OpenRouter key, instead of signing in", text: "another-key" },
      long: KEY_CHECK,
    },
    {
      name: "Save Key for another server, in Assistant Settings",
      draw: settings({
        status: {
          provider: {
            kind: "server",
            baseUrl: "https://ai.example.org/v1",
            hasKey: false,
            onLocalNetwork: false,
          },
        },
      }),
      before: () => type("Key for this server, if it needs one", "sample-key"),
      press: () => button("Save Key"),
      long: KEY_CHECK,
    },
  ],
  models: [
    {
      name: "The list of models, in Assistant Settings",
      draw: settings(),
      long: { noStop: "Nothing waits for it: another provider can be chosen meanwhile" },
    },
  ],
  siteConsent: [{ name: "The assistant's panel, as it opens", draw: panel() }],
  setSiteConsent: [
    {
      name: "Use on This Site, in the panel",
      draw: panel({ siteConsent: NOT_ASKED }),
      press: () => button("Use on This Site"),
      excused: [SAME_ANSWER],
    },
    {
      name: "Use on This Site, in Rewrite's dialog",
      draw: rewriting({ siteConsent: NOT_ASKED }),
      before: async () => {
        await click(button("Rewrite"));
        await settle(200);
      },
      press: () => button("Use on This Site"),
      excused: [SAME_ANSWER],
    },
  ],
  send: [
    {
      name: "Send, in the panel",
      draw: panel(),
      before: () => type(BOX, "Make it warmer"),
      press: () => button("Send"),
      typedMeanwhile: { field: BOX, text: "And shorter" },
    },
    {
      name: "A suggestion of what to ask next, in the panel",
      draw: panel({ conversation: [{ ...TURN, suggestions: ["Add our hours"] }] }),
      press: () => button("Ask “Add our hours”"),
    },
    {
      name: "Try Again under a reply that failed, in the panel",
      draw: panel({ conversation: [{ ...TURN, state: "failed", error: "offline" }] }),
      press: () => button("Try Again"),
    },
  ],
  draft: [
    {
      name: "Rewrite, from the toolbar",
      draw: rewriting(),
      press: () => button("Rewrite"),
      long: { stoppedBy: () => button("Cancel") },
      excused: [twice("The first is cancelled, and only the second's text shows")],
    },
  ],
  stop: [
    {
      name: "Stop, in the panel",
      draw: panel(ASKING),
      before: askedSomething,
      press: () => button("Stop"),
      excused: [
        twice("It stops the same reply, which changes nothing"),
        quiet("The reply it ends says that it was stopped"),
      ],
    },
  ],
  newConversation: [
    {
      name: "New Conversation, in the panel",
      draw: panel(TALKED),
      press: () => button("New Conversation"),
      excused: [twice("It starts the same new conversation")],
    },
  ],
  openLink: [
    {
      name: "A link in a reply, in the panel",
      draw: panel(TALKED),
      press: () => link("our hours(https://bakery.example/hours)"),
      excused: [twice("The browser opens the page twice, as any link pressed twice does")],
    },
  ],
  applyHeld: [
    {
      name: "Apply Changes, in the panel",
      draw: panel({ conversation: [HOLDING] }),
      press: () => button("Apply Changes"),
      long: { noStop: "Each change is made whole: stopping between them would leave half of them" },
      excused: [
        {
          when: "answers nothing-held",
          what: "nothing to press to go on",
          why: "It says to ask again, which the message box is there for",
        },
      ],
    },
  ],
  answer: [
    {
      name: "Send as Your Answer, in the panel",
      draw: panel(ASKING),
      before: async () => {
        await askedSomething();
        await type("Add a note (optional)", "Keep the logo");
        await type(BOX, "Something calmer");
      },
      press: () => button("Send as Your Answer"),
    },
    {
      name: "An answer offered, in the panel",
      draw: panel(ASKING),
      before: async () => {
        await askedSomething();
        await type("Add a note (optional)", "Keep the logo");
      },
      press: () => button("Bold"),
    },
  ],
  discardHeld: [
    {
      name: "Discard, in the panel",
      draw: panel({ conversation: [HOLDING] }),
      press: () => button("Discard"),
      excused: [twice("It discards the same changes, which changes nothing")],
    },
  ],
  conversation: [{ name: "The assistant's panel, as it opens", draw: panel() }],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
