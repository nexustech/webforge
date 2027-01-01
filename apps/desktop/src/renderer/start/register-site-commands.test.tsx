// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LOADING_DELAY_MS, TooltipProvider, toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { BriefOutcome, SiteBrief } from "../../shared/ipc/ai.js";
import type { ProjectApi, ProjectResult } from "../../shared/ipc/project.js";
import type { TemplateSummary } from "../../shared/ipc/templates.js";
import type { EditorUsage } from "../../shared/usage.js";
import { createSettingsRegistry } from "../editor/settings-registry.js";
import { reportFailure } from "../log.js";
import { COMMAND_IDS, type CommandId } from "../shell/command-ids.js";
import { createCommandRegistry } from "../shell/commands.js";
import { createWindowDialogs, WindowDialogs } from "../shell/window-dialogs.js";
import { FAKE_STATUS } from "../testing/fake-assistant.js";
import { preferencesForTest } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { setUsageLog } from "../usage.js";
import { endSiteOpening } from "./open-site.js";
import { createRecentList } from "./recent-list.js";
import { registerSiteCommands } from "./register-site-commands.js";

vi.mock("../log.js", () => ({ reportFailure: vi.fn() }));

vi.spyOn(toast, "error").mockReturnValue("");

afterEach(() => {
  cleanup();
  endSiteOpening();
});

