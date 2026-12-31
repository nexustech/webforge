import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { Toaster, toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { vi } from "vitest";
import {
  answersByKind,
  kindOfAnswer,
  kindsAllowed,
} from "../../../shared/ipc/contract-kit.test-helper.js";
import type { IpcEntry } from "../../../shared/ipc-api.js";

// The judge of the calls check (#3100): it makes one call to main go wrong in each way it can, from
// the control a person uses, and compares what they see with a good run of the same thing. It
// knows nothing of any call: what one needs is in its entry (`call-table.test-helper.ts`).

/** The person called it off: never a failure to say. */
const CALLED_OFF = new Set(["canceled", "cancelled"]);

/** Work that can take long (UI rules §8.1): the button that stops it, or why there's none. */
type LongWork = { readonly stoppedBy: () => HTMLElement } | { readonly noStop: string };

/** Something the judge finds that is right all the same, and why: that finding only. */
type Excuse = Finding & { readonly why: string };

/** One place a call is made from, for the judge to make go wrong. */
export type CallEntry = {
  /** Where: the control, and the dialog or panel it's in. */
  readonly name: string;
  /**
   * Draws it, its calls answered well. `give` takes the API it's drawn with, before it is drawn:
   * the judge puts its fault there. Answers how to read the site, for a call that may change it.
   */
  readonly draw: (give: (api: object) => void) => { readonly site: () => unknown } | undefined;
  /** What the person does first: what they open and type. */
  readonly before?: () => Promise<void>;
  /**
   * The API's method that makes the call, when it isn't the call's own name: a hand-written one,
   * what it gives back when main answers `answer`, and main's answer read from that.
   */
  readonly through?: {
    readonly method: string;
    readonly gives: (answer: unknown) => unknown;
    readonly reads: (given: unknown) => unknown;
  };
  /** Reasons a failure is tried with besides the first, for those with words of their own. */
  readonly reasons?: readonly string[];
  /**
   * Answers tried as failures besides, by name: ones the person must be told of though their kind
   * alone says nothing went wrong, such as a cancel that may not have been in time (#3144).
   */
  readonly answers?: Readonly<Record<string, unknown>>;
  /**
   * Kinds of answer, besides the good run's, that say nothing went wrong either, each with why:
   * another thing a paste can find, or the person's own choice to stop.
   */
  readonly alsoWell?: Readonly<Record<string, string>>;
  /** How long after the press the call is made, for one that waits for the last of several. */
  readonly madeAfter?: number;
  /** The control that makes the call. Left out for one made as the place is drawn. */
  readonly press?: () => HTMLElement;
  /** For a select, the value picked in it, in place of a press. */
  readonly picks?: string;
  /** What main sends while it works, for a call that waits for a system dialog first. */
  readonly meanwhileSent?: (args: readonly unknown[]) => void;
  /** Given when the work can take long; without it, how long it takes isn't checked. */
  readonly long?: LongWork;
  /** What the person types while they wait: a late answer mustn't take it away. */
  readonly typedMeanwhile?: { readonly field: string; readonly text: string };
  /** What the judge finds that is right all the same. One that excuses nothing is a finding. */
  readonly excused?: readonly Excuse[];
};

/** Excuses a second press that reaches main too, for `why`. */
export const twice = (why: string) => ({
  when: "pressed twice",
  what: "main is asked 2 times",
  why,
});

/** Excuses a call that did nothing and doesn't say so, for `why`. */
export const quiet = (why: string) => ({
  when: "does nothing",
  what: "it looks as if the button is broken",
  why,
});

/** Work that never answers, for an entry of what stops it. */
export const underWay = () => new Promise<never>(() => undefined);

/** Something the person isn't told, or loses. */
export type Finding = {
  /** How the call went wrong: `fails`, `answers busy`, `pressed twice`… */
  readonly when: string;
  readonly what: string;
};

type Fault =
  | { readonly kind: "none" }
  | { readonly kind: "fails" }
  | { readonly kind: "answers"; readonly answer: unknown }
  | { readonly kind: "held"; readonly meanwhile: "wait" | "press" | "type" };

/** Lets `ms` of fake time pass, and everything it starts. */
export const settle = (ms = 60) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

const plain = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];

const nameOf = (element: Element): string => {
  const by = element.getAttribute("aria-labelledby");
  if (by !== null) {
    return plain(
      by
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent)
        .join(" "),
    );
  }
  const labelled =
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement;
  return plain(
    element.getAttribute("aria-label") ??
      (labelled ? element.labels?.[0]?.textContent : undefined) ??
      element.textContent,
  );
};

