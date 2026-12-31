import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WindowContext } from "../editor/areas.js";
import { AssistantSettingsRequest } from "../editor/window-services.js";
import { setFailureLog } from "../log.js";
import { createDialogRequest } from "../shell/dialog-request.js";
import { fakePreloadApi } from "../testing/preload.js";
import { assistantPanelArea } from "./area.js";

const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("@webforge/editor-ui", async (original) => ({
  ...(await original<typeof import("@webforge/editor-ui")>()),
  toast,
}));
vi.mock("../storage/index.js", () => ({ siteSession: () => "opening-1" }));
// The panel, as the area sets it up: what it's given is what this tests.
const panel = vi.hoisted(() => ({
  openCredits: undefined as (() => void) | undefined,
  openSettings: undefined as (() => void) | undefined,
}));
vi.mock("./register-assistant-panel.js", () => ({
  registerAssistantPanel: (options: { openCredits: () => void; openSettings: () => void }) => {
    panel.openCredits = options.openCredits;
    panel.openSettings = options.openSettings;
    return { remove: () => undefined, tryExample: () => undefined };
  },
}));
vi.mock("./register-assistant-settings.js", () => ({
  registerAssistantSettings: () => () => undefined,
}));
vi.mock("./register-assistant-examples.js", () => ({
  registerAssistantExamples: () => ({ open: () => undefined, remove: () => undefined }),
}));

afterEach(() => {
  setFailureLog(undefined);
  vi.clearAllMocks();
});

/** The area registered over `openGuide`, and the credits opener it gives the panel. */
function openCreditsWith(openGuide: () => Promise<boolean>) {
  const api = fakePreloadApi({ app: { openGuide } });
  assistantPanelArea.register({ api, use: () => ({}) } as unknown as WindowContext);
  const open = panel.openCredits;
  if (open === undefined) throw new Error("no panel");
  return { open, api };
}

it("opens the assistant's settings from the panel with what the draft opens them with (#3181)", () => {
  const request = createDialogRequest();
  const use = (service: unknown) => (service === AssistantSettingsRequest ? request : {});
  assistantPanelArea.register({ api: fakePreloadApi(), use } as unknown as WindowContext);
  panel.openSettings?.();
  expect(request.current()).not.toBeNull();
});

describe("the assistant's Add Credit (#2077)", () => {
  it("opens OpenRouter's page for credit, and says nothing", async () => {
    const failures = vi.fn(async () => null);
    setFailureLog(failures);
    const { open, api } = openCreditsWith(vi.fn(async () => true));
    open();
    await vi.waitFor(() => expect(api.app.openGuide).toHaveBeenCalledWith("openRouterCredits"));
    expect(failures).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says so when the page didn't open, or opening it failed, and logs each", async () => {
    const failures = vi.fn(async (_context: string, _code: string) => null);
    setFailureLog(failures);
    openCreditsWith(async () => false).open();
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(t("assistant.error.action.creditsFailed")),
    );
    openCreditsWith(() => Promise.reject(new Error("IPC down"))).open();
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
    expect(failures.mock.calls).toEqual([
      ["assistant.credits", "AnsweredFalse not-opened"],
      ["assistant.credits", "Error"],
    ]);
  });
});
