// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { dialogHasChanges } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { McpStatus } from "../../shared/ipc/mcp.js";
import { AiAppsDialog } from "./AiAppsDialog.js";
import {
  ADDED_ADDRESS,
  ADDED_ID,
  ADDRESS,
  CLAUDE,
  direct,
  fakeMcp,
  statusOf,
} from "./fake-mcp.test-helper.js";
import { STATUS_EVERY_MS } from "./pairing-state.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function setUp(
  start: Partial<McpStatus> = {},
  extra: {
    readonly siteOpen?: boolean;
  } = {},
) {
  const fake = fakeMcp(start);
  const copyText = vi.fn(async () => null);
  const notify = vi.fn();
  render(
    <AiAppsDialog
      open
      mcp={fake.mcp}
      copyText={copyText}
      notify={notify}
      onClose={() => undefined}
      {...extra}
    />,
  );
  const dialog = () => within(screen.getByRole("dialog", { name: "AI Apps" }));
  return { ...fake, copyText, notify, dialog, user: userEvent.setup({ delay: null }) };
}

/** Two more ids, for apps that connect directly. */
const OTHER_ID = "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d";
const THIRD_ID = "6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d9e";

/** The row in *Your AI apps* of the app named `name`. */
const rowOf = (dialog: () => ReturnType<typeof within>, name: string) => {
  const list = within(dialog().getByRole("region", { name: "Your AI apps" }));
  const row = list
    .getAllByRole("listitem")
    .find((item) => within(item).queryByText(name, { exact: true }) !== null);
  if (row === undefined) throw new Error(`no row for ${name}`);
  return within(row);
};

/** The panel of the app just added, by its name. */
const addedPanel = (dialog: () => ReturnType<typeof within>, name: string) =>
  dialog().getByRole("region", { name: `“${name}” is added` });

/** No key anywhere in the dialog (AIA-19): no Key label, nothing named a key, no key's text. */
function expectNoKey(dialog: () => ReturnType<typeof within>) {
  expect(dialog().queryByText("Key")).toBeNull();
  expect(dialog().queryByRole("button", { name: /key/i })).toBeNull();
  const text = screen.getByRole("dialog", { name: "AI Apps" }).textContent ?? "";
  expect(text).not.toMatch(/\bkey\b/i);
  expect(text).not.toMatch(/Bearer|WEBFORGE_KEY/);
}

/** Adds an app of the kind labelled `kind` by its own name, or `name` for one with none. */
async function add(
  { dialog, user }: ReturnType<typeof setUp>,
  kind: string,
  name?: string,
): Promise<void> {
  await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
  await user.click(dialog().getByRole("radio", { name: kind }));
  if (name !== undefined) await user.type(dialog().getByRole("textbox", { name: "Name" }), name);
  await user.click(dialog().getByRole("button", { name: "Add" }));
}

describe("an app working without asking, in AI apps (UA-9)", () => {
  it("ticks and unticks an app's box for the open site, by keyboard, as main answers", async () => {
    const { mcp, dialog, user } = setUp({}, { siteOpen: true });
    const box = await waitFor(() =>
      dialog().getByRole("checkbox", { name: "Work without asking on this site: Claude" }),
    );
    expect((box as HTMLInputElement).checked).toBe(false);
    // Its visible label is the start of its name.
    expect(dialog().getByText("Work without asking on this site")).toBeTruthy();

    box.focus();
    await user.keyboard(" ");
    expect(mcp.setUnasked).toHaveBeenCalledWith(expect.any(String), CLAUDE.id, true);
    await waitFor(() => expect((box as HTMLInputElement).checked).toBe(true));

    await user.keyboard(" ");
    expect(mcp.setUnasked).toHaveBeenLastCalledWith(expect.any(String), CLAUDE.id, false);
    await waitFor(() => expect((box as HTMLInputElement).checked).toBe(false));
  });

  it("leaves the box as it was, and says so, when the tick isn't saved", async () => {
    const { mcp, notify, dialog, user } = setUp({}, { siteOpen: true });
    mcp.setUnasked.mockResolvedValueOnce({ status: "failed", reason: "unknown" });
    const box = await waitFor(() =>
      dialog().getByRole("checkbox", { name: "Work without asking on this site: Claude" }),
    );

    await user.click(box);

    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(t("aiApps.unasked.failed", { name: "Claude" })),
    );
    expect((box as HTMLInputElement).checked).toBe(false);
  });

  it("offers no such choice with no site open, as from the start screen", async () => {
    const { dialog } = setUp();
    await waitFor(() => expect(dialog().getByText("Claude")).toBeTruthy());
    expect(dialog().queryByRole("checkbox", { name: /Work without asking/ })).toBeNull();
  });
});