/** The first of `found` named `name`, or, `last`, the last. */
function named(found: readonly HTMLElement[], name: string, last = false): HTMLElement {
  const matching = found.filter((each) => nameOf(each) === name);
  const one = last ? matching.at(-1) : matching[0];
  if (one === undefined) {
    throw new Error(`Nothing is named ${name}. There are: ${found.map(nameOf).join(" | ")}`);
  }
  return one;
}

/** The button named `name`, in any dialog; `last`, the last of several. */
export const button = (name: string, last = false) => named(all("button"), name, last);

/** The button named `name` in a notice, not one of the same name in the dialog behind it. */
export const noticeButton = (name: string) => named(all("[data-sonner-toast] button"), name);

/** The link or button whose words are `name`. */
export const link = (name: string) => named(all("a, button"), name);

const field = (name: string) => named(all("input, textarea"), name);

/** Types `text` in the field named `name`, in place of what it holds. */
export const type = (name: string, text: string) =>
  act(async () => void fireEvent.change(field(name), { target: { value: text } }));

/** Chooses `value` in the select named `name`. */
export const choose = (name: string, value: string) =>
  act(async () => void fireEvent.change(named(all("select"), name), { target: { value } }));

/** The names pressed on the way to the control: any of them there again is a way to go on. */
let onTheWay = new Set<string>();

/** Presses `element`, on the way to the control that makes the call. */
export const click = async (element: HTMLElement) => {
  onTheWay.add(nameOf(element));
  await act(async () => void fireEvent.click(element));
};

/** Opens the menu of the button named `name`, on the way to one of its items. */
export const openMenu = async (name: string) => {
  onTheWay.add(name);
  await act(async () => void fireEvent.keyDown(button(name), { key: "Enter" }));
};

/** The item named `name` in the menu that's open. */
export const menuItem = (name: string) => named(all('[role="menuitem"]'), name);

/** The item named `name` in a picker's list. */
export const option = (name: string) => named(all('[role="option"]'), name);

/** The radio button, tick box or select whose name starts with `name`. */
export const control = (name: string) => {
  const found = all('select, input[type="radio"], input[type="checkbox"], [role="switch"]');
  const one = found.find((each) => nameOf(each).startsWith(name));
  if (one === undefined) throw new Error(`No control starts ${name}: ${found.map(nameOf)}`);
  return one;
};

const isOff = (element: Element) =>
  element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true";

/** Whether the control `find` finds is there, and working. */
const isThere = (find: () => HTMLElement) => {
  try {
    return !isOff(find());
  } catch {
    return false;
  }
};

/** What is read out, or shown to be read at once. */
const SPOKEN =
  '[role="alert"], [role="status"], [role="progressbar"], [aria-live], [data-sonner-toast]';
const spoken = () => new Map(all(SPOKEN).map((each) => [each, plain(each.textContent)] as const));

/** What is said now and wasn't `then`: new words, or the same in another element. */
const newlySaid = (then: ReadonlyMap<Element, string>) =>
  [...spoken()].flatMap(([each, words]) => (words !== "" && then.get(each) !== words ? words : []));

/** What the person has typed, by field. */
const typed = () =>
  new Map(
    all('input:not([type="radio"]):not([type="checkbox"]), textarea').flatMap((each) => {
      const value =
        each instanceof HTMLInputElement || each instanceof HTMLTextAreaElement ? each.value : "";
      return value === "" ? [] : [[nameOf(each), value] as const];
    }),
  );

/** What a person presses or picks from. */
const CONTROLS = 'button, a, select, input[type="radio"], input[type="checkbox"]';

/** The names of the controls that work now. */
const working = () => new Set(all(CONTROLS).flatMap((each) => (isOff(each) ? [] : nameOf(each))));

/** The page as the person sees it: its words, and which controls work. */
const page = () => JSON.stringify([plain(document.body.textContent), [...working()]]);

type Seen = {
  readonly calls: number;
  /** The kind of answer the stand-in gave (`kindOfAnswer`), if it has one. */
  readonly kind: string | undefined;
  readonly said: readonly string[];
  /** Whether the control works, or one pressed before it: made again, the call may go well. */
  readonly again: boolean;
  /** The controls that work now and didn't, or weren't there. */
  readonly newControls: readonly string[];
  /** What was said, and which controls were new, while the call was held. */
  readonly meanwhile: { readonly said: readonly string[]; readonly controls: readonly string[] };
  readonly typedBefore: ReadonlyMap<string, string>;
  readonly typedAfter: ReadonlyMap<string, string>;
  readonly pageChanged: boolean;
  readonly siteChanged: boolean;
  readonly busyAfterOneSecond: boolean;
  readonly stoppable: boolean;
};

