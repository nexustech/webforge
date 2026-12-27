// Helpers for tests, at @webforge/editor-ui/testing: the app never imports this entry, so its bundle
// doesn't carry them (nor Vitest). They import Sonner itself, the one instance the Toaster uses: its
// toasts are a module's store.
import { act } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, vi } from "vitest";

/**
 * How long a closed toast stays before Sonner removes it, in ms: `TIME_BEFORE_UNMOUNT` in sonner
 * 2.0.8, which it doesn't export. The settle waits a little longer.
 */
export const TOAST_REMOVAL_MS = 200;

/** What a test is compared with: Sonner's history now. */
export type ToastsBefore = { readonly history: unknown };

/**
 * Sonner's toasts before a test (#1487). Its history is a new array whenever a toast is shown or
 * changed, and only then, so the same array after the test means it showed none: whatever the
 * count, which Sonner keeps to its last 100.
 */
export function toastsBefore(): ToastsBefore {
  return { history: toast.getHistory() };
}

/**
 * After a test, once its own cleanup has unmounted what it drew (#1477, #1487): when it showed a
 * toast, waits out Sonner's removal of a closed one, on a timer unmounting doesn't cancel and that
 * would otherwise fire after the test's window is gone; then dismisses what's left, so no toast
 * waits in the store for the next test's Toaster. A test that showed none doesn't wait, nor one
 * given `wait: false`: no Toaster drew its toasts, so no timer was started, or its timers are fake,
 * which never fire on their own.
 */
export async function settleToasts(
  before: ToastsBefore,
  { wait = true }: { readonly wait?: boolean } = {},
): Promise<void> {
  if (toast.getHistory() === before.history) return;
  if (wait) await new Promise((resolve) => setTimeout(resolve, TOAST_REMOVAL_MS + 50));
  toast.dismiss();
}

/** A Sonner toast, as a Toaster draws one. */
const DRAWN_TOAST = "[data-sonner-toast]";

/**
 * Whether a Toaster draws a toast from now on, while the test runs (#1487): only a drawn one can be
 * closed onto Sonner's removal timer. Most tests show toasts no Toaster draws (an area's notice
 * with none on screen), and those needn't wait. None in a test without a document (main's).
 */
export function watchDrawnToasts(): () => boolean {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined")
    return () => false;
  let drawn = document.querySelector(DRAWN_TOAST) !== null;
  const added = (records: readonly MutationRecord[]) =>
    records.some((record) =>
      [...record.addedNodes].some(
        (node) =>
          node instanceof Element && (node.matches(DRAWN_TOAST) || node.querySelector(DRAWN_TOAST)),
      ),
    );
  const observer = new MutationObserver((records) => {
    drawn ||= added(records);
  });
  observer.observe(document, { childList: true, subtree: true });
  return () => {
    drawn ||= added(observer.takeRecords());
    observer.disconnect();
    return drawn;
  };
}

/**
 * {@link settleToasts} after every test of the project whose setup file calls it (#1487): editor-ui's
 * and the desktop renderer's, the projects whose tests show toasts. Registered by a setup file, so it
 * runs after each test file's own `afterEach(cleanup)` (Vitest runs the last registered first),
 * while the test's window is still there. It waits only after a test in which a Toaster drew a
 * toast, with real timers.
 */
export function settleToastsAfterEachTest(): void {
  let before: ToastsBefore | undefined;
  let drawn: () => boolean = () => false;
  beforeEach(() => {
    before = toastsBefore();
    drawn = watchDrawnToasts();
  });
  afterEach(async () => {
    const wait = drawn() && !vi.isFakeTimers();
    if (before !== undefined) await settleToasts(before, { wait });
  });
}

/** The content that {@link menusFadeOut} fades: a dropdown's, the title bar menu's, or a dialog's. */
export type FadingMenuSlot = "dropdown-menu-content" | "menubar-content" | "dialog-content";

/** What {@link menusFadeOut} gives its tests. */
export type MenuFade = {
  /** The open one's content fades in, as in the app, which #689 tells a closing menu by. */
  readonly fadeIn: () => Promise<void>;
  /** Ends the closing one's fade, which takes its content off the page. */
  readonly endFade: () => Promise<void>;
};

/**
 * Has menus, or dialogs, fade out as they close, as in the app, in the tests of the `describe`
 * block that calls it (#689, #2397, #2773). happy-dom runs no animations: here the `slot`'s content
 * says it fades out once closed, so it stays on the page until {@link MenuFade.endFade}.
 */
export function menusFadeOut(slot: FadingMenuSlot): MenuFade {
  const content = (state: "open" | "closed") =>
    document.querySelector(`[data-slot="${slot}"][data-state="${state}"]`);
  beforeEach(() => {
    const real = window.getComputedStyle;
    const stub = vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
      const style = real(element, pseudo);
      if (!(element instanceof HTMLElement) || element.dataset.slot !== slot) return style;
      return new Proxy(style, {
        get(target, property) {
          if (property === "animationName") {
            return element.dataset.state === "closed" ? "exit" : "enter";
          }
          const value = Reflect.get(target, property);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    });
    return () => stub.mockRestore();
  });
  return {
    fadeIn: async () => {
      const open = content("open");
      await act(async () => {
        open?.dispatchEvent(new Event("animationstart", { bubbles: true }));
      });
    },
    endFade: async () => {
      const closing = content("closed");
      expect(closing).not.toBeNull();
      const end = Object.assign(new Event("animationend", { bubbles: true }), {
        animationName: "exit",
      });
      await act(async () => {
        closing?.dispatchEvent(end);
      });
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
    },
  };
}

/** The text of the elements `element`'s `aria-describedby` names, in order. */
export const descriptionsOf = (element: Element): (string | null | undefined)[] =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter((id) => id !== "")
    .map((id) => document.getElementById(id)?.textContent);

/** Why the field in `row` is off, as shown on screen: not a button's hidden description (#2272). */
export const shownReasonsIn = (row: Element | null): Element[] =>
  [...(row?.querySelectorAll('[data-slot="disabled-reason"]') ?? [])].filter(
    (each) => each.closest("[hidden]") === null,
  );

/**
 * Gives `element` the focus as Tab reaching it would, wherever it is in the tab order: with that
 * key heard first, so its tooltip opens (#2836). `element.focus()` alone is the app moving the
 * focus, which opens none.
 */
export function focusByKey(element: HTMLElement): void {
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
  element.focus();
}

/** Lays `element` out as a test's page can't: `scrollWidth` wide in a box `clientWidth` wide. */
export function laidOut(element: Element, scrollWidth: number, clientWidth: number): void {
  Object.defineProperty(element, "scrollWidth", { configurable: true, value: scrollWidth });
  Object.defineProperty(element, "clientWidth", { configurable: true, value: clientWidth });
}
