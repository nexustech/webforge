/** Find and Replace (6.2, `apps/desktop/src/renderer/find/`). */
export const find = {
  "findReplace.panelTitle": "Find and Replace",
  "findReplace.command": "Find and Replace…",
  "findReplace.find": "Find",
  "findReplace.replaceWith": "Replace with",
  "findReplace.matchCase": "Match case",
  "findReplace.wholeWords": "Whole words",
  "findReplace.replaceAll": "Replace All",
  "findReplace.replaceOne": "Replace",
  // A match's own Replace button: on a page, or in another group by its heading ("Footer").
  "findReplace.replaceOneLabel": "Replace in “{text}” on “{page}”",
  "findReplace.replaceOneLabelIn": "Replace in “{text}” ({group})",
  "findReplace.inField": "{element} · {field}",
  "findReplace.menuItem": "Menu {kind}",
  "findReplace.status.empty":
    "Type the text to find on every page, in the Header, Footer and menu, in shared sections and in Site Settings.",
  "findReplace.status.none": "Nothing found.",
  // Why Replace All is off with nothing found (UR-11); the status line says "Nothing found." alone.
  "findReplace.replaceAll.none": "Nothing found: try other words.",
  // Why Replace All is off before anything is typed (#1677); after, it's "Nothing found."
  "findReplace.replaceAll.empty": "Nothing to find yet: type the text to find first.",
  "findReplace.status.found": "{matches} in {places}",
  "findReplace.matches.one": "1 match",
  "findReplace.matches.other": "{count} matches",
  "findReplace.places.one": "1 place",
  "findReplace.places.other": "{count} places",
  "findReplace.group.header": "Header",
  "findReplace.group.footer": "Footer",
  "findReplace.group.menu": "Menu",
  "findReplace.group.settings": "Site Settings",
  "findReplace.group.shared": "Shared section “{name}”",
  "findReplace.group.design": "The design of “{name}”",
  "findReplace.confirm.action": "Replace “{find}” with “{replace}” Everywhere?",
  "findReplace.history.replacedOne": "Replaced “{find}” with “{replace}”",
  "findReplace.history.replacedAll.one": "Replaced “{find}” with “{replace}” in 1 place",
  "findReplace.history.replacedAll.other": "Replaced “{find}” with “{replace}” in {count} places",
} as const;