const trades: TemplateSummary = {
  id: "trades",
  category: "trades",
  example: false,
  pages: 1,
  pageList: [{ id: "home", title: "Home", home: true, staysPage: false }],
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

/**
 * The site commands with their dialogs drawn, main's template list and the assistant's status
 * answered by `list` and `status` (each call's own answer), and an AI app's brief to hand them:
 * what it was answered, in order.
 */
function setUp({
  list = () => Promise.resolve([trades]),
  status = () => Promise.resolve({ ...FAKE_STATUS, enabled: false }),
  newSiteLanguage = () => Promise.resolve("en-GB"),
  events = {},
}: {
  list?: () => Promise<TemplateSummary[]>;
  status?: () => Promise<typeof FAKE_STATUS>;
  newSiteLanguage?: () => Promise<string>;
  events?: Partial<Pick<ProjectApi, "onChosen" | "onAsking" | "onAskingUnsaved">>;
} = {}) {
  const registry = createCommandRegistry();
  const windowDialogs = createWindowDialogs();
  const startOver = vi.fn();
  const project = {
    ...events,
    create: vi.fn(),
    newSiteLanguage: vi.fn(newSiteLanguage),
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
    openSite: undefined,
    startOver,
  });
  render(
    <TooltipProvider>
      <WindowDialogs registry={windowDialogs} />
    </TooltipProvider>,
  );
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  return {
    registry,
    windowDialogs,
    project,
    startOver,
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
    const status = Promise.withResolvers<typeof FAKE_STATUS>();
    const { answers, hand, run, settle } = setUp({ status: () => status.promise });

    await run(COMMAND_IDS.quickStart);
    await hand();
    expect(answers).toEqual(["busy"]);

    status.resolve({ ...FAKE_STATUS, enabled: false });
    await settle();
    expect(dialogTitle()).toBe(t("quickStart.title"));
    expect(showsBrief()).toBe(false);
  });

  it("answers busy to a brief whose templates a command overtook, though its dialog has closed", async () => {
    const briefs = Promise.withResolvers<TemplateSummary[]>();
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

    briefs.resolve([trades]);
    await settle();
    expect(answers).toEqual(["busy"]);
    expect(dialogTitle()).toBeNull();
  });

  it("shows the later command's dialog: the earlier one's late answer replaces nothing", async () => {
    const first = Promise.withResolvers<TemplateSummary[]>();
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

    first.resolve([trades]);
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

describe("templates that couldn't be listed (#3138)", () => {
  const list = () => Promise.reject(new Error("gone"));
  const failed = () => document.body.textContent?.includes(t("newSite.templatesFailed"));

  it("is said in New Site, where Blank can still be made", async () => {
    const { run } = setUp({ list });
    await run(COMMAND_IDS.newSite);
    expect(dialogTitle()).toBe(t("newSite.title"));
    expect(failed()).toBe(true);
    expect(document.body.textContent).toContain(t("newSite.blank"));
  });

  it("is said in Start a Site, and in New Site opened from there", async () => {
    const { run, settle } = setUp({ list });
    await run(COMMAND_IDS.quickStart);
    expect(dialogTitle()).toBe(t("quickStart.title"));
    screen.getByRole("button", { name: new RegExp(`${t("quickStart.step.look")}$`) }).click();
    await settle();
    expect(failed()).toBe(true);
    screen.getByRole("button", { name: t("quickStart.chooseTemplate") }).click();
    await settle();
    expect(dialogTitle()).toBe(t("newSite.title"));
    expect(failed()).toBe(true);
  });
});

describe("the quick start's choice of language (#3150)", () => {
  const status = () => Promise.resolve({ ...FAKE_STATUS, enabled: true });
  const choice = () =>
    screen.queryByRole<HTMLSelectElement>("combobox", { name: t("quickStart.language") });

  it("starts on the language main would give a new site", async () => {
    const { run } = setUp({ status, newSiteLanguage: () => Promise.resolve("en-IE") });
    await run(COMMAND_IDS.quickStart);
    expect(choice()?.value).toBe("en-IE");
  });

  it("isn't asked when main can't say, and Start a Site opens all the same", async () => {
    const { run } = setUp({
      status,
      newSiteLanguage: () => Promise.reject(new Error("No answer")),
    });
    await run(COMMAND_IDS.quickStart);
    expect(dialogTitle()).toBe(t("quickStart.title"));
    expect(choice()).toBeNull();
    expect(reportFailure).toHaveBeenCalledWith("project.newSiteLanguage", expect.any(Error));
  });

  it("isn't asked of an AI app's brief, which the app has written in its own words", async () => {
    const { hand } = setUp({ status });
    await hand();
    expect(showsBrief()).toBe(true);
    expect(choice()).toBeNull();
  });
});

describe("a form that makes a site (#3162)", () => {
  const opened = { status: "opened", project: {} } as unknown as ProjectResult;
  const button = (name: string) => screen.getByRole("button", { name });
  const click = (element: HTMLElement) => act(async () => element.click());
  /** New Site's Create, or Start a Site's. */
  const createButton = () =>
    screen.queryByRole("button", { name: t("newSite.create") }) ?? button(t("quickStart.create"));
  const nameInput = () =>
    screen.getByRole<HTMLInputElement>("textbox", { name: t("newSite.name") });

  /** New Site or Start a Site open, with Create pressed: main's answer to come, and what it was asked. */
  async function pressCreate(id: CommandId) {
    const answers = [Promise.withResolvers<ProjectResult>()];
    const all = setUp();
    all.project.create.mockImplementation(() => answers.at(-1)?.promise);
    await all.run(id);
    if (id === COMMAND_IDS.newSite) {
      await act(async () => fireEvent.change(nameInput(), { target: { value: "Rosa's Bakery" } }));
    }
    const create = createButton();
    create.focus();
    await click(create);
    return {
      ...all,
      answer: async (result: ProjectResult) => {
        answers.at(-1)?.resolve(result);
        answers.push(Promise.withResolvers());
        await all.settle();
      },
      fail: async () => {
        answers.at(-1)?.reject(new Error("no answer"));
        answers.push(Promise.withResolvers());
        await all.settle();
      },
    };
  }

  const forms = [
    ["New Site", COMMAND_IDS.newSite, t("newSite.title")],
    ["Start a Site", COMMAND_IDS.quickStart, t("quickStart.title")],
  ] as const;

  it.each(forms)(
    "%s asks once however often it's pressed, and can't be left",
    async (_, id, title) => {
      const { project, run, startOver, answer } = await pressCreate(id);
      const create = createButton();

      await click(create);
      await act(async () => void fireEvent.submit(create.closest("form") as HTMLFormElement));
      await act(
        async () =>
          void fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" }),
      );
      await click(button(t("newSite.cancel")));
      await click(button(t("ui.close")));
      // Another command replaces nothing either.
      await run(COMMAND_IDS.newSite);
      await run(COMMAND_IDS.quickStart);

      expect(project.create).toHaveBeenCalledOnce();
      expect(dialogTitle()).toBe(title);
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(screen.getByRole("status").textContent).toBe(t("newSite.making.save"));

      await answer(opened);
      expect(startOver).toHaveBeenCalledOnce();
      // Held until the window starts over with the site.
      expect(dialogTitle()).toBe(title);
    },
  );

  it.each(forms)(
    "%s stays filled in after a cancelled Save window, ready to try again",
    async (_, id, title) => {
      const { project, answer, startOver } = await pressCreate(id);

      await answer({ status: "canceled" });

      expect(dialogTitle()).toBe(title);
      expect(screen.queryByRole("alert")).toBeNull();
      const create = createButton();
      expect(document.activeElement).toBe(create);
      if (id === COMMAND_IDS.newSite) expect(nameInput().value).toBe("Rosa's Bakery");
      await click(create);
      expect(project.create).toHaveBeenCalledTimes(2);
      expect(project.create.mock.calls[1]).toEqual(project.create.mock.calls[0]);
      await answer(opened);
      expect(startOver).toHaveBeenCalledOnce();
    },
  );

  it.each(forms)(
    "%s says beside its buttons why no site was made, and again the next time",
    async (_, id) => {
      const { answer, fail } = await pressCreate(id);

      await answer({ status: "failed", reason: "not-made" });
      expect(screen.getByRole("alert").textContent).toBe(t("site.notMade"));

      await click(createButton());
      expect(screen.queryByRole("alert")).toBeNull();
      await fail();
      expect(screen.getByRole("alert").textContent).toBe(t("site.notMade"));
    },
  );

  it("names what it's waiting for: the Save window, the unsaved question, then main", async () => {
    const events: Record<string, () => void> = {};
    const listen = (name: string) => (listener: () => void) => {
      events[name] = listener;
      return () => undefined;
    };
    const all = setUp({
      events: {
        onChosen: listen("chosen"),
        onAsking: listen("asking"),
        onAskingUnsaved: listen("unsaved"),
      },
    });
    all.project.create.mockReturnValue(new Promise(() => undefined));
    await all.run(COMMAND_IDS.quickStart);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    await click(createButton());
    const said = () => screen.getByRole("status").textContent;
    expect(said()).toBe(t("newSite.making.save"));
    // A site handed over meanwhile asks too: answered either way, the Save window is still up.
    for (const answered of ["asking", "chosen"]) {
      act(() => events["unsaved"]?.());
      expect(said()).toBe(t("newSite.making.unsaved"));
      act(() => events[answered]?.());
      expect(said()).toBe(t("newSite.making.save"));
    }
    act(() => events["chosen"]?.());
    act(() => events["unsaved"]?.());
    expect(said()).toBe(t("newSite.making.unsaved"));
    act(() => events["chosen"]?.());
    // Main's own work says nothing until it has taken a while.
    expect(said()).toBe("");
    await act(async () => void vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(said()).toBe(t("newSite.making"));
    expect(createButton().getAttribute("aria-busy")).toBe("true");
  });

  it("isn't replaced by another command, begun before Create or while its site is made", async () => {
    const lists: PromiseWithResolvers<TemplateSummary[]>[] = [];
    const list = () => {
      const listing = Promise.withResolvers<TemplateSummary[]>();
      lists.push(listing);
      return listing.promise;
    };
    const all = setUp({ list });
    const asked = Promise.withResolvers<ProjectResult>();
    all.project.create.mockReturnValue(asked.promise);
    const answerList = async () => {
      lists.at(-1)?.resolve([trades]);
      await all.settle();
    };
    await all.run(COMMAND_IDS.newSite);
    await answerList();
    // Start a Site, still reading its templates as Create is pressed here.
    await all.run(COMMAND_IDS.quickStart);
    await click(createButton());
    await answerList();
    expect(dialogTitle()).toBe(t("newSite.title"));

    // One run meanwhile isn't kept for later either.
    await all.run(COMMAND_IDS.quickStart);
    asked.resolve({ status: "canceled" });
    await all.settle();
    await answerList();
    expect(dialogTitle()).toBe(t("newSite.title"));
  });

  it("is free again after a cancel, when Create was pressed twice at once", async () => {
    const all = setUp();
    const asked = Promise.withResolvers<ProjectResult>();
    all.project.create.mockReturnValue(asked.promise);
    await all.run(COMMAND_IDS.newSite);
    const form = createButton().closest("form") as HTMLFormElement;
    // Both before the form is drawn held.
    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    asked.resolve({ status: "canceled" });
    await all.settle();
    expect(all.project.create).toHaveBeenCalledOnce();
    expect(createButton().getAttribute("aria-disabled")).not.toBe("true");
  });

  it("closes the form, and says where the site is, when the person kept working on the open one (#2751)", async () => {
    const said = vi.spyOn(toast, "success").mockReturnValue("");
    onTestFinished(() => said.mockRestore());
    const { answer } = await pressCreate(COMMAND_IDS.newSite);

    await answer({ status: "canceled", made: { fileName: "Bakery.wforge", folder: "Documents" } });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(said).toHaveBeenCalledWith(
      "Your new site is saved as “Bakery.wforge” in Documents.",
      expect.anything(),
    );
  });

  it("says a late failure in a notice when an error closed the form meanwhile", async () => {
    const { answer, windowDialogs, settle } = await pressCreate(COMMAND_IDS.newSite);
    act(() =>
      windowDialogs
        .list()
        .find(({ id }) => id === "siteCommands")
        ?.close(),
    );
    await settle();

    await answer({ status: "failed", reason: "not-made" });

    expect(toast.error).toHaveBeenCalledWith(t("site.notMade"));
  });

  it("counts Start a Site as made once it is, not at each press", async () => {
    const counted = vi.fn(async (_usage: EditorUsage) => null);
    setUsageLog(counted);
    const { answer } = await pressCreate(COMMAND_IDS.quickStart);
    // Beside the commands run, which are counted too.
    const made = () => counted.mock.calls.flat().filter(({ kind }) => kind === "quickStart");
    await answer({ status: "canceled" });
    expect(made()).toEqual([]);
    await click(createButton());
    await answer(opened);
    expect(made()).toEqual([{ kind: "quickStart", outcome: "created", step: "business" }]);
    setUsageLog(undefined);
  });

  it("answers the brief of a form an error closed only once main has answered", async () => {
    const all = setUp();
    const asked = Promise.withResolvers<ProjectResult>();
    all.project.create.mockReturnValue(asked.promise);
    await all.hand();
    await click(createButton());
    act(() =>
      all.windowDialogs
        .list()
        .find(({ id }) => id === "siteCommands")
        ?.close(),
    );
    await all.settle();
    expect(all.answers).toEqual([]);

    asked.resolve({ status: "canceled" });
    await all.settle();
    expect(all.answers).toEqual(["declined"]);
  });

  it.each([
    ["opened from it", opened],
    [
      "saved from it, and not opened (#2751)",
      { status: "canceled", made: { fileName: "Example.wforge", folder: "Documents" } },
    ],
  ] as const)(
    "tells an AI app its brief came to nothing when an example is %s",
    async (_, answer) => {
      onTestFinished(() => void toast.dismiss());
      const all = setUp({ list: async () => [{ ...trades, example: true }] });
      all.project.create.mockResolvedValue(answer);
      await all.hand();
      // From the last step, where a brief opens it, to the one with the examples.
      await click(button(t("quickStart.back")));
      await click(button(t("quickStart.back")));
      await click(button(t("quickStart.tryExample")));
      await all.settle();
      expect(all.project.create).toHaveBeenCalledOnce();
      expect(all.answers).toEqual(["declined"]);
    },
  );

  it("answers a brief only once its site is made or the person cancels", async () => {
    const all = setUp();
    all.project.create
      .mockResolvedValueOnce({ status: "canceled" })
      .mockResolvedValueOnce({ status: "failed", reason: "not-made" })
      .mockResolvedValueOnce(opened);
    await all.hand();
    for (const _ of [1, 2]) {
      await click(createButton());
      await all.settle();
      expect(all.answers).toEqual([]);
      expect(showsBrief()).toBe(true);
    }
    await click(createButton());
    await all.settle();
    expect(all.answers).toEqual(["created"]);
    expect(all.project.create.mock.lastCall?.[0]).toMatchObject({ fromBrief: true });
    expect(all.startOver).toHaveBeenCalledOnce();
  });

  it("tells an AI app its site is saved, when the person kept working on the open one (#2751)", async () => {
    onTestFinished(() => void toast.dismiss());
    const all = setUp();
    all.project.create.mockResolvedValue({
      status: "canceled",
      made: { fileName: "Bakery.wforge", folder: "Documents" },
    });
    await all.hand();
    await click(createButton());
    await all.settle();
    expect(all.answers).toEqual(["saved"]);
    expect(dialogTitle()).toBeNull();
  });
});
