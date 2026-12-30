/**
 * Adding a section or an element from a file (C7, #2165,
 * `apps/desktop/src/renderer/component-import/`): the glossary keeps "component" out of the main
 * interface, so it's never the word for one here.
 */
export const componentImport = {
  "componentImport.command": "Add from a File…",
  "componentImport.tooltip":
    "Add a section or an element someone made for your site, from its code file",
  // The system's file dialog.
  "componentImport.chooseTitle": "Add from a File",
  "componentImport.fileType": "Code files",
  "componentImport.title": "Add from a File",
  "componentImport.checking": "Checking “{file}”…",
  // Refused as it's read, before any of it is checked.
  "componentImport.file.kind": "“{file}” can't be added. Choose a .tsx or .txt file.",
  "componentImport.file.too-large":
    "“{file}” is too long to be a section or an element. Ask whoever made it for a shorter one.",
  "componentImport.file.not-text":
    "“{file}” isn't plain text, so it can't be read. Ask whoever made it for a .tsx file.",
  "componentImport.file.empty": "“{file}” is empty. Choose another file.",
  "componentImport.file.unreadable":
    "“{file}” couldn't be opened. Check that it's still there and that you can open it, then try again.",
  // Refused by the check (C8).
  "componentImport.refused":
    "This file can't be added. It has mistakes that whoever made it needs to fix. Copy the list to send to them.",
  "componentImport.problems": "What needs to be fixed",
  "componentImport.line": "Line {line}",
  "componentImport.atLine": "Line {line}: {problem}",
  "componentImport.details": "The code says: {details}",
  "componentImport.copyList": "Copy the List",
  "componentImport.copied": "Copied",
  "componentImport.copyFailed": "The list couldn't be copied. Try again.",
  "componentImport.chooseAnother": "Choose Another File…",
  // Passed: what is added, what to look at first, and what keeping its code means.
  "componentImport.passed.section": "“{name}” is a section. It will be in the Add panel.",
  "componentImport.passed.element": "“{name}” is an element. It will be in the Add panel.",
  "componentImport.warnings": "Check these before you add it",
  "componentImport.warningsBody":
    "You can still add it, but it may not look or work as you expect. Whoever made it can fix it.",
  "componentImport.trust":
    "Keep the code only if you trust whoever made it. {appName} runs it on this computer to draw it, sealed off from your files and the internet. Your visitors get the finished page, with none of this code.",
  "componentImport.keepAndAdd": "Keep the Code and Add",
  "componentImport.adding": "Adding “{name}”…",
  "componentImport.trustFailed":
    "{appName} couldn't remember that you trust this code, so nothing was added. Try again.",
  "componentImport.failed": "{appName} couldn't check this file, so nothing was added. Try again.",
  "componentImport.failed.pick": "{appName} couldn't open a file. Try again.",
  "componentImport.failed.add":
    "{appName} couldn't add this, and your site hasn't changed. Try again.",
  "componentImport.tryAgain": "Try Again",
  // The site has it already, or has another by its name.
  "componentImport.already":
    "“{name}” is already in this site. It's in the Add panel, under Made for your site.",
  "componentImport.alreadyUntrusted":
    "“{name}” is already in this site, but its code hasn't been kept on this computer, so it isn't drawn.",
  "componentImport.sameName.section":
    "This site already has a section called “{name}”, made from other code. Delete that one from the Add panel first, or ask whoever made this file to give it another name.",
  "componentImport.sameName.element":
    "This site already has an element called “{name}”, made from other code. Delete that one from the Add panel first, or ask whoever made this file to give it another name.",
  // Keep the Code… for one that came with the site (Edit panel).
  "componentImport.keep.notice": "This isn't drawn, as its code hasn't been kept on this computer.",
  "componentImport.keep.command": "Keep the Code…",
  "componentImport.keep.title": "Keep the Code in “{name}”?",
  "componentImport.keep.after": "The page shows it once you do.",
  "componentImport.keep.confirm": "Keep the Code",
  "componentImport.keep.cancel": "Not Now",
  "componentImport.keep.changed":
    "The code has changed since you were asked, so it wasn't kept. Choose Keep the Code… again if you trust it.",
} as const;
