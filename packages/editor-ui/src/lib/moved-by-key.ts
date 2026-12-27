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

/** Whether `event`'s key moves the focus: one of those, or a letter in a menu, to its item. */
function moves(event: KeyboardEvent): boolean {
  if (MOVING_KEYS.has(event.key)) return true;
  if (!typesCharacter(event)) return false;
  // Not `instanceof`: the canvas frame's elements are of its own window's classes.
  const target = event.target as Partial<Element> | null;
  return target?.closest?.('[role="menu"]') != null;
}

/** The key moving the focus, while it's being answered. */
let moving: KeyboardEvent | undefined;

/**
 * Whether the person's own key is moving the focus: true from a key that moves it until that key's
 * work is done. A focus the app gives (a closed dialog's or menu's, given back to its button) has
 * no such key behind it, though after Escape the browser shows it as the keyboard's (#2836).
 */
export function movedByKey(): boolean {
  return moving !== undefined;
}

/**
 * Listens to the keys and presses in `target`: the editor's window, as this module loads, and the
 * canvas frame's, whose keys the editor's window doesn't hear. In the capture phase, as menus and
 * dialogs stop keys on their way up, and before the shortcuts', whose F6 moves the focus in the
 * same phase. Returns what stops it.
 */
export function watchMovingKeys(target: Window): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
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
  };
  target.addEventListener("keydown", onKeyDown, true);
  target.addEventListener("pointerdown", onPointerDown, true);
  return () => {
    target.removeEventListener("keydown", onKeyDown, true);
    target.removeEventListener("pointerdown", onPointerDown, true);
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
