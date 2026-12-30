import { AI_APP_INSTRUCTIONS, SITE_VOICE_GUIDANCE, VOICE_GUIDANCE } from "@webforge/commands";
import { describe, expect, it } from "vitest";
import type { DraftRequest } from "../../shared/ipc/assistant.js";
import { buildSitePrompt } from "../ai-apps/mcp-prompts.js";
import { ASK_TOOL_DEFINITION } from "./assistant-question.js";
import { draftOpening } from "./drafts.js";
import { openingOf } from "./reply-rules.js";

/**
 * Which of the app's prompts are told how a site's words should sound (NV-2, #3110), each by name,
 * so an AI that writes copy can't be left out unseen. Written by hand, never from `drafts.ts`'s own
 * table: a changed answer there fails here. A prompt that goes through neither `openingOf` nor
 * `draftOpening` has to be added.
 */

const page = { title: "Home", text: "Bread." };
const rewrite = (how: Extract<DraftRequest, { kind: "rewrite" }>["how"]): DraftRequest => ({
  kind: "rewrite",
  how,
  text: "Open 9 to 5.",
});

/** Every draft: a kind or a rewrite with no line here doesn't compile. */
const DRAFTS: Record<
  Exclude<DraftRequest["kind"], "rewrite"> | Extract<DraftRequest, { kind: "rewrite" }>["how"],
  { readonly request: DraftRequest; readonly told: boolean }
> = {
  friendlier: { request: rewrite("friendlier"), told: true },
  shorter: { request: rewrite("shorter"), told: true },
  // It changes nothing but mistakes.
  grammar: { request: rewrite("grammar"), told: false },
  description: {
    request: { kind: "description", language: "en-GB", site: "Rise", page },
    told: true,
  },
  // It describes an image.
  alt: {
    request: { kind: "alt", language: "en-GB", fileName: "loaf.jpg", page: "Home", nearby: "" },
    told: false,
  },
  business: {
    request: {
      kind: "business",
      language: "en-GB",
      business: { name: "Rise", type: "bakery", about: "Sourdough." },
      texts: [{ role: "Hero heading", sample: "Fresh coffee" }],
    },
    told: true,
  },
};

const LANGUAGE_LINE = "Write in the site's language";

describe("who is told how a site's words should sound (NV-2, #3110)", () => {
  it.each(Object.entries(DRAFTS))("a draft: %s", (_name, { request, told }) => {
    const { system } = draftOpening(request);
    expect(system.includes(VOICE_GUIDANCE)).toBe(told);
    // On lines of its own, so no sentence runs into its heading or its last point.
    expect(system.includes(`\n${VOICE_GUIDANCE}\n`)).toBe(told);
    // A draft names its language itself, or keeps the text's.
    expect(system).not.toContain(LANGUAGE_LINE);
  });

  it("the assistant, on lines of its own, with the site's language", () => {
    const { system } = openingOf({ earlier: [], message: "Write my home page", selection: {} });
    expect(system).toContain(`\n${SITE_VOICE_GUIDANCE}\n`);
    expect(SITE_VOICE_GUIDANCE).toContain(LANGUAGE_LINE);
  });

  it("the assistant's question tool allows asking a new site's language, which it can read", () => {
    // Its rule against asking what the site says would otherwise refuse the voice text's question.
    expect(ASK_TOOL_DEFINITION.function.description).toMatch(
      /never for something you can read from the site \(except the language, while the site still has its template's words\)/,
    );
  });

  it("AI apps, on connecting and in the prompt that builds a site", () => {
    const [message] = buildSitePrompt("A bakery").messages;
    const prompt = message?.content.type === "text" ? message.content.text : "";
    for (const text of [AI_APP_INSTRUCTIONS, prompt]) {
      expect(text).toContain(`\n${SITE_VOICE_GUIDANCE}\n`);
    }
  });
});
