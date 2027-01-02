// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  isMac,
  PointPopover,
} from "@webforge/editor-ui";
import { menusFadeOut } from "@webforge/editor-ui/testing";
import { reason } from "@webforge/i18n";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type { AppApi } from "../../shared/ipc/app.js";
import { DialogForTest, QuestionForTest } from "../testing/open-dialogs.test-helper.js";
import { COMMAND_IDS } from "./command-ids.js";
import {
  availability,
  type CommandRegistry,
  createCommandRegistry,
  installCommandShortcuts,
} from "./commands.js";
import { syncNativeMenus } from "./native-menus.js";

// What a command chosen in macOS's menu bar does with something open over the page (#3253), in the
// page's own document with the editor's real dialogs, as they are marked and as Radix draws them.

vi.mock("../log.js", () => ({ reportFailure: vi.fn() }));

const ran = { undo: vi.fn(), redo: vi.fn(), duplicate: vi.fn() };
const execCommand = vi.fn(() => true);
let choose: (id: string) => void;
let registry: CommandRegistry;
let setNativeMenus: Mock<AppApi["setNativeMenus"]>;
const stops: (() => void)[] = [];

beforeEach(() => {
  // happy-dom has no execCommand.
  Object.defineProperty(document, "execCommand", { configurable: true, value: execCommand });
  registry = createCommandRegistry();
  registry.register({ id: COMMAND_IDS.undo, label: "Undo", menu: "edit", run: ran.undo });
  registry.register({ id: COMMAND_IDS.redo, label: "Redo", menu: "edit", run: ran.redo });
  registry.register({
    id: COMMAND_IDS.duplicate,
    label: "Duplicate",
    menu: "edit",
    run: ran.duplicate,
  });
  setNativeMenus = vi.fn<AppApi["setNativeMenus"]>(async () => null);
  const app = {
    setNativeMenus,
    onRunCommand: (run: (id: string) => void) => {
      choose = run;
      return () => undefined;
    },
  };
  stops.push(syncNativeMenus(registry, app), installCommandShortcuts(window, registry));
});

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  cleanup();
  document.body.replaceChildren();
  Reflect.deleteProperty(document, "execCommand");
  vi.clearAllMocks();
});

/** What choosing Undo, Redo and Duplicate in the menu bar did: the site's, the text's or nothing. */
function chosen() {
  vi.clearAllMocks();
  choose(COMMAND_IDS.undo);
  choose(COMMAND_IDS.redo);
  choose(COMMAND_IDS.duplicate);
  const texts = execCommand.mock.calls.flat();
  const did = (edit: "undo" | "redo") => [
    ...(ran[edit].mock.calls.length > 0 ? ["site"] : []),
    ...(texts.includes(edit as never) ? ["text"] : []),
  ];
  return { undo: did("undo"), redo: did("redo"), duplicate: ran.duplicate.mock.calls.length };
}
const SITE = { undo: ["site"], redo: ["site"], duplicate: 1 };
const TEXT = { undo: ["text"], redo: ["text"], duplicate: 0 };
const NOTHING = { undo: [], redo: [], duplicate: 0 };

const focus = (element: HTMLElement) => act(() => element.focus());

function Colour({ children }: { readonly children?: ReactNode }) {
  return (
    <PointPopover at={{ x: 10, y: 10 }} open onOpenChange={() => undefined} label="Colour">
      <input aria-label="Code" />
      <button type="button">Done</button>
      {children}
    </PointPopover>
  );
}

const button = (name: string) => screen.getByRole("button", { name, hidden: true });
const field = (name: string) => screen.getByLabelText(name);

describe("the menu bar's commands with something open over the page (#3253)", () => {
  it("runs them with nothing open, in a field of a panel or a rename box too", () => {
    render(<input aria-label="Search options" />);
    expect(chosen()).toEqual(SITE);
    focus(field("Search options"));
    expect(chosen()).toEqual(SITE);
  });

  it("runs them with the focus in the canvas's frame", () => {
    const frame = document.createElement("iframe");
    frame.tabIndex = 0;
    document.body.append(frame);
    frame.focus();
    expect(document.activeElement).toBe(frame);
    expect(chosen()).toEqual(SITE);
  });

  it("leaves Undo and Redo to a dialog's text, and runs nothing else", () => {
    render(<DialogForTest />);
    focus(field("Name"));
    expect(chosen()).toEqual(TEXT);
    // On a button of it: nothing, as Undo's keys there (#3262).
    focus(button("Cancel"));
    expect(chosen()).toEqual(NOTHING);
  });

  it("undoes the site over a dialog that edits it as it goes, and runs nothing else (#3262)", () => {
    render(<DialogForTest editsSite />);
    focus(button("Cancel"));
    expect(chosen()).toEqual({ ...SITE, duplicate: 0 });
    focus(field("Name"));
    expect(chosen()).toEqual(TEXT);
  });

  it.each(["date", "time", "number"])("never reaches the site from a %s field", (type) => {
    render(
      <DialogForTest>
        <input aria-label="When" type={type} />
      </DialogForTest>,
    );
    focus(field("When"));
    expect(chosen()).toEqual(TEXT);
  });

  it("asks text that keeps its own history first, and then leaves the browser's undo alone", () => {
    render(
      <DialogForTest>
        {/* biome-ignore lint/a11y/useSemanticElements: editable text, as the code editor's is. */}
        <div role="textbox" tabIndex={0} aria-label="Code" contentEditable />
      </DialogForTest>,
    );
    const code = field("Code");
    const taken: string[] = [];
    code.addEventListener("beforeinput", (event) => {
      taken.push(event.inputType);
      event.preventDefault();
    });
    focus(code);
    expect(chosen()).toEqual(NOTHING);
    expect(taken).toEqual(["historyUndo", "historyRedo"]);
  });

  it("runs nothing over a question or a menu, over a dialog too", () => {
    const { rerender } = render(
      <>
        <DialogForTest />
        <QuestionForTest open={false} />
      </>,
    );
    // Asked from a field of the dialog, whose text Undo no longer reaches.
    focus(field("Name"));
    rerender(
      <>
        <DialogForTest />
        <QuestionForTest />
      </>,
    );
    expect(screen.queryByRole("alertdialog")?.contains(document.activeElement)).toBe(true);
    expect(chosen()).toEqual(NOTHING);
    rerender(
      <DropdownMenu open>
        <DropdownMenuTrigger>More</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Rename</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    expect(screen.queryByRole("menu")).not.toBeNull();
    expect(chosen()).toEqual(NOTHING);
  });

  it("leaves Undo to a popover's text, and is the site's elsewhere in it", () => {
    render(<Colour />);
    focus(field("Code"));
    expect(chosen()).toMatchObject({ undo: ["text"], redo: ["text"] });
    focus(button("Done"));
    expect(chosen()).toEqual(SITE);
  });

  it("stops a command's keys with a dialog open and the focus outside it, on a notice", () => {
    render(<DialogForTest />);
    const press = () =>
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "d",
          ctrlKey: !isMac(),
          metaKey: isMac(),
          bubbles: true,
          cancelable: true,
        }),
      );
    press();
    expect(ran.duplicate).not.toHaveBeenCalled();
    cleanup();
    press();
    expect(ran.duplicate).toHaveBeenCalledOnce();
  });
});

