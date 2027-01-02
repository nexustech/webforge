/** The editor of the site's own code (CT-8, #1223, `apps/desktop/src/renderer/code-editor/`). */
export const codeEditor = {
  "codeEditor.complete.anchor": "Section anchor",
  "codeEditor.lint.invalid": "This isn't valid CSS. Check the line marked.",
  "codeEditor.lint.variable": "The theme has no variable “{name}”.",
  "codeEditor.lint.external":
    "A file from another website: your site won't work offline. Site Check can keep a copy with your site.",
  // A script's: a copy can't be kept for it.
  "codeEditor.lint.externalScript":
    "A file from another website: your site won't work offline. Remove it, or allow its address in Settings, under Custom Code.",
  "codeEditor.lint.unused": "Nothing on your site has this class or id.",
} as const;
