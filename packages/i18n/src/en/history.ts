/** Undo step labels (D2): verb + item name (stream C). */
export const history = {
  "history.added": "Added {item}",
  "history.moved": "Moved {item}",
  "history.deleted": "Deleted {item}",
  "history.duplicated": "Duplicated {item}",
  "history.splitText": "Split {item}",
  // Several selected elements at once (1.31), by count: one element is named instead, by the keys
  // above. plural("history.deletedCount", n) picks one or other (B10, #1754).
  "history.deletedCount.one": "Deleted {count} element",
  "history.deletedCount.other": "Deleted {count} elements",
  "history.duplicatedCount.one": "Duplicated {count} element",
  "history.duplicatedCount.other": "Duplicated {count} elements",
  "history.movedCount.one": "Moved {count} element",
  "history.movedCount.other": "Moved {count} elements",
  "history.hidCount.one": "Kept {count} element off your website",
  "history.hidCount.other": "Kept {count} elements off your website",
  "history.showedCount.one": "Showed {count} element",
  "history.showedCount.other": "Showed {count} elements",
  "history.editedText": "Edited {item} text",
  // For components with several text fields: "Edited Hero button text".
  "history.editedField": "Edited {item} {field}",
  "history.changed": "Changed {item} {field}",
  // What a change to an image field set (#1370): "Changed Hero alt text", and for a field named
  // like its element, "Changed Image picture" rather than "Changed Image image".
  "history.part.alt": "alt text",
  // The same of a picture in a list's item, which may have two: "Changed Member photo alt text".
  "history.part.altOf": "{field} alt text",
  // words: an Image's own picture: "Changed Image picture", not "Changed Image image"
  "history.part.picture": "picture",
  "history.pastedStyle": "Pasted style on {item}",
  // An option group's values, copied from another element (SP-7): "Pasted Spacing on Heading".
  "history.pastedGroup": "Pasted {group} on {item}",
  // Apply Look to Every… (2.27, ST-4): "Applied the Button look to 12 others".
  "history.appliedLook.one": "Applied the {item} look to 1 other",
  "history.appliedLook.other": "Applied the {item} look to {count} others",
  // A value set for one device only (F-ED-4): "Changed Section padding on Mobile".
  "history.changedOn": "Changed {item} {field} on {device}",
  // The device's own value dropped, so it uses Desktop's again.
  "history.resetOn": "Reset {item} {field} on {device}",
  // Back to the component's default (UX-13): "Reset Heading size", "Reset Section spacing".
  "history.reset": "Reset {item} {field}",
  // An option group's changed fields (UX-13): "Reset Spacing on Heading".
  "history.resetGroup": "Reset {group} on {item}",
  // On Tablet or Mobile, the group's values for that device (F-ED-4): "Reset Section spacing on
  // Mobile".
  "history.resetGroupOn": "Reset {item} {group} on {device}",
  "history.changedPage": "Changed page settings",
  // The Advanced tab's fields, as {field} names them: "Changed Heading CSS classes".
  "history.field.className": "CSS classes",
  "history.field.anchorId": "anchor ID",
  "history.field.attributes": "attributes",
  "history.editedPage": "Edited page",
  // An element of the shared Header or Footer, used as {item} above (F-ED-7).
  "history.sharedItem": "shared {item}",
  // An edit inside a linked copy of a shared section (1.29, F-ED-23).
  "history.editedSharedSection": "Edited shared section “{name}”",
  "history.addedSharedCopy": "Added a copy of “{name}”",
  "history.savedSharedSection": "Saved “{name}” as a shared section",
  "history.detachedSharedSection": "Detached “{name}”",
  "history.renamedSharedSection": "Renamed “{name}” to “{newName}”",
  "history.deletedSharedSection": "Deleted shared section “{name}”",
  // One of the site's own components, by the name it has (C1, #2159). No noun: the glossary keeps
  // "component" out of the main interface, and "Made for your site" is what they're under (C7).
  "history.addedComponent": "Added “{name}”",
  "history.addedComponentToPanel": "Added “{name}” to the Add panel",
  "history.replacedComponent": "Replaced “{name}” from a file",
  "history.changedComponent": "Changed “{name}”",
  // Discard, for one an AI changed (C12, #2170): its code from before the AI did.
  "history.putBackComponent": "Put back the earlier “{name}”",
  "history.deletedComponent": "Deleted “{name}”",
  // With every use of it, wherever it is on the site.
  "history.deletedComponentUsed.one": "Deleted “{name}” and its {count} use",
  "history.deletedComponentUsed.other": "Deleted “{name}” and its {count} uses",
  // An element the user named in Layers, used as {item} above.
  "history.namedItem": "“{name}”",
} as const;
