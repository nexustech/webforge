import type { ComponentId, SiteDoc, StoredComponent } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { vi } from "vitest";
import type { ComponentsApi, DraftDrawn } from "../../shared/ipc/components.js";
import { starterSite } from "../../shared/starter-site.js";
import { DEFAULT_ITEM_CONTEXT } from "../add/index.js";
import { createComponentReview } from "../component-review/component-review.js";
import type { DraftPreviewSource } from "../component-review/draft-previews.js";
import { createCodeTrust } from "../editor/code-trust.js";
import type { EditorSession } from "../editor/editor-session.js";
import { preferencesForTest, sessionWith } from "./fixtures.js";

const SESSION = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";

/** Price card, as the assistant made it. */
export const CARD: StoredComponent = {
  ...testComponent("card000000000000", { label: "Price card", place: "section" }),
  source: "the card's code",
};

/** What main answers for one that's drawn, with nothing to say of it. */
export const DRAWN: DraftDrawn = {
  drawing: { status: "drawn", html: "<p>Large tin</p>" },
  warnings: [],
};

/** Previews without a CSS compiler, for a dialog. */
export const draftPreviewsForTest: DraftPreviewSource = {
  theme: () => starterSite().theme,
  compileCss: async () => ({ status: "compiled", css: "", bodyClass: "" }),
  context: () => DEFAULT_ITEM_CONTEXT,
};

/** Has an AI write `component` in `session`'s site, as its command does: the site, then the note. */
export function writeByAi(
  session: EditorSession,
  component: StoredComponent,
  {
    losing = [],
    app = "Assistant",
    appId,
  }: {
    readonly losing?: readonly string[];
    readonly app?: string;
    readonly appId?: string;
  } = {},
) {
  const before = session.history.document.getState().components[component.id];
  session.edit("props", "AI: wrote it", (draft) => {
    draft.components[component.id] = component;
  });
  session.writtenCode.add({
    component,
    before,
    losing,
    by: { app, ...(appId === undefined ? {} : { appId }) },
  });
}

/** The review, over a site whose {@link CARD} the assistant made and a record of what's trusted. */
export function reviewForTest(
  calls: Partial<Pick<ComponentsApi, "drawDraft" | "cancelCheck">> = {},
  site: SiteDoc = starterSite(),
  trusted: Iterable<string> = [],
  mode: "design" | "content" = "design",
) {
  const preferences = preferencesForTest({ mode });
  const session = sessionWith(site);
  writeByAi(session, CARD);
  const kept = new Set(trusted);
  const trust = createCodeTrust({
    api: {
      untrusted: async (_session, pieces) => ({
        status: "checked",
        untrusted: pieces.flatMap(({ text }, at) => (kept.has(text) ? [] : [at])),
      }),
      trust: async (_session, pieces) => {
        for (const { text } of pieces) kept.add(text);
        return { status: "trusted" };
      },
    },
    session,
    sessionId: () => SESSION,
    review: () => undefined,
    notify: () => undefined,
  });
  vi.spyOn(trust, "trustSource");
  const api = {
    drawDraft: vi.fn<ComponentsApi["drawDraft"]>(calls.drawDraft ?? (async () => DRAWN)),
    cancelCheck: vi.fn<ComponentsApi["cancelCheck"]>(calls.cancelCheck ?? (async () => null)),
  };
  const remove = vi.fn(async (id: ComponentId) => {
    session.edit("props", "Deleted", (draft) => {
      delete draft.components[id];
    });
  });
  const controller = createComponentReview({
    api,
    session,
    sessionId: () => SESSION,
    trust,
    remove,
    isLayoutLocked: () => preferences.getState().mode !== "design",
  });
  const open = () => trust.confirmComponent(CARD.id);
  const state = () => controller.state.getState();
  const own = () => session.history.document.getState().components[CARD.id];
  return {
    session,
    preferences,
    controller,
    trust,
    api,
    remove,
    kept,
    open,
    state,
    own,
    id: CARD.id,
  };
}
