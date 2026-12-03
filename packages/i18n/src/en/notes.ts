/** The Notes area (`apps/desktop/src/renderer/notes/`): notes on elements (UX-17, #868). */
export const notes = {
  // The commands, in the Edit menu, the command box and the element menu.
  "notes.add": "Add Note…",
  "notes.edit": "Edit Note…",
  "notes.resolveCommand": "Resolve Note",
  // Why Resolve Note is disabled (#1010).
  "notes.resolve.none": "No note here: select something with a note to resolve it.",
  // The dialog.
  "notes.title": "Note on {item}",
  "notes.description":
    "Only for you: it's never on your website. Site Check lists it until you resolve it.",
  "notes.field": "Note",
  // words: a real photograph the person will supply, not the app's Image
  "notes.placeholder": "Swap this photo before launch",
  "notes.help": "Empty it and save to resolve the note.",
  "notes.save": "Save",
  // Undo steps.
  "notes.history.added": "Added a note to {item}",
  "notes.history.changed": "Changed the note on {item}",
  "notes.history.resolved": "Resolved the note on {item}",
  // Layers' marker on a row with a note.
  "notes.marker": "has a note",
} as const;
