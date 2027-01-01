/**
 * Reviewing a section or an element an AI wrote (C12, #2170,
 * `apps/desktop/src/renderer/component-review/`), beside `componentImport`'s words for keeping any
 * component's code. "Component" is kept out of the main interface, as there.
 */
export const componentReview = {
  // Who wrote it, as a sentence starts with them; an AI app is its own name.
  "componentReview.assistant": "The assistant",
  // {who}: "The assistant", "Claude", or "The assistant and Claude".
  "componentReview.made": "{who} made this.",
  "componentReview.kept": "{who} changed this. You'd kept the code it had before.",
  "componentReview.theirs":
    "{who} changed this, but the rest of its code came with your site, and you haven't kept that.",
  "componentReview.besideTheirs":
    "Your site also came with code you haven't kept, and some of it may have been used in this.",
  "componentReview.changed": "This has changed since you opened it. Here's the new one.",
  "componentReview.preview": "Preview",
  "componentReview.drawing": "Drawing “{name}”…",
  "componentReview.notDrawn":
    "{appName} couldn't draw this, so you can't keep its code. Ask the AI to fix it, or discard it.",
  "componentReview.notDrawn.again": "{appName} couldn't draw this just now. Try again.",
  // It hung or crashed, as a busy computer can make a sound one do.
  "componentReview.notDrawn.perhaps":
    "{appName} couldn't draw this. Try again and, if it still can't, ask the AI to fix it.",
  "componentReview.tryAgain": "Try Again",
  "componentReview.pastEdge":
    "On a phone, part of this is past the edge of the screen, and a visitor can't scroll to it.",
  "componentReview.warnings": "Check these before you keep it",
  "componentReview.warningsBody":
    "You can still keep it, but it may not look or work as you expect. You can ask the AI to fix it.",
  "componentReview.discard": "Discard",
  // Why a button is off.
  "componentReview.drawing.reason": "Being drawn: wait until you can see it.",
  "componentReview.notDrawn.reason": "It couldn't be drawn: ask the AI to fix it, or discard it.",
  "componentReview.notDrawn.again.reason": "It couldn't be drawn: choose Try Again.",
  "componentReview.checking.reason": "Finding out what it was before: wait a moment.",
  "componentReview.unknown.reason":
    "What it was before couldn't be found: close this, then open it again.",
  "componentReview.keep.reason": "Keeping the code: wait for it to finish.",
  "componentReview.discard.reason": "Discarding it: wait for it to finish.",
  "componentReview.failed.keep":
    "{appName} couldn't remember that you trust this code, so it isn't kept. Try again.",
  "componentReview.failed.discard":
    "{appName} couldn't discard this, and your site hasn't changed. Try again.",
  // Discard put back the code from before an AI changed it.
  "componentReview.putBack": "“{name}” has its earlier code back.",
  "componentReview.putBack.losing":
    "“{name}” has its earlier code back. What your pages had in {fields} didn't come back: to get it back, go to before the change in Undo History.",
  // Said after either, of what was put in a part only the newer code had.
  "componentReview.putBack.going":
    "What your pages had in {fields} went with the newer code: Undo brings it back.",
  // Under the assistant's reply that wrote it.
  "componentReview.open": "Review “{name}”…",
} as const;
