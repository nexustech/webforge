---

id: undo-and-history
title: Undo and Undo History
summary: Take back any change, or jump back several steps at once.
related: [version-history, saving-and-backups, editing-on-the-page]
updated: 2027-01-02
---

# Undo and Undo History

Every change you make to your site can be undone: text, images, pages, the theme, Site Settings. Each step has a name that says what changed, such as "Changed Heading size" or "Deleted page 'Events'". A change to an image's alt text is named for it, such as "Changed Image alt text", and a new image in an Image as "Changed Image picture".

- **Undo:** the **Undo** button in the title bar, **Edit › Undo**, or Ctrl+Z (Cmd+Z on a Mac). **Edit › Undo** names the step it will undo, such as "Undo Changed Heading size", and so does the button when you hover over it. The command box names it too.
- **Redo:** the **Redo** button, **Edit › Redo**, or Ctrl+Shift+Z or Ctrl+Y (Cmd+Shift+Z or Cmd+Y on a Mac). It names its step too.
- **Undo several steps:** click a step in [Undo History](#the-undo-history-panel). That step stays, and every step after it is undone. To undo that step as well, click the one below it.

With a dialog such as Settings open, Undo and Redo work on the text you're typing in it, and never change your site behind it. **Theme Studio** and [**Style This…**](styling.md#style-this) change your site as you go, so when you aren't typing there, they undo and redo those changes.

After you delete something, an **Undo** button also appears for a few seconds, in a notice at the bottom of the window. From the keyboard, press **Alt+T** (**Option+T** on a Mac) to go to it, then **Tab** to **Undo** and press **Enter**: with a dialog such as Theme Studio or Settings open too. The notice stays while you're in it, as it does while the pointer is on it, and goes soon after you leave it. If you press **Undo** once those few seconds are over, and other changes have been made since, nothing is undone and a message says so: go back in Undo History instead. **Tab** on past the notice goes back to where you were.

If links on your site went to what you deleted, the notice says so and stays until you close it, or until none of those links is left. See [Links left behind](links.md#links-left-behind).

## The Undo History panel

**Undo History**, the tab beside the Add panel (a clock with an arrow), opens from **View › Undo History** too. It lists your recent steps since you opened the site, up to the last 200, newest at the top. The step you're at is ticked; steps you've undone are greyed out. Click any step to go back, or forward, to that moment. A step too long for the panel ends in “…”: point at it, or move to it from the keyboard, to read it whole. {appName} also shows the page you were on and selects what you were working on.

From the keyboard, **Tab** goes to the list at the step you're at, and the next **Tab** leaves it. **↑** and **↓** move between steps, **Home** and **End** go to the newest and the oldest, and **Enter** goes to the step.

Undo History lasts until you close the site. To go back further, use [Version History](version-history.md).

## Changes that reach other pages

Some changes reach other pages, such as switching the theme, deleting a page, or giving every Button on the site the same look with **Apply Look to Every ‹item› on the Site**. {appName} says how many pages will change and asks first. Each is still one step you can undo.

Choosing to [keep a section's or an element's code](elements.md#adding-one-from-a-file) isn't a step. Undo takes out one you've just added from a file, or brings back the one it replaced, but {appName} still remembers that you trust its code.

To stop these questions, tick **Don't ask me again** in one, or turn off **Ask before changes that reach beyond this page** in [Settings](settings.md#interface). Each change is then made at once, and a message says what changed, with **Undo** to take it back. A change Undo can't bring back still asks.
