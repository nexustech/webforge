import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentId } from "@webforge/model";
import type { ReactNode } from "react";
import { vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { registerAssistantPanel } from "../assistant/register-assistant-panel.js";
import type { EditorSession } from "../editor/editor-session.js";
import { createFakeAssistant, type FakeAssistantOptions } from "./fake-assistant.js";
import { sessionWith } from "./fixtures.js";

/** The panel on a site, its component drawn as the window would. */
export function shown(
  options: FakeAssistantOptions = {},
  before: (api: ReturnType<typeof createFakeAssistant>) => void = () => undefined,
  session: EditorSession = sessionWith(),
) {
  const api = createFakeAssistant({ delayMs: 0, ...options });
  before(api);
  const send = vi.spyOn(api, "send");
  const untrustedComponents = createStore<ReadonlySet<ComponentId>>(() => new Set());
  const reviewComponent = vi.fn<(id: ComponentId) => void>();
  const openSettings = vi.fn<() => void>();
  const openCredits = vi.fn<() => void>();
  const openExamples = vi.fn<() => void>();
  const show = vi.fn<(id: string) => void>();
  let Panel: () => ReactNode = () => null;
  const { remove, tryExample } = registerAssistantPanel({
    panels: {
      register: (panel) => {
        Panel = panel.component as () => ReactNode;
        return () => undefined;
      },
      show,
    },
    session,
    api,
    untrustedComponents,
    reviewComponent,
    sessionId: "site-1",
    openSettings,
    openCredits,
    openExamples,
  });
  const view = render(<Panel />);
  return {
    api,
    /** The panel drawn again, as switching back to its tab does: unmounted, then mounted anew. */
    showAgain: () => {
      view.unmount();
      render(<Panel />);
    },
    send,
    session,
    untrustedComponents,
    reviewComponent,
    openSettings,
    openCredits,
    openExamples,
    show,
    remove,
    tryExample,
    user: userEvent.setup({ delay: null }),
  };
}
