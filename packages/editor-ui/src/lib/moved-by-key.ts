import { typesCharacter } from "./typed-character.js";

/** The keys that move the focus: Tab, a group's or a list's own, and F6 between the window's parts. */
const MOVING_KEYS: ReadonlySet<string> = new Set([
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "F6",
]);

/** Whether `target` is a menu itself, not something in one. */
const isMenu = (target: EventTarget | null): boolean =>
  (target as Partial<Element> | null)?.getAttribute?.("role") === "menu";

/** Whether `target` is an open menu or in one. */
function inMenu(target: EventTarget | null): boolean {
  // Not `instanceof`: the canvas frame's elements are of its own window's classes.
  return (target as Partial<Element> | null)?.closest?.('[role="menu"]') != null;
}

/** Whether `event`'s key moves the focus: one of those, or a letter in a menu, to its item. */
function moves(event: KeyboardEvent): boolean {
  if (MOVING_KEYS.has(event.key)) return true;
  // Space chooses a menu's item, as Enter does.
  return event.key !== " " && typesCharacter(event) && inMenu(event.target);
}

/**
 * Whether `event`'s key may open a menu, which gives its first item the focus: Enter or Space on
 * its button or on a submenu's item, Shift+F10 or the Menu key. On a menu's other items, Enter and
 * Space choose.
 */
function mayOpenMenu(event: KeyboardEvent): boolean {
  if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) return true;
  if (event.key !== "Enter" && event.key !== " ") return false;
  const target = event.target as Partial<Element> | null;
  return !inMenu(event.target) || target?.closest?.('[aria-haspopup="menu"]') != null;
}

/** The key moving the focus, while it's being answered. */
let moving: KeyboardEvent | undefined;

/**
 * The last key, if it may have opened a menu, until an item has had the focus. Not timed, as
 * {@link moving} is: the Menu key opens its menu when it's let go, however long it's held.
 */
let opening: KeyboardEvent | undefined;

/**
 * Whether the person's own key is moving the focus to `to`: true from a key that moves it until that
 * key's work is done, and for the first item of a menu a key opens. A focus the app gives (a closed
 * dialog's or menu's, given back to its button) has no such key behind it, though after Escape the
 * browser shows it as the keyboard's (#2836).
 */
export function movedByKey(to: EventTarget | null): boolean {
  return moving !== undefined || (opening !== undefined && inMenu(to));
}

/**
 * Listens to the keys and presses in `target`: the editor's window, as this module loads, and the
 * canvas frame's, whose keys the editor's window doesn't hear. In the capture phase, as menus and
 * dialogs stop keys on their way up, and before the shortcuts', whose F6 moves the focus in the
 * same phase. Returns what stops it.
 */
export function watchMovingKeys(target: Window): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    opening = mayOpenMenu(event) ? event : undefined;
    moving = moves(event) ? event : undefined;
    if (moving === undefined) return;
    // Radix moves the focus inside a group in a timer it sets while the key is answered: this ends
    // one timer after that one, in order, however slow the machine.
    setTimeout(() =>
      setTimeout(() => {
        if (moving === event) moving = undefined;
      }),
    );
  };
  const onPointerDown = () => {
    moving = undefined;
    opening = undefined;
  };
  const onFocusIn = (event: FocusEvent) => {
    const opened = opening;
    // The menu itself has the focus first, then hands it to its item.
    if (opened === undefined || !inMenu(event.target) || isMenu(event.target)) return;
    // Once this focus has been heard by all: the pointer's next move to an item isn't the key's.
    setTimeout(() => {
      if (opening === opened) opening = undefined;
    });
  };
  target.addEventListener("keydown", onKeyDown, true);
  target.addEventListener("pointerdown", onPointerDown, true);
  target.addEventListener("focusin", onFocusIn, true);
  return () => {
    target.removeEventListener("keydown", onKeyDown, true);
    target.removeEventListener("pointerdown", onPointerDown, true);
    target.removeEventListener("focusin", onFocusIn, true);
  };
}

/**
 * Runs `move`, which moves the focus, in the next frame, once React has drawn what it goes to. It
 * counts as a key's ({@link movedByKey}) if one is moving the focus as this is called: an arrow in
 * Layers is, a closing menu giving its row the focus back isn't.
 */
export function moveFocusNextFrame(move: () => void): void {
  const byKey = moving;
  requestAnimationFrame(() => {
    const now = moving;
    moving = byKey;
    try {
      move();
    } finally {
      moving = now;
    }
  });
}

if (typeof window !== "undefined") watchMovingKeys(window);