describe("a dialog fading out", () => {
  menusFadeOut("dialog-content");

  it("has the keys no more, though the focus is still in it", () => {
    const { rerender } = render(<DialogForTest />);
    focus(field("Name"));
    expect(chosen()).toEqual(TEXT);
    rerender(<DialogForTest open={false} />);
    expect(document.querySelector('[data-state="closed"]')).not.toBeNull();
    expect(chosen()).toEqual(SITE);
  });
});

describe("Edit's Undo and Redo while a dialog's text has the focus (#3263)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Undo and Redo as main was last told them: their names, and whether on or else why not. */
  const told = () =>
    setNativeMenus.mock.lastCall?.[0]
      .find((menu) => menu.id === "edit")
      ?.items.filter((item) => item.id !== COMMAND_IDS.duplicate)
      .map((item) => [item.label, item.enabled, item.reason]);
  /** As the site's history has them: a step to undo, and none to redo. */
  const OF_THE_SITE = [
    ["Undo Added Hero", true, undefined],
    ["Redo", false, "Nothing to redo."],
  ];
  const OF_THE_TEXT = [
    ["Undo", true, undefined],
    ["Redo", true, undefined],
  ];
  /** Lets what waits to be sent go, and says how many times main was told since the last call. */
  const sends = () => {
    vi.advanceTimersByTime(1_000);
    const times = setNativeMenus.mock.calls.length;
    const last = told();
    setNativeMenus.mockClear();
    return { times, last };
  };
  const oneStep = () => {
    registry.update(COMMAND_IDS.undo, { fullLabel: "Undo Added Hero" });
    registry.update(COMMAND_IDS.redo, availability(reason("editor.redo.none")));
    expect(sends().last).toEqual(OF_THE_SITE);
  };

  it("are on and name no step, and main is told only as that changes", () => {
    oneStep();
    render(
      <DialogForTest>
        <input aria-label="Tagline" />
        <input aria-label="When" type="date" />
      </DialogForTest>,
    );
    focus(field("Name"));
    expect(sends()).toEqual({ times: 1, last: OF_THE_TEXT });

    // From field to field, and while text is composed: nothing to tell.
    focus(field("Tagline"));
    focus(field("When"));
    for (const type of ["compositionstart", "compositionupdate", "compositionend"]) {
      field("When").dispatchEvent(new CompositionEvent(type, { bubbles: true }));
    }
    window.dispatchEvent(new Event("blur"));
    expect(sends().times).toBe(0);

    focus(button("Cancel"));
    expect(sends()).toEqual({ times: 1, last: OF_THE_SITE });
    focus(button("Cancel"));
    expect(sends().times).toBe(0);
  });

  it("are the site's again as the dialog closes with the focus in its text", () => {
    oneStep();
    const { rerender } = render(<DialogForTest />);
    focus(field("Name"));
    expect(sends().last).toEqual(OF_THE_TEXT);
    rerender(<DialogForTest open={false} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sends()).toEqual({ times: 1, last: OF_THE_SITE });
  });

  it("are the site's again as the focus leaves its text for nothing, as on a click beside it", () => {
    oneStep();
    render(<DialogForTest />);
    focus(field("Name"));
    expect(sends().last).toEqual(OF_THE_TEXT);
    act(() => field("Name").blur());
    expect(sends()).toEqual({ times: 1, last: OF_THE_SITE });
  });

  it("are a popover's text's too, and never a panel's field's", () => {
    oneStep();
    render(
      <>
        <input aria-label="Search options" />
        <Colour />
      </>,
    );
    focus(field("Code"));
    expect(sends().last).toEqual(OF_THE_TEXT);
    focus(field("Search options"));
    expect(sends().last).toEqual(OF_THE_SITE);
  });
});