/** Draws `entry`, makes its call go wrong by `fault`, and sees what the person sees. */
async function run(entry: CallEntry, call: string, fault: Fault): Promise<Seen> {
  // The clock is the test's own, so ten seconds of waiting take none.
  vi.useFakeTimers();
  onTheWay = new Set();
  const same = (answer: unknown) => answer;
  const { method, gives, reads } = entry.through ?? { method: call, gives: same, reads: same };
  let calls = 0;
  let kind: string | undefined;
  let args: readonly unknown[] = [];
  const held: (() => void)[] = [];
  const give = (api: object) => {
    const answered: unknown = Reflect.get(api, method);
    if (typeof answered !== "function") throw new Error(`The API drawn with has no ${method}`);
    Reflect.set(api, method, async (...given: readonly unknown[]) => {
      calls++;
      args = given;
      if (fault.kind === "fails") throw new Error("The call failed, as the check asked");
      if (fault.kind === "answers") return gives(structuredClone(fault.answer));
      if (fault.kind === "held") await new Promise<void>((resolve) => held.push(resolve));
      const answer: unknown = await Reflect.apply(answered, api, given);
      kind = kindOfAnswer(reads(answer));
      return answer;
    });
  };
  try {
    render(<Toaster theme="light" />);
    const drawn = entry.draw(give);
    await settle();
    await entry.before?.();
    await settle();
    const { press } = entry;
    const control = press?.();
    const name = control === undefined ? undefined : nameOf(control);
    const before = {
      said: press === undefined ? new Map<Element, string>() : spoken(),
      busy: new Set<Element>(all('[aria-busy="true"]')),
      typed: typed(),
      working: working(),
      page: page(),
      site: JSON.stringify(drawn?.site()),
    };
    // Whatever holds the control now, as a person would press it: nothing, once it has gone.
    const go = () =>
      act(async () => {
        if (!control?.isConnected) return;
        if (entry.picks === undefined) fireEvent.click(control);
        else fireEvent.change(control, { target: { value: entry.picks } });
      });
    await go();
    await settle(entry.madeAfter);
    const newControls = () => [...working()].filter((each) => !before.working.has(each));
    const meanwhile: { said: string[]; controls: string[] } = { said: [], controls: [] };
    const seeMeanwhile = () => {
      meanwhile.said.push(...newlySaid(before.said));
      meanwhile.controls.push(...newControls());
    };
    let busyAfterOneSecond = true;
    let stoppable = true;
    if (fault.kind === "held") {
      seeMeanwhile();
      if (entry.meanwhileSent !== undefined) {
        await act(async () => entry.meanwhileSent?.(args));
      }
      await settle(1100);
      seeMeanwhile();
      busyAfterOneSecond =
        newlySaid(before.said).length > 0 ||
        all('[aria-busy="true"]').some((each) => !before.busy.has(each)) ||
        (control !== undefined && (!control.isConnected || isOff(control)));
      if (fault.meanwhile === "wait") {
        await settle(9000);
        const { long } = entry;
        if (long !== undefined && "stoppedBy" in long) stoppable = isThere(long.stoppedBy);
      }
      if (fault.meanwhile === "press") {
        await go();
        await settle(entry.madeAfter);
      }
      if (fault.meanwhile === "type" && entry.typedMeanwhile !== undefined) {
        await type(entry.typedMeanwhile.field, entry.typedMeanwhile.text);
      }
      for (const release of held) release();
    }
    await settle(400);
    const now = working();
    return {
      calls,
      kind,
      said: newlySaid(before.said),
      again: name === undefined || now.has(name) || [...now].some((each) => onTheWay.has(each)),
      newControls: newControls(),
      meanwhile,
      typedBefore: before.typed,
      typedAfter: typed(),
      pageChanged: page() !== before.page,
      siteChanged: JSON.stringify(drawn?.site()) !== before.site,
      busyAfterOneSecond,
      stoppable,
    };
  } finally {
    toast.dismiss();
    await settle(1000);
    cleanup();
    vi.useRealTimers();
  }
}

