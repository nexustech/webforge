// @vitest-environment happy-dom

import { act, cleanup, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BriefOutcome, SiteBrief } from "../../shared/ipc/ai.js";
import type { TemplateSummary } from "../../shared/ipc/templates.js";
import { createSettingsRegistry } from "../editor/settings-registry.js";
import { COMMAND_IDS, type CommandId } from "../shell/command-ids.js";
import { createCommandRegistry } from "../shell/commands.js";
import { createWindowDialogs, WindowDialogs } from "../shell/window-dialogs.js";
import { FAKE_STATUS } from "../testing/fake-assistant.js";
import { preferencesForTest } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { endSiteOpening } from "./open-site.js";
import { createRecentList } from "./recent-list.js";
import { registerSiteCommands } from "./register-site-commands.js";

vi.mock("../log.js", () => ({ reportFailure: vi.fn() }));

afterEach(() => {
  cleanup();
  endSiteOpening();
});

const trades: TemplateSummary = {
  id: "trades",
  category: "trades",
  example: false,
  pages: 1,
  pageList: [{ id: "home", title: "Home", home: true }],
  theme: "workshop",
  thumbnail: null,
};

const brief: SiteBrief = {
  businessType: "trades",
  businessKind: "AutoRepair",
  name: "Rapidfix Vehicle Repair",
  whatYouDo: "Servicing, MOTs and repairs",
  phone: "01234 567890",
};

/** A promise and what settles it, for an answer a test holds. */
function held<T>() {
  let settle: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}

/**
 * The site commands with their dialogs drawn, main's template list and the assistant's status
 * answered by `list` and `status` (each call's own answer), and an AI app's brief to hand them:
 * what it was answered, in order.
 */
function setUp({
  list = () => Promise.resolve([trades]),
  status = () => Promise.resolve({ ...FAKE_STATUS, enabled: false }),
}: {
  list?: () => Promise<TemplateSummary[]>;
  status?: () => Promise<typeof FAKE_STATUS>;
} = {}) {
  const registry = createCommandRegistry();
  const windowDialogs = createWindowDialogs();
  const project = {
    create: vi.fn(),
    open: vi.fn(),
    openZip: vi.fn(),
    listRecent: vi.fn(async () => []),
    openRecent: vi.fn(),
    clearRecent: vi.fn(async () => null),
  };
  let opener:
    | ((brief: SiteBrief, answer: (outcome: BriefOutcome) => Promise<void>) => void)
    | undefined;
  const answers: BriefOutcome[] = [];
  registerSiteCommands({
    api: fakePreloadApi({
      project,
      templates: { list: vi.fn(list) },
      assistant: { status: vi.fn(status) },
      ai: {
        onBrief: (open) => {
          opener = open;
          return () => undefined;
        },
      },
    }),
    commands: registry,
    windowDialogs,
    info: { name: "Webforge", version: "1.0.0" },
    siteOpen: true,
    preferences: preferencesForTest(),
    settings: createSettingsRegistry(),
    recentSites: createRecentList(project, t("site.start.listUnreadable")),
    startOver: vi.fn(),
  });
  render(
    <TooltipProvider>
      <WindowDialogs registry={windowDialogs} />
    </TooltipProvider>,
  );
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  return {
    registry,
    answers,
    settle,
    hand: async () => {
      opener?.(brief, async (outcome) => {
        answers.push(outcome);
      });
      await settle();
    },
    run: async (id: CommandId) => {
      registry.run(id);
      await settle();
    },
  };
}

/** The dialog's title, if one is open. */
const dialogTitle = () =>
  screen.queryByRole("dialog")?.querySelector("h2")?.textContent?.trim() ?? null;

/** Whether the dialog shows the brief's answers: its phone number, on the step it opens on. */
const showsBrief = () =>
  [...document.querySelectorAll("input")].some((input) => input.value === brief.phone);

describe("New Site and the quick start's late answers (#2581)", () => {
  it("answers busy to a brief that comes while Start a Site is reading, then opens it empty", async () => {
    const status = held<typeof FAKE_STATUS>();
    const { answers, hand, run, settle } = setUp({ status: () => status.promise });

    await run(COMMAND_IDS.quickStart);
    await hand();
    expect(answers).toEqual(["busy"]);

    status.settle({ ...FAKE_STATUS, enabled: false });
    await settle();
    expect(dialogTitle()).toBe(t("quickStart.title"));
    expect(showsBrief()).toBe(false);
  });

  it("answers busy to a brief whose templates a command overtook, though its dialog has closed", async () => {
    const briefs = held<TemplateSummary[]>();
    let calls = 0;
    const { answers, hand, run, settle } = setUp({
      list: () => {
        calls += 1;
        return calls === 1 ? briefs.promise : Promise.resolve([trades]);
      },
    });

    await hand();
    await run(COMMAND_IDS.quickStart);
    expect(dialogTitle()).toBe(t("quickStart.title"));
    await act(async () => screen.getByRole("button", { name: t("quickStart.cancel") }).click());
    await settle();

    briefs.settle([trades]);
    await settle();
    expect(answers).toEqual(["busy"]);
    expect(dialogTitle()).toBeNull();
  });

  it("shows the later command's dialog: the earlier one's late answer replaces nothing", async () => {
    const first = held<TemplateSummary[]>();
    let calls = 0;
    const { run, settle } = setUp({
      list: () => {
        calls += 1;
        return calls === 1 ? first.promise : Promise.resolve([trades]);
      },
    });

    await run(COMMAND_IDS.newSite);
    await run(COMMAND_IDS.quickStart);
    expect(dialogTitle()).toBe(t("quickStart.title"));

    first.settle([trades]);
    await settle();
    expect(dialogTitle()).toBe(t("quickStart.title"));
  });

  it("tells a brief shown that it came to nothing when a command's dialog replaces it", async () => {
    const { answers, hand, run } = setUp();

    await hand();
    expect(showsBrief()).toBe(true);
    // An AI app can run the commands too, while the person checks its brief.
    await run(COMMAND_IDS.newSite);

    expect(answers).toEqual(["declined"]);
    expect(dialogTitle()).toBe(t("newSite.title"));
  });
});