describe("AI apps says where what an app reads goes (#1747, UR-7)", () => {
  const SENT =
    "An app you add reads your site's content, and the code of sections and elements made for your site, to work on it, and may send what it reads to the company that makes it. It can't read Custom Code. What it reads goes from Webforge to the app on this computer, not to the makers of Webforge.";
  const PEOPLE =
    "If your site holds other people's details, such as names in testimonials, staff or contact details, an app may read them. Only add an app you trust with your site.";
  // No key (AIA-19): what any program on the computer can do while it's on.
  const ANY_PROGRAM =
    "While this is on, any program on this computer can read and change the site you have open, without being added here. While one is connected, the title bar shows it as Unlisted AI app, and Webforge asks you before each of its changes.";

  it("before any app is added, with AI apps off", async () => {
    const { dialog } = setUp({ enabled: false, address: null, apps: [] });
    await waitFor(() => expect(dialog().getByText(SENT)).toBeTruthy());
    expect(dialog().getByText(PEOPLE)).toBeTruthy();
    expect(dialog().getByText(ANY_PROGRAM)).toBeTruthy();
    // Add AI App… can't be used while it's off: the step that works now (UI rules §8.1).
    expect(
      dialog().getByText("No AI apps yet. Turn on “Let AI apps connect”, then add one."),
    ).toBeTruthy();
  });

  it("and still once an app is added", async () => {
    const { dialog } = setUp();
    await waitFor(() => expect(dialog().getByText("Claude")).toBeTruthy());
    expect(dialog().getByText(SENT)).toBeTruthy();
    expect(dialog().getByText(PEOPLE)).toBeTruthy();
    expect(dialog().getByText(ANY_PROGRAM)).toBeTruthy();
  });
});

