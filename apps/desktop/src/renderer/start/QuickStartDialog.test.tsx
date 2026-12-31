// @vitest-environment happy-dom
import { optionalLabel } from "@webforge/editor-ui";
import { menusFadeOut } from "@webforge/editor-ui/testing";
import { plural, t } from "@webforge/i18n";
import { STYLE_BRIEF_MAX } from "@webforge/model";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NewSiteRequest } from "../../shared/ipc/project.js";
import type { TemplateSummary } from "../../shared/ipc/templates.js";
import type { EditorUsage } from "../../shared/usage.js";
import { setUsageLog } from "../usage.js";
import { QuickStartDialog, type QuickStartStep } from "./QuickStartDialog.js";
import { emptyAnswers, type QuickStartAnswers } from "./quick-start.js";

const cafe: TemplateSummary = {
  id: "cafe",
  category: "food",
  example: true,
  pages: 4,
  pageList: [
    { id: "cafe-home", title: "Home", home: true, staysPage: false },
    { id: "cafe-menu", title: "Menu", home: false, staysPage: false },
    { id: "cafe-about", title: "About us", home: false, staysPage: false },
    { id: "cafe-visit", title: "Visit us", home: false, staysPage: false },
  ],
  theme: "bistro",
  thumbnail: null,
};
const trades: TemplateSummary = {
  ...cafe,
  id: "trades",
  category: "trades",
  example: false,
  pages: 2,
  pageList: [
    { id: "trades-home", title: "Home", home: true, staysPage: false },
    { id: "trades-quote", title: "Free quote", home: false, staysPage: false },
  ],
  theme: "workshop",
};
const launch: TemplateSummary = {
  ...cafe,
  id: "launch",
  category: "services",
  example: false,
  pages: 3,
  pageList: [
    { id: "launch-home", title: "Home", home: true, staysPage: false },
    { id: "launch-pricing", title: "Pricing", home: false, staysPage: false },
    { id: "launch-privacy", title: "Privacy", home: false, staysPage: true },
  ],
  theme: "clarity",
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

async function render(
  options: {
    readonly open?: boolean;
    readonly read?: (url: string) => Promise<ArrayLike<number>>;
    readonly initialStep?: QuickStartStep;
    readonly askAbout?: boolean;
    readonly siteLanguage?: string;
    readonly initialAnswers?: QuickStartAnswers;
  } = {},
) {
  const onCreate = vi.fn((_request: NewSiteRequest) => undefined);
  const onTryExample = vi.fn((_template: TemplateSummary) => undefined);
  const onChooseTemplate = vi.fn();
  const onCancel = vi.fn();
  await act(async () =>
    root.render(
      <QuickStartDialog
        open
        templates={[cafe, trades, launch]}
        onCreate={onCreate}
        onTryExample={onTryExample}
        onChooseTemplate={onChooseTemplate}
        onCancel={onCancel}
        {...options}
      />,
    ),
  );
  return { onCreate, onTryExample, onChooseTemplate, onCancel };
}

/** The dialog's controls are in a portal on the body. */
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => each.textContent === name,
  );
const click = (name: string) => act(async () => button(name)?.click());
const check = (label: string) =>
  [...document.querySelectorAll<HTMLLabelElement>("label")]
    .find((each) => each.textContent?.startsWith(label))
    ?.querySelector<HTMLInputElement>("input");
const field = (label: string) =>
  [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].find(
    (each) => each.labels?.[0]?.textContent === label,
  );
/** *Site language*, while it's asked. */
const languageChoice = () =>
  [...document.querySelectorAll("select")].find(
    (each) => each.labels?.[0]?.textContent === t("quickStart.language"),
  );
