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

/** Whether a key that moves the focus is being answered now. */
let moving = false;
/** Counts the keys and presses heard, so an earlier key's timer doesn't end a later one. */
let heard = 0;

/**
 * Whether the person's own key is moving the focus: true from a key that moves it until that key's
 * work is done. A focus the app gives (a closed dialog's or menu's, given back to its button) has
 * no such key behind it, though after Escape the browser shows it as the keyboard's (#2836).
 */
export function movedByKey(): boolean {
  return moving;
}

/**
 * Listens to the keys and presses in `target`: the editor's window, as this module loads, and the
 * canvas frame's, whose keys the editor's window doesn't hear. In the capture phase, as menus and
 * dialogs stop keys on their way up, and before the shortcuts', whose F6 moves the focus in the
 * same phase. Returns what stops it.
 */
export function watchMovingKeys(target: Window): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    heard += 1;
    moving = MOVING_KEYS.has(event.key);
    if (!moving) return;
    const key = heard;
    // Radix moves the focus inside a group in a timer it sets while the key is answered: this ends
    // one timer after that one, in order, however slow the machine.
    setTimeout(() =>
      setTimeout(() => {
        if (heard === key) moving = false;
      }),
    );
  };
  const onPointerDown = () => {
    heard += 1;
    moving = false;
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