describe("AI apps (4.9)", () => {
  it("lists each paired app with whether it's connected, and shows it connecting live", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { dialog, connect } = setUp();
    await waitFor(() => expect(dialog().getByText("Claude")).toBeTruthy());
    expect(dialog().getByText("Not connected")).toBeTruthy();

    connect(CLAUDE.id);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    });

    expect(dialog().getByText("Connected")).toBeTruthy();
  });

  it("opens again without last time's moved note, once main has forgotten it (#990)", async () => {
    const fake = fakeMcp({ moved: true });
    const dialogWith = (open: boolean) => (
      <AiAppsDialog
        open={open}
        mcp={fake.mcp}
        copyText={vi.fn(async () => null)}
        notify={vi.fn()}
        onClose={() => undefined}
      />
    );
    const { rerender } = render(dialogWith(true));
    expect(await screen.findByText(/address for AI apps has changed/)).toBeTruthy();
    fake.mcp.status.mockResolvedValue(statusOf({ apps: [] }));

    rerender(dialogWith(false));
    rerender(dialogWith(true));

    expect(screen.queryByText(/address for AI apps has changed/)).toBeNull();
  });

  it("says the apps couldn't be read, in place of there being none yet (#3165)", async () => {
    const { dialog } = setUp({ lost: true, apps: [] });
    expect((await dialog().findByRole("alert")).textContent).toBe(t("aiApps.lost"));
    expect(dialog().queryByText(t("aiApps.none"))).toBeNull();
    expect(dialog().queryByText(t("aiApps.none.off"))).toBeNull();
  });

  it("asks before Esc, or closing the window, loses an app's name of the person's own (#3244)", async () => {
    const { dialog, user } = setUp();
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    // The name offered, or none, is nothing of theirs.
    expect(dialogHasChanges()).toBe(false);
    const name = dialog().getByRole("textbox", { name: "Name" });
    await user.clear(name);
    expect(dialogHasChanges()).toBe(false);
    await user.type(name, "My laptop");
    expect(dialogHasChanges()).toBe(true);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog", { name: "Discard your changes?" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Keep Editing" }));

    await user.click(dialog().getByRole("button", { name: "Cancel" }));
    expect(dialogHasChanges()).toBe(false);
  });

  it("adds the app on Enter in its name, as Add does (#1744)", async () => {
    const { dialog, mcp, user } = setUp();
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    const name = dialog().getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "My laptop{Enter}");

    expect(mcp.add).toHaveBeenCalledWith("My laptop", "claude");
    expect(await dialog().findByRole("region", { name: "“My laptop” is added" })).toBeTruthy();
  });

  it("says an app added with a key before this version is to be set up with its own address, whatever its connection (#2653, #2665)", async () => {
    const old = { ...direct(OTHER_ID, "Windsurf"), connected: true, addedWithKey: true };
    const { dialog } = setUp({ apps: [old] });
    expect(
      await dialog().findByText(
        "Added before this version: set it up with its own address to see when it connects",
      ),
    ).toBeTruthy();
    // It connects as Unlisted AI app now: its row can't say it's connected.
    expect(dialog().queryByText("Connected")).toBeNull();
    // The address it's to be set up with, in its row.
    expect(rowOf(dialog, "Windsurf").getByText(old.address)).toBeTruthy();
  });

  it("adds Claude Desktop, with its two steps and its extension to install, and no key", async () => {
    const set = setUp();
    const { dialog, mcp, user } = set;
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    // Claude Desktop first, named so already.
    expect(
      dialog().getByRole("radio", { name: "Claude Desktop" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(dialog().getByRole("textbox", { name: "Name" })).toHaveProperty(
      "value",
      "Claude Desktop",
    );
    await user.click(dialog().getByRole("button", { name: "Add" }));

    expect(mcp.add).toHaveBeenCalledWith("Claude Desktop", "claude");
    const panel = within(
      await dialog().findByRole("region", { name: "“Claude Desktop” is added" }),
    );
    expect(panel.getAllByRole("listitem").map((step) => step.textContent)).toEqual([
      "Choose Install in Claude Desktop. Claude Desktop opens the extension.",
      "In Claude Desktop, install the extension.",
    ]);
    // The extension holds the address: none to copy in its panel, only under the switch (#1624).
    expect(panel.queryByText(ADDRESS)).toBeNull();
    expect(panel.queryByRole("button", { name: /^Copy/ })).toBeNull();
    // It checks it's Webforge it talks to: no risk to tell.
    expect(panel.queryByText(/another program on this computer could answer/)).toBeNull();
    expectNoKey(dialog);

    await user.click(panel.getByRole("button", { name: "Install in Claude Desktop" }));
    expect(mcp.install).toHaveBeenCalledWith(ADDED_ID);
    await waitFor(() =>
      expect(
        dialog()
          .getAllByRole("status")
          .some((status) =>
            /Claude Desktop is opening the extension/.test(status.textContent ?? ""),
          ),
      ).toBe(true),
    );

    mcp.install.mockResolvedValueOnce({ status: "shown" });
    await user.click(dialog().getByRole("button", { name: "Install in Claude Desktop" }));
    expect(await dialog().findByText(/Nothing opened the extension/)).toBeTruthy();

    // Removed meanwhile: adding it again is what helps, not trying again.
    mcp.install.mockResolvedValueOnce({ status: "unknown" });
    await user.click(dialog().getByRole("button", { name: "Install in Claude Desktop" }));
    expect(
      await dialog().findByText(
        "“Claude Desktop” isn't in AI apps any more. Add it again, then install its new extension.",
      ),
    ).toBeTruthy();
  });

  it("adds another app, with its own address to give it, and no key (AIA-19)", async () => {
    const set = setUp();
    const { dialog, mcp, copyText, user } = set;
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    expect(
      dialog().getByText("The app will read and change the sites you open in Webforge."),
    ).toBeTruthy();
    await user.click(dialog().getByRole("radio", { name: "Another app" }));
    expect(dialog().getByRole("textbox", { name: "Name" })).toHaveProperty("value", "");
    await user.type(dialog().getByRole("textbox", { name: "Name" }), "Cursor");
    await user.click(dialog().getByRole("button", { name: "Add" }));

    expect(mcp.add).toHaveBeenCalledWith("Cursor", "other");
    const panel = within(await dialog().findByRole("region", { name: "“Cursor” is added" }));
    // Its own address, which names it: the server's with its id after it.
    expect(ADDED_ADDRESS).toBe(`${ADDRESS}/${ADDED_ID}`);
    expect(panel.getByText(ADDED_ADDRESS)).toBeTruthy();
    expect(panel.queryByText(ADDRESS)).toBeNull();
    expect(panel.getByText(/add one at this address\. It's this app's own/)).toBeTruthy();
    // It can't check who answers at the address: the dialog says so.
    expect(panel.getByText(/another program on this computer could answer/)).toBeTruthy();
    expect(dialog().queryByRole("button", { name: "Install in Claude Desktop" })).toBeNull();
    expectNoKey(dialog);
    // Waiting for it to connect, with no time it has to do it in (#1245, AIA-19).
    expect(panel.getByRole("status").textContent).toBe("Waiting for Cursor to connect.");

    await user.click(panel.getByRole("button", { name: "Copy this app's address" }));
    expect(copyText).toHaveBeenCalledWith(ADDED_ADDRESS);
    expect(panel.getByRole("button", { name: "Copied" })).toBeTruthy();

    // Done: the setup goes; the app's row waits for it.
    await user.click(dialog().getByRole("button", { name: "Done" }));
    expect(dialog().queryByRole("region", { name: "“Cursor” is added" })).toBeNull();
    expect(dialog().getByText("Not connected yet")).toBeTruthy();
  });

  it("adds Claude Code, with two steps: the add command at its own address to copy, then start it (#1245, AIA-19)", async () => {
    const set = setUp();
    const { dialog, mcp, copyText, user } = set;
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    await user.click(dialog().getByRole("radio", { name: "Claude Code" }));
    // Its name offered in place of Claude Desktop's.
    expect(dialog().getByRole("textbox", { name: "Name" })).toHaveProperty("value", "Claude Code");
    await user.click(dialog().getByRole("button", { name: "Add" }));

    expect(mcp.add).toHaveBeenCalledWith("Claude Code", "claudeCode");
    const panel = within(await dialog().findByRole("region", { name: "“Claude Code” is added" }));
    // Its own address, as a value too (#1624).
    expect(panel.getByText(ADDED_ADDRESS)).toBeTruthy();
    const command = `claude mcp add --transport http --scope user webforge ${ADDED_ADDRESS}`;
    const steps = panel.getAllByRole("listitem");
    expect(steps.map((step) => step.textContent)).toEqual([
      expect.stringContaining("run this command in a terminal."),
      "Start Claude Code. In Claude Code, /mcp lists webforge once it's connected.",
    ]);
    // The command in the first step, the same in any shell; the second has nothing to copy.
    expect(within(steps[0] as HTMLElement).getByText(command)).toBeTruthy();
    expect(within(steps[1] as HTMLElement).queryByRole("button")).toBeNull();
    expect(panel.getByText(/another program on this computer could answer/)).toBeTruthy();
    expectNoKey(dialog);

    await user.click(panel.getByRole("button", { name: "Copy the add command" }));
    expect(copyText).toHaveBeenCalledWith(command);
  });

  it("tells what an app that doesn't check who answers risks, and not for Claude Desktop", async () => {
    for (const [kind, name, risk] of [
      ["Claude Desktop", undefined, false],
      ["Claude Code", undefined, true],
      ["VS Code (GitHub Copilot)", undefined, true],
      ["Another app", "Cursor", true],
    ] as const) {
      const set = setUp({ apps: [] });
      await add(set, kind, name);
      const panel = within(await set.dialog().findByRole("region", { name: /is added$/ }));
      expect(
        panel.queryByText(
          "While Webforge is closed, another program on this computer could answer at this address and read what the app sends. Turn this server off in the app while Webforge is closed.",
        ) !== null,
        kind,
      ).toBe(risk);
      cleanup();
    }
  });

  it("waits for a new app as long as it takes, with no time: still waiting after 6 minutes (AIA-19)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const set = setUp({ apps: [] });
    const { dialog, mcp, connect } = set;
    await add(set, "Claude Code");
    const state = () => within(addedPanel(dialog, "Claude Code")).getByRole("status");
    await waitFor(() => expect(state().textContent).toBe("Waiting for Claude Code to connect."));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6 * 60_000);
    });
    // The pairing hasn't lapsed: nothing removed it, and the panel still waits.
    expect(mcp.remove).not.toHaveBeenCalled();
    expect(state().textContent).toBe("Waiting for Claude Code to connect.");
    expect(state().getAttribute("data-state")).toBe("waiting");

    // Connected, without the dialog being closed: shown at its next look at the apps.
    connect(ADDED_ID);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    });
    expect(state().textContent).toBe("Claude Code is connected.");

    // Gone again: it has connected before.
    mcp.status.mockResolvedValue(
      statusOf({
        apps: [{ ...CLAUDE, id: ADDED_ID, name: "Claude Code", claimed: true, connected: false }],
      }),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    });
    expect(state().textContent).toBe("Claude Code has connected.");
  });

  it("says nothing of a new app's connection once AI apps no longer lists it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const set = setUp({ apps: [] });
    const { dialog, mcp } = set;
    await add(set, "Claude Code");
    await waitFor(() => expect(dialog().getByText(/Waiting for Claude Code/)).toBeTruthy());

    // Removed elsewhere, as by the address moving.
    mcp.status.mockResolvedValue(statusOf({ apps: [] }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    });
    expect(dialog().queryByText(/Waiting for Claude Code/)).toBeNull();
    expect(within(addedPanel(dialog, "Claude Code")).queryByRole("status")).toBeNull();
  });

  it("adds VS Code, with its two steps, and opens its install link (5.13)", async () => {
    const set = setUp();
    const { dialog, mcp, user } = set;
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    await user.click(dialog().getByRole("radio", { name: "VS Code (GitHub Copilot)" }));
    expect(dialog().getByRole("textbox", { name: "Name" })).toHaveProperty("value", "VS Code");
    await user.click(dialog().getByRole("button", { name: "Add" }));

    expect(mcp.add).toHaveBeenCalledWith("VS Code", "vscode");
    const panel = within(await dialog().findByRole("region", { name: "“VS Code” is added" }));
    expect(panel.getAllByRole("listitem").map((step) => step.textContent)).toEqual([
      "Choose Install in VS Code. VS Code shows Webforge's server: install it there.",
      "In VS Code, start the server, for GitHub Copilot to use.",
    ]);
    // The link holds the address: none to copy in its panel, only under the switch (#1624).
    expect(panel.queryByText(ADDRESS)).toBeNull();
    expect(panel.queryByText(ADDED_ADDRESS)).toBeNull();
    expect(panel.getByText(/another program on this computer could answer/)).toBeTruthy();
    expectNoKey(dialog);
    await user.click(panel.getByRole("button", { name: "Install in VS Code" }));
    expect(mcp.install).toHaveBeenCalledWith(ADDED_ID);
    expect(await dialog().findByText(/VS Code is opening Webforge's server/)).toBeTruthy();

    mcp.install.mockResolvedValueOnce({ status: "failed" });
    await user.click(dialog().getByRole("button", { name: "Install in VS Code" }));
    expect(await dialog().findByText(/VS Code didn't open/)).toBeTruthy();

    mcp.install.mockResolvedValueOnce({ status: "unknown" });
    await user.click(dialog().getByRole("button", { name: "Install in VS Code" }));
    expect(
      await dialog().findByText("“VS Code” isn't in AI apps any more. Add it again."),
    ).toBeTruthy();
  });

  it("holds Add and Install while main works on it, saying why, and busy after a moment (#3162)", async () => {
    const { dialog, mcp, user } = setUp();
    const waits = async (name: string, why: string) => {
      const button = dialog().getByRole("button", { name });
      await waitFor(() => expect(button.getAttribute("aria-disabled")).toBe("true"));
      const described = (button.getAttribute("aria-describedby") ?? "").split(" ");
      expect(described.map((id) => document.getElementById(id)?.textContent)).toContain(why);
      await waitFor(() => expect(button.getAttribute("aria-busy")).toBe("true"));
    };
    const added = mcp.add.getMockImplementation();
    const adding = Promise.withResolvers<void>();
    mcp.add.mockImplementationOnce(async (...args) => {
      await adding.promise;
      if (added === undefined) throw new Error("no stand-in");
      return added(...args);
    });
    mcp.install.mockReturnValueOnce(new Promise(() => undefined));

    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    await user.click(dialog().getByRole("radio", { name: "VS Code (GitHub Copilot)" }));
    await user.click(dialog().getByRole("button", { name: "Add" }));
    await waits("Add", t("aiApps.add.adding"));
    adding.resolve();

    await user.click(await dialog().findByRole("button", { name: "Install in VS Code" }));
    await waits("Install in VS Code", t("aiApps.added.installing"));
  });

  it("says why an app wasn't added, and adds nothing while AI apps is off", async () => {
    const { dialog, mcp, user } = setUp();
    mcp.add.mockResolvedValueOnce({ status: "name-taken" });
    await user.click(await dialog().findByRole("button", { name: "Add AI App…" }));
    await user.clear(dialog().getByRole("textbox", { name: "Name" }));
    await user.type(dialog().getByRole("textbox", { name: "Name" }), "Claude");
    await user.click(dialog().getByRole("button", { name: "Add" }));
    expect(
      await dialog().findByText("Another AI app has that name. Give this one another."),
    ).toBeTruthy();

    cleanup();
    const off = setUp({ enabled: false, address: null });
    const add = await off.dialog().findByRole("button", { name: "Add AI App…" });
    // Off, but reachable, saying why to the keyboard and a screen reader too (#1451).
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(add.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      "AI apps can't connect: turn on “Let AI apps connect” first.",
    );
    await off.user.click(add);
    expect(off.dialog().queryByRole("textbox", { name: "Name" })).toBeNull();
  });

  it("turns AI apps on and off at once", async () => {
    const { dialog, mcp, user } = setUp({ enabled: false, address: null });
    await user.click(await dialog().findByRole("checkbox", { name: "Let AI apps connect" }));

    expect(mcp.setEnabled).toHaveBeenCalledWith(true);
    await waitFor(() =>
      expect(
        dialog().getByRole("button", { name: "Add AI App…" }).getAttribute("aria-disabled"),
      ).toBe("false"),
    );
    // On, it has no reason to give.
    expect(
      dialog().getByRole("button", { name: "Add AI App…" }).hasAttribute("aria-describedby"),
    ).toBe(false);
  });

  it("removes an app after asking, cutting it off", async () => {
    const { dialog, mcp, user } = setUp();
    await user.click(await dialog().findByRole("button", { name: "Remove “Claude”…" }));
    const question = within(await screen.findByRole("alertdialog", { name: "Remove “Claude”?" }));
    await user.click(question.getByRole("button", { name: "Remove" }));

    expect(mcp.remove).toHaveBeenCalledWith(CLAUDE.id);
    expect(
      await dialog().findByText(/^No AI apps yet\. Add one to let it work on your site\./),
    ).toBeTruthy();
  });

  it("says when the address has moved and the apps must be added again", async () => {
    const { dialog } = setUp({ moved: true });
    expect(await dialog().findByText(/address for AI apps has changed/)).toBeTruthy();
  });
});

describe("an added app's own address, in its row (#2665)", () => {
  it("shows each app that connects directly its own address, and Claude Desktop none", async () => {
    const cursor = direct(OTHER_ID, "Cursor");
    const vsCode = direct(THIRD_ID, "VS Code");
    const { dialog } = setUp({ apps: [CLAUDE, cursor, vsCode] });

    expect(await waitFor(() => rowOf(dialog, "Cursor").getByText(cursor.address))).toBeTruthy();
    expect(rowOf(dialog, "VS Code").getByText(vsCode.address)).toBeTruthy();
    // Claude Desktop's extension holds its address.
    expect(rowOf(dialog, "Claude").queryByText(/^http:/)).toBeNull();
    expect(rowOf(dialog, "Claude").queryByRole("button", { name: /address/ })).toBeNull();
  });

  it("copies an app's address from its row, with a button named with it, Copied on that row only", async () => {
    const cursor = direct(OTHER_ID, "Cursor");
    const vsCode = direct(THIRD_ID, "VS Code");
    const { dialog, copyText, user } = setUp({ apps: [CLAUDE, cursor, vsCode] });
    const copy = await waitFor(() =>
      rowOf(dialog, "Cursor").getByRole("button", { name: "Copy this app's address: Cursor" }),
    );
    // Its label is the start of its name, as the setup's is (WCAG 2.5.3).
    expect(copy.textContent).toBe("Copy this app's address");

    await user.click(copy);

    expect(copyText).toHaveBeenCalledWith(cursor.address);
    expect(rowOf(dialog, "Cursor").getByRole("button", { name: "Copied" })).toBeTruthy();
    expect(
      rowOf(dialog, "VS Code").getByRole("button", { name: "Copy this app's address: VS Code" }),
    ).toBeTruthy();
    const general = within(dialog().getByRole("region", { name: "Address for AI apps" }));
    expect(general.getByRole("button", { name: "Copy the address" })).toBeTruthy();

    // The general address copied: the row's button is named with its app again.
    await user.click(general.getByRole("button", { name: "Copy the address" }));
    expect(copyText).toHaveBeenLastCalledWith(ADDRESS);
    expect(
      rowOf(dialog, "Cursor").getByRole("button", { name: "Copy this app's address: Cursor" }),
    ).toBeTruthy();
  });

  it("leaves a new app's address out of its row while its setup shows it, then shows it there", async () => {
    const set = setUp();
    const { dialog, user } = set;
    await add(set, "Claude Code");
    const panel = within(await dialog().findByRole("region", { name: "“Claude Code” is added" }));
    expect(panel.getByText(ADDED_ADDRESS)).toBeTruthy();
    expect(rowOf(dialog, "Claude Code").queryByText(ADDED_ADDRESS)).toBeNull();

    await user.click(dialog().getByRole("button", { name: "Done" }));

    expect(rowOf(dialog, "Claude Code").getByText(ADDED_ADDRESS)).toBeTruthy();
    expect(
      rowOf(dialog, "Claude Code").getByRole("button", {
        name: "Copy this app's address: Claude Code",
      }),
    ).toBeTruthy();
  });

  it("shows no app's address while AI apps is off", async () => {
    const set = setUp();
    const { dialog, user } = set;
    await add(set, "Claude Code");
    await user.click(await dialog().findByRole("button", { name: "Done" }));
    expect(rowOf(dialog, "Claude Code").getByText(ADDED_ADDRESS)).toBeTruthy();

    await user.click(dialog().getByRole("checkbox", { name: "Let AI apps connect" }));

    await waitFor(() => expect(rowOf(dialog, "Claude Code").queryByText(ADDED_ADDRESS)).toBeNull());
  });
});

describe("the address for AI apps, under Let AI apps connect (#1624)", () => {
  const line = (dialog: () => ReturnType<typeof within>) =>
    within(dialog().getByRole("region", { name: "Address for AI apps" }));

  it("shows the address while AI apps is on, and copies it", async () => {
    const { dialog, copyText, user } = setUp();
    const shown = await waitFor(() => line(dialog));
    expect(shown.getByText(ADDRESS)).toBeTruthy();
    // What it's still for, and where an added app's own address is (#2665).
    expect(shown.getByText(/without being added connects as Unlisted AI app/)).toBeTruthy();
    expect(shown.getByText(/has its own address, in its row below: use that one/)).toBeTruthy();
    expect(shown.queryByText(/add it again/)).toBeNull();
    // The address alone: no key, and nothing to send with it.
    expect(shown.queryByText(/Bearer/)).toBeNull();

    await user.click(shown.getByRole("button", { name: "Copy the address" }));
    expect(copyText).toHaveBeenCalledWith(ADDRESS);
    expect(shown.getByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("shows no address while AI apps is off, and shows it once it's turned on", async () => {
    const { dialog, user } = setUp({ enabled: false, address: null });
    const box = await dialog().findByRole("checkbox", { name: "Let AI apps connect" });
    expect(dialog().queryByRole("region", { name: "Address for AI apps" })).toBeNull();
    expect(dialog().queryByRole("alert")).toBeNull();

    await user.click(box);
    expect(await waitFor(() => line(dialog).getByText(ADDRESS))).toBeTruthy();
  });

  it("says nothing can connect when it's on with no address, but not while it's being turned on", async () => {
    const { dialog, mcp, user } = setUp({ enabled: false, address: null });
    let answer: (status: McpStatus) => void = () => undefined;
    mcp.setEnabled.mockImplementationOnce(
      () =>
        new Promise<McpStatus>((resolve) => {
          answer = resolve;
        }),
    );
    // Polled while main opens its port: on, with no address yet.
    mcp.status.mockResolvedValue(statusOf({ address: null }));
    await user.click(await dialog().findByRole("checkbox", { name: "Let AI apps connect" }));
    await waitFor(() => expect(dialog().getByRole("checkbox")).toHaveProperty("checked", true));
    expect(dialog().queryByRole("alert")).toBeNull();

    // No port could be had: main says it's on, with no address.
    await act(async () => {
      answer(statusOf({ address: null }));
    });
    expect((await dialog().findByRole("alert")).textContent).toMatch(
      /couldn't start listening for AI apps, so nothing can connect/,
    );
    expect(dialog().queryByRole("region", { name: "Address for AI apps" })).toBeNull();
  });

  it("says beside the new address that it has changed, and that apps need it", async () => {
    const { dialog, mcp } = setUp({ moved: true });
    const shown = await waitFor(() => line(dialog));
    expect(shown.getByText(ADDRESS)).toBeTruthy();
    expect(
      shown.getByText(
        /address for AI apps has changed, as another program was using the old one: an app set up with the old address needs the new one/,
      ),
    ).toBeTruthy();
    // In place of the usual hint, and said once.
    expect(shown.queryByText(/use the address it then shows/)).toBeNull();
    expect(dialog().getAllByText(/address for AI apps has changed/)).toHaveLength(1);
    await waitFor(() => expect(mcp.seen).toHaveBeenCalledWith("moved"));
  });

  it("shows a new address as not yet copied", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { dialog, mcp, user } = setUp();
    await user.click(
      await waitFor(() => line(dialog).getByRole("button", { name: "Copy the address" })),
    );
    expect(line(dialog).getByRole("button", { name: "Copied" })).toBeTruthy();

    const moved = "http://127.0.0.1:52345/mcp";
    mcp.status.mockResolvedValue(statusOf({ address: moved, moved: true }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_EVERY_MS);
    });
    expect(line(dialog).getByText(moved)).toBeTruthy();
    expect(line(dialog).getByRole("button", { name: "Copy the address" })).toBeTruthy();
  });

  it("shows Claude Code's own address as a value, and copying the server's leaves the panel's copy alone", async () => {
    const set = setUp();
    const { dialog, copyText, user } = set;
    await add(set, "Claude Code");
    const panel = within(await dialog().findByRole("region", { name: "“Claude Code” is added" }));
    expect(panel.getByText(ADDED_ADDRESS)).toBeTruthy();
    expect(line(dialog).getByText(ADDRESS)).toBeTruthy();

    await user.click(panel.getByRole("button", { name: "Copy this app's address" }));
    expect(copyText).toHaveBeenLastCalledWith(ADDED_ADDRESS);
    await user.click(line(dialog).getByRole("button", { name: "Copy the address" }));
    expect(copyText).toHaveBeenLastCalledWith(ADDRESS);
    // The panel's button still says it was copied.
    expect(panel.getByRole("button", { name: "Copied" })).toBeTruthy();
    expect(line(dialog).getByRole("button", { name: "Copied" })).toBeTruthy();
  });
});