const chooseLanguage = (language: string) =>
  act(async () => {
    const select = languageChoice();
    if (select === undefined) throw new Error("The language isn't asked.");
    select.value = language;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
/** What's said beside the language chosen, as a screen reader reads it with it. */
const languageHint = () =>
  document.getElementById(languageChoice()?.getAttribute("aria-describedby") ?? "none")
    ?.textContent;
/** Goes to a step by its button in the list of steps. */
const goTo = (step: string) =>
  act(async () =>
    [...document.querySelectorAll<HTMLButtonElement>("ol button")]
      .find((each) => each.textContent?.endsWith(step))
      ?.click(),
  );
/** Checks that the field named `label` gets the focus, and keeps it once every form has moved it. */
async function focusSettlesOn(label: string) {
  await vi.waitFor(() => expect(document.activeElement).toBe(field(label)));
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(document.activeElement).toBe(field(label));
}
const pressEscape = () =>
  act(async () =>
    document
      .querySelector('[data-slot="dialog-content"]')
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
/** The question asked before what was typed is thrown away. */
const question = () => document.querySelector('[role="alertdialog"]');
/** Puts the dialog away, for another to be rendered. */
async function unmount() {
  await act(async () => root.unmount());
  root = createRoot(container);
}
const shownStep = () => document.querySelector('[aria-current="step"]')?.textContent;

async function type(element: HTMLInputElement | HTMLTextAreaElement | undefined, value: string) {
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(element, value);
    element?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Chooses `hex` in the colour picker named `name` (5.26): opens it, types the code, closes it. */
async function pickColour(name: string, hex: string) {
  const swatch = () =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (each) => each.getAttribute("aria-label") === name,
    );
  await act(async () => swatch()?.click());
  const code = field(t("ui.colourPicker.hex"));
  await type(code, hex);
  await act(async () =>
    code?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
  );
  await act(async () => swatch()?.click());
}

describe("QuickStartDialog (QS-1, 3.11b)", () => {
  it("makes the untitled Blank site from the first step, every step skipped", async () => {
    const { onCreate } = await render();

    expect(shownStep()).toContain(t("quickStart.step.business"));
    await click(t("quickStart.create"));

    expect(onCreate).toHaveBeenCalledWith(
      {
        name: t("site.untitledName"),
        theme: "light",
        business: {},
        pages: { leaveOut: [], recipes: [] },
      },
      "business",
    );
  });

  it("takes each step's answers: the type's template and theme, the pages, colours and details", async () => {
    const { onCreate } = await render();

    // Your business: the type chooses its first template, in that template's theme.
    await click(t("template.category.food"));
    await type(field(t("quickStart.name")), "Rosa's Bakery");
    await type(field(t("quickStart.whatYouDo")), "Bread and cakes");
    await click(t("quickStart.next"));

    // A look.
    expect(shownStep()).toContain(t("quickStart.step.look"));
    expect(check(t("template.cafe.name"))?.checked).toBe(true);
    expect(check(t("theme.preset.bistro"))?.checked).toBe(true);
    expect(document.body.textContent).toContain(
      t("quickStart.templatesFor", { type: "Food and drink" }),
    );
    await click(t("quickStart.next"));

    // Pages: the home page stays; a page left out, a recipe added.
    const home = check(t("quickStart.homePage", { title: "Home" }));
    expect(home?.checked).toBe(true);
    expect(home?.disabled).toBe(true);
    // It says why, under it (UR-11, #2801); a page that can be left out says nothing.
    expect(document.getElementById(home?.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
      t("quickStart.homePage.stays"),
    );
    expect(check("Visit us")?.hasAttribute("aria-describedby")).toBe(false);
    await act(async () => check("Visit us")?.click());
    expect(check(t("recipe.food-private-hire"))?.checked).toBe(false);
    await act(async () => check(t("recipe.food-private-hire"))?.click());
    await click(t("quickStart.next"));

    // Colours and details.
    expect(shownStep()).toContain(t("quickStart.step.details"));
    await pickColour(t("quickStart.colours.colour"), "#c0392b");
    await type(field(optionalLabel(t("site.settings.phone"))), " +44 1234 567890 ");
    await type(field(optionalLabel(t("site.settings.webAddress"))), "https://rosas.example");
    expect(document.body.textContent).toContain(t("quickStart.searchNote"));
    await click(t("quickStart.create"));

    const request = onCreate.mock.calls[0]?.[0];
    expect(request).toMatchObject({
      name: "Rosa's Bakery",
      theme: "bistro",
      template: "cafe",
      business: {
        description: "Bread and cakes",
        phone: "+44 1234 567890",
        webAddress: "https://rosas.example",
        businessType: "food",
      },
      pages: { leaveOut: ["cafe-visit"], recipes: ["food-private-hire"] },
    });
    expect(request?.themeTokens?.preset).toBe("bistro");
  });

  it("asks about the business only while the assistant is on, and sends it trimmed (QS-7)", async () => {
    await render();
    expect(field(t("quickStart.about"))).toBeUndefined();

    const { onCreate } = await render({ askAbout: true });
    await type(field(t("quickStart.about")), "  Sourdough and rye, baked in Leeds.  ");
    await click(t("quickStart.create"));

    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ about: "Sourdough and rye, baked in Leeds." }),
      expect.anything(),
    );
  });

  it("makes one page of the pages kept, when asked (GA10, 5.9)", async () => {
    const { onCreate } = await render();
    await click(t("template.category.food"));
    await goTo(t("quickStart.step.pages"));

    // Separate pages, as before, unless One page is chosen.
    expect(check(t("quickStart.layout.pages"))?.checked).toBe(true);
    expect(document.body.textContent).toContain(t("quickStart.pagesText"));
    await act(async () => check(t("quickStart.layout.onePage"))?.click());
    expect(check(t("quickStart.layout.onePage"))?.checked).toBe(true);
    expect(document.body.textContent).toContain(t("quickStart.onePageText"));
    await act(async () => check("Visit us")?.click());
    await click(t("quickStart.create"));

    expect(onCreate.mock.calls[0]?.[0].pages).toEqual({
      leaveOut: ["cafe-visit"],
      recipes: [],
      onePage: true,
    });
  });

  it("says a privacy page stays a page of its own on one page, while it's kept (#1634)", async () => {
    await render();
    await click(t("template.category.services"));
    await goTo(t("quickStart.step.pages"));
    const says = (key: "quickStart.onePageText" | "quickStart.onePageTextPrivacy") =>
      [...document.querySelectorAll("p")].some((each) => each.textContent === t(key));

    expect(says("quickStart.onePageTextPrivacy")).toBe(false);
    await act(async () => check(t("quickStart.layout.onePage"))?.click());
    expect(says("quickStart.onePageTextPrivacy")).toBe(true);
    await act(async () => check("Privacy")?.click());
    expect(says("quickStart.onePageText")).toBe(true);
  });

  it("keeps a template of the type chosen, and changes one of another type", async () => {
    await render({ initialStep: "look" });

    // No type yet: every template, and Blank.
    expect(document.body.textContent).toContain(t("template.trades.name"));
    await act(async () => check(t("template.cafe.name"))?.click());
    await goTo(t("quickStart.step.business"));
    await click(t("template.category.food"));
    await goTo(t("quickStart.step.look"));
    expect(check(t("template.cafe.name"))?.checked).toBe(true);

    await goTo(t("quickStart.step.business"));
    await click(t("template.category.trades"));
    await goTo(t("quickStart.step.look"));
    expect(check(t("template.trades.name"))?.checked).toBe(true);
    expect(check(t("theme.preset.workshop"))?.checked).toBe(true);
    expect(document.body.textContent).not.toContain(t("template.cafe.name"));
  });

  it("asks for a name with no placeholder, its hint saying what an empty one is called (#1453)", async () => {
    await render();
    const name = field(t("quickStart.name"));

    // A placeholder would read as a name typed in.
    expect(name?.value).toBe("");
    expect(name?.getAttribute("placeholder")).toBeNull();
    const hint = document.getElementById(name?.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe(t("quickStart.nameHint", { name: t("site.untitledName") }));
    expect(hint?.textContent).toContain("“My site”");
  });

  it("draws the business types' row with an edge, and every detail's label above its field (#1453)", async () => {
    await render();
    // The row of a single choice: a radio group of buttons.
    const types = [...document.querySelectorAll('[role="radio"]')]
      .find((each) => each.textContent === t("template.category.food"))
      ?.closest('[role="radiogroup"], [role="group"]');
    expect(types?.className).toContain("border-control-edge");

    await goTo(t("quickStart.step.details"));
    const fields = [...document.querySelectorAll<HTMLElement>("[data-field]")];
    expect(fields.map((each) => each.dataset.field)).toEqual(
      expect.arrayContaining(["email", "phone", "address", "webAddress"]),
    );
    // Stacked: none is a two-column row with its label beside it.
    for (const each of fields) expect(each.className).not.toContain("grid-cols");
  });

  it("stops Create on the last step while a detail is in the wrong form, saying why", async () => {
    const { onCreate } = await render({ initialStep: "details" });

    await type(field(optionalLabel(t("site.settings.webAddress"))), "http://rosas.example");
    await goTo(t("quickStart.step.business"));
    await click(t("quickStart.create"));

    expect(onCreate).not.toHaveBeenCalled();
    expect(shownStep()).toContain(t("quickStart.step.details"));
    expect(document.body.textContent).toContain(t("site.settings.error.webAddress"));
    // Shown where it is: the field with the problem has the focus.
    await focusSettlesOn(optionalLabel(t("site.settings.webAddress")));
  });

  it("takes the logo's colours, read here, and says when a picture can't be read", async () => {
    // A red picture, then one that can't be read.
    const red = new Uint8ClampedArray(
      Array.from({ length: 64 }, (_, at) => [200, 30, 30, 255][at % 4] ?? 0),
    );
    const read = vi
      .fn<(url: string) => Promise<ArrayLike<number>>>()
      .mockResolvedValueOnce(red)
      .mockRejectedValueOnce(new Error("not a picture"));
    const { onCreate } = await render({ read, initialStep: "details" });
    const choose = async () => {
      const input = document.querySelector<HTMLInputElement>('input[type="file"]');
      if (input === null) throw new Error("No file input");
      Object.defineProperty(input, "files", {
        configurable: true,
        value: [new File(["logo"], "logo.png", { type: "image/png" })],
      });
      await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    };

    await choose();
    expect(read).toHaveBeenCalledWith(expect.stringMatching(/^blob:/));
    expect(check(t("quickStart.colours.logoChosen"))?.checked).toBe(true);

    await choose();
    expect(document.body.textContent).toContain(t("quickStart.colours.unreadable"));
    // The colours already read stay chosen.
    expect(check(t("quickStart.colours.logoChosen"))?.checked).toBe(true);
    await click(t("quickStart.create"));
    expect(onCreate.mock.calls[0]?.[0].themeTokens).toBeDefined();
  });

  it("offers the type's example, and New Site for choosing a template yourself (QS-4)", async () => {
    const { onTryExample, onChooseTemplate } = await render();

    await click(t("template.category.food"));
    await click(t("quickStart.next"));
    await click(t("quickStart.tryExample"));
    expect(onTryExample).toHaveBeenCalledWith(cafe);

    await click(t("quickStart.chooseTemplate"));
    expect(onChooseTemplate).toHaveBeenCalled();
  });

  it("goes back a step, and offers the type's pages only once a type is chosen", async () => {
    await render({ initialStep: "pages" });

    expect(document.body.textContent).toContain(t("quickStart.noType"));
    expect(document.body.textContent).toContain(t("quickStart.blankPages"));
    await click(t("quickStart.back"));
    expect(shownStep()).toContain(t("quickStart.step.look"));
  });
});

describe("the style brief an AI app's brief gave (AS-1, #2773)", () => {
  const label = optionalLabel(t("site.settings.styleBrief"));
  const briefed = { ...emptyAnswers(), styleBrief: "Warm and calm." };
  const tooLong = "a".repeat(STYLE_BRIEF_MAX + 1);

  it("is asked on the last step only when the app gave one", async () => {
    await render({ initialStep: "details" });
    expect(field(label)).toBeUndefined();
    await unmount();
    await render({ initialStep: "details", initialAnswers: emptyAnswers() });
    expect(field(label)).toBeUndefined();
    await unmount();
    await render({ initialStep: "details", initialAnswers: briefed });
    expect(field(label)?.value).toBe("Warm and calm.");
    expect(document.body.textContent).toContain(t("quickStart.styleBriefHint"));
  });

  it("is sent as the person left it, and stays to write in once cleared", async () => {
    const { onCreate } = await render({ initialStep: "details", initialAnswers: briefed });
    await type(field(label), "");
    await click(t("quickStart.create"));
    expect(onCreate.mock.calls[0]?.[0]).not.toHaveProperty("styleBrief");
    // Kept over a step and back.
    await goTo(t("quickStart.step.business"));
    await goTo(t("quickStart.step.details"));
    await type(field(label), " Bold. ");
    await click(t("quickStart.create"));
    expect(onCreate.mock.calls[1]?.[0].styleBrief).toBe("Bold.");
  });

  it("stops Create from any step while it's too long, focused before a detail that's wrong too", async () => {
    const { onCreate } = await render({ initialStep: "details", initialAnswers: briefed });
    await type(field(label), tooLong);
    await type(field(optionalLabel(t("site.settings.webAddress"))), "http://rosas.example");
    await goTo(t("quickStart.step.business"));
    await click(t("quickStart.create"));

    expect(onCreate).not.toHaveBeenCalled();
    expect(shownStep()).toContain(t("quickStart.step.details"));
    // Both are marked, and what was typed stays whole.
    expect(document.body.textContent).toContain(plural("form.error.tooLong", STYLE_BRIEF_MAX));
    expect(document.body.textContent).toContain(t("site.settings.error.webAddress"));
    expect(field(label)?.value).toBe(tooLong);
    await focusSettlesOn(label);
  });

  it("leaves the focus to a detail that's wrong while it's fine itself", async () => {
    const { onCreate } = await render({ initialStep: "details", initialAnswers: briefed });
    await type(field(optionalLabel(t("site.settings.webAddress"))), "http://rosas.example");
    await click(t("quickStart.create"));

    expect(onCreate).not.toHaveBeenCalled();
    await focusSettlesOn(optionalLabel(t("site.settings.webAddress")));
  });

  it("asks before Esc throws a change to it away", async () => {
    const { onCancel } = await render({ initialStep: "details", initialAnswers: briefed });
    await type(field(label), "Bold.");
    await pressEscape();
    expect(question()?.textContent).toContain(t("ui.unsaved.title"));
    expect(onCancel).not.toHaveBeenCalled();
  });
});

describe("a quick start opened while the last is still closing (#2773)", () => {
  menusFadeOut("dialog-content");
  const label = optionalLabel(t("site.settings.styleBrief"));
  const briefed = (name: string, styleBrief: string) => ({
    initialStep: "details" as const,
    initialAnswers: { ...emptyAnswers(), name, styleBrief },
  });
  const first = briefed("Rapidfix", "Bold.");
  const second = briefed("Rosa's Bakery", "Warm and calm.");

  it("shows the new brief's answers, none of the last one's, and makes its site", async () => {
    await render(first);
    await type(field(label), "Bold, typed over.");
    await render({ open: false });
    // Fading out, it stays as it was, what was typed included.
    expect(field(label)?.value).toBe("Bold, typed over.");

    const { onCreate } = await render(second);
    expect(field(label)?.value).toBe("Warm and calm.");
    await click(t("quickStart.create"));
    expect(onCreate.mock.calls[0]?.[0]).toMatchObject({
      name: "Rosa's Bakery",
      styleBrief: "Warm and calm.",
    });
  });

  it("starts empty when the person opens their own after a brief's, closed or not", async () => {
    await render(first);
    await render({ open: false });
    await render();
    expect(shownStep()).toContain(t("quickStart.step.business"));
    expect(field(t("quickStart.name"))?.value).toBe("");

    await render(second);
    expect(field(label)?.value).toBe("Warm and calm.");
    await render();
    expect(field(t("quickStart.name"))?.value).toBe("");
  });

  it("keeps what's typed while it stays open", async () => {
    await render(first);
    await type(field(label), "Bold, typed over.");
    await render(first);
    expect(field(label)?.value).toBe("Bold, typed over.");
  });
});

describe("the quick start's answers on Esc (#1439)", () => {
  it("closes at once with nothing answered", async () => {
    const { onCancel } = await render();
    await pressEscape();
    expect(question()).toBeNull();
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("asks before throwing an answer away, and Discard puts it away", async () => {
    const { onCancel } = await render();
    await type(field(t("quickStart.name")), "Rosa's Bakery");
    await pressEscape();
    expect(question()?.textContent).toContain(t("ui.unsaved.title"));
    expect(onCancel).not.toHaveBeenCalled();
    await click(t("ui.unsaved.discard"));
    expect(onCancel).toHaveBeenCalledOnce();
  });
});

describe("the quick start in the usage summary (5.40)", () => {
  afterEach(() => {
    setUsageLog(undefined);
  });

  it("counts where it was put away, and says which step a site is asked for from (#3162)", async () => {
    const counted = vi.fn(async (_usage: EditorUsage) => null);
    setUsageLog(counted);
    const { onCancel } = await render();
    await goTo(t("quickStart.step.pages"));
    await click(t("quickStart.cancel"));
    expect(onCancel).toHaveBeenCalled();
    await unmount();
    const { onCreate } = await render({ initialStep: "look" });
    await click(t("quickStart.create"));

    // Counted as made once it is: a cancelled Save window makes none (register-site-commands).
    expect(onCreate).toHaveBeenCalledWith(expect.anything(), "look");
    expect(counted.mock.calls.map(([usage]) => usage)).toEqual([
      { kind: "quickStart", outcome: "cancelled", step: "pages" },
    ]);
  });
});

describe("the site's language (#3150)", () => {
  const assistantOn = { askAbout: true, siteLanguage: "en-GB" };

  it("is asked only while the assistant is on, and once the computer's is known", async () => {
    await render({ siteLanguage: "en-GB" });
    expect(languageChoice()).toBeUndefined();
    await render({ askAbout: true });
    expect(languageChoice()).toBeUndefined();
    await render(assistantOn);
    expect(languageChoice()?.value).toBe("en-GB");
  });

  it("changes nothing left alone, or put back to the one it started on", async () => {
    const { onCreate } = await render(assistantOn);
    await click(t("quickStart.create"));
    await chooseLanguage("fr");
    await chooseLanguage("en-GB");
    await click(t("quickStart.create"));

    expect(onCreate).toHaveBeenCalledTimes(2);
    for (const [request] of onCreate.mock.calls) expect(request).not.toHaveProperty("language");
  });

  it("makes the site in the language chosen, another English too", async () => {
    const { onCreate } = await render(assistantOn);
    for (const language of ["fr", "en"]) {
      await chooseLanguage(language);
      await click(t("quickStart.create"));
      expect(onCreate.mock.lastCall?.[0].language).toBe(language);
    }
  });

  it("brings what's said beside it into view as it's chosen, and not on coming back to the step", async () => {
    const seen: string[] = [];
    const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(function (
      this: HTMLElement,
    ) {
      seen.push(this.textContent ?? "");
    });
    try {
      await render(assistantOn);
      await chooseLanguage("fr");
      expect(seen).toEqual([expect.stringContaining(t("quickStart.languageNoteEmpty"))]);
      expect(scroll).toHaveBeenLastCalledWith({ block: "nearest" });
      await render({
        ...assistantOn,
        initialAnswers: { ...emptyAnswers(), language: "fr" },
      });
      expect(languageHint()).toBe(t("quickStart.languageNoteEmpty"));
      expect(seen).toHaveLength(1);
    } finally {
      scroll.mockRestore();
    }
  });

  it("says what will be in it, by whether the business is described, and nothing for an English", async () => {
    await render(assistantOn);
    expect(languageHint()).toBeUndefined();
    await chooseLanguage("fr");
    expect(languageHint()).toBe(t("quickStart.languageNoteEmpty"));

    const about = field(t("quickStart.about"));
    await act(async () => {
      if (!(about instanceof HTMLTextAreaElement)) throw new Error("No description to fill in.");
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
        about,
        "A bakery in Lyon",
      );
      about.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(languageHint()).toBe(t("quickStart.languageNote"));

    await chooseLanguage("ar");
    expect(languageHint()).toBe(
      `${t("quickStart.languageNote")} ${t("quickStart.languageLeftToRight")}`,
    );
    await chooseLanguage("en");
    expect(languageHint()).toBeUndefined();
  });
});
