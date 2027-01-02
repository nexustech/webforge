/** The editor of the site's own code (CT-8, #1223, `apps/desktop/src/renderer/code-editor/`). */
export const codeEditor = {
  // Under the box: the first thing marked in it.
  "codeEditor.problem": "Line {line}: {message}",
  "codeEditor.larger": "Open in a Larger Editor…",
  // The larger editor's dialog, its element's name and field: "Custom Code: HTML".
  "codeEditor.larger.title": "{item}: {field}",
  "codeEditor.larger.description":
    "Your code goes into your website as you write it. Nothing changes until you save.",
  "codeEditor.larger.save": "Save",
  "codeEditor.larger.gone":
    "This element isn't on your site any more. Copy the code if you want to keep it, then cancel.",
  "codeEditor.complete.anchor": "Section anchor",
  "codeEditor.lint.invalid": "This isn't valid CSS. Check the line marked.",
  "codeEditor.lint.variable": "The theme has no variable “{name}”.",
  "codeEditor.lint.external":
    "A file from another website: your site won't work offline. Site Check can keep a copy with your site.",
  // One no copy can be kept of: a script's, a frame, or one at an http:// address.
  "codeEditor.lint.externalOnly":
    "A file from another website: your site won't work offline. Remove it, or allow its address in Settings, under Custom Code.",
  "codeEditor.lint.unclosed": "This {tag} isn't closed in this code.",
  "codeEditor.lint.unused": "Nothing on your site has this class or id.",
} as const;
