import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { vi } from "vitest";
import type { EditorSession } from "../editor/editor-session.js";
import { createFakeAssistant, type FakeAssistantOptions } from "../testing/fake-assistant.js";
import { sessionWith } from "../testing/fixtures.js";
import { registerAssistantPanel } from "./register-assistant-panel.js";

/** The panel on a site, its component drawn as the window would. */
export function shown(
  options: FakeAssistantOptions = {},
  before: (api: ReturnType<typeof createFakeAssistant>) => void = () => undefined,
  session: EditorSession = sessionWith(),
) {
  const api = createFakeAssistant({ delayMs: 0, ...options });
  before(api);
  const send = vi.spyOn(api, "send");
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
    openSettings,
    openCredits,
    openExamples,
    show,
    remove,
    tryExample,
    user: userEvent.setup({ delay: null }),
  };
}