/**
 * What's wrong with a run in which the call failed, beside the `good` one and the `held` one: words
 * also said while the call is under way (*Saving…*), and a button that's there only then (Cancel),
 * say nothing of the failure. Nor do the command registry's own words for a command that says
 * nothing itself (#3162): each call needs its own.
 */
function untold(seen: Seen, good: Seen, held: Seen, pressed: boolean): string[] {
  const lost = [...seen.typedBefore].filter(([name, text]) => seen.typedAfter.get(name) !== text);
  const told = seen.said.some(
    (words) =>
      !good.said.includes(words) &&
      !held.meanwhile.said.includes(words) &&
      !words.includes(t("app.commandFailed")),
  );
  const wayOn =
    seen.again || seen.newControls.some((each) => !held.meanwhile.controls.includes(each));
  return [
    ...(seen.calls === 0 ? ["the call wasn't made"] : []),
    ...(told ? [] : ["nothing is said"]),
    ...(pressed && !wayOn ? ["nothing to press to go on"] : []),
    ...lost.map(([name]) => `what was typed is gone: ${name}`),
    ...(seen.siteChanged ? ["the site changed"] : []),
  ];
}

/**
 * Everything the person isn't told or would lose when `entry`'s call, `method` of its domain, goes
 * wrong: when it fails, when it answers each failure `contract` allows, when it's pressed twice,
 * when a call that answers nothing did nothing, and, where the entry says so, while it takes long.
 * What the entry excuses is left out; an excuse for nothing is a finding.
 */
export async function judge(
  entry: CallEntry,
  method: string,
  contract: IpcEntry,
): Promise<readonly Finding[]> {
  const found: Finding[] = [];
  const add = (when: string, what: readonly string[]) =>
    found.push(...what.map((each) => ({ when, what: each })));
  const pressed = entry.press !== undefined;

  const good = await run(entry, method, { kind: "none" });
  if (good.calls === 0) return [{ when: "goes well", what: "the call wasn't made" }];

  const held = await run(entry, method, { kind: "held", meanwhile: pressed ? "press" : "wait" });
  add("fails", untold(await run(entry, method, { kind: "fails" }), good, held, pressed));
  const { alsoWell = {} } = entry;
  const well = new Set([good.kind, ...CALLED_OFF, ...Object.keys(alsoWell)]);
  const kinds = kindsAllowed(contract.response);
  for (const kind of Object.keys(alsoWell)) {
    if (!kinds.has(kind)) add(`answers ${kind}`, ["it's said to go well, and can't be answered"]);
  }
  for (const { kind, answer } of answersByKind(contract.response, entry.reasons, well)) {
    const seen = await run(entry, method, { kind: "answers", answer });
    add(`answers ${kind}`, untold(seen, good, held, pressed));
  }
  for (const [name, answer] of Object.entries(entry.answers ?? {})) {
    const seen = await run(entry, method, {
      kind: "answers",
      answer: contract.response.parse(answer),
    });
    add(`answers ${name}`, untold(seen, good, held, pressed));
  }
  // A call that answers nothing can't say that it did nothing.
  if (pressed && contract.response.safeParse(null).success) {
    const seen = await run(entry, method, { kind: "answers", answer: null });
    if (!seen.pageChanged && seen.said.length === 0) {
      add("does nothing", ["it looks as if the button is broken"]);
    }
  }
  if (pressed && held.calls > 1) add("pressed twice", [`main is asked ${held.calls} times`]);
  if (entry.long !== undefined) {
    const seen = pressed ? await run(entry, method, { kind: "held", meanwhile: "wait" }) : held;
    if (!seen.busyAfterOneSecond) add("takes a second", ["nothing shows that it's going"]);
    if (!seen.stoppable) add("takes ten seconds", ["nothing stops it"]);
  }
  if (entry.typedMeanwhile !== undefined) {
    const { field: name, text } = entry.typedMeanwhile;
    const seen = await run(entry, method, { kind: "held", meanwhile: "type" });
    if (seen.typedAfter.get(name) !== text) {
      add("answers late", [`what was typed meanwhile is gone: ${name}`]);
    }
  }

  const excused = entry.excused ?? [];
  const same = (one: Finding) => (other: Finding) =>
    one.when === other.when && one.what === other.what;
  return [
    ...found.filter((each) => !excused.some(same(each))),
    ...excused
      .filter((each) => !found.some(same(each)))
      .map(({ when, what }) => ({ when, what: `it's excused, and isn't found: ${what}` })),
  ];
}
