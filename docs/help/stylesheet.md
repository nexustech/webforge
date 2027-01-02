---

id: stylesheet
title: The Stylesheet panel
summary: Write CSS of your own for your site, with suggestions, warnings and a live view on the page.
related: [custom-code, edit-panel, styling, site-check]
updated: 2027-01-02
---

# The Stylesheet panel

Your site's own stylesheet (`custom.css`) holds CSS you write yourself, for a look {appName}'s Style options don't give. It's an Advanced mode feature: turn that on with **View › Use Advanced Mode**.

In Advanced mode, open it with **Site › Stylesheet**, or the **Stylesheet** tab at the bottom of the window, beside Site Check. The **Open Stylesheet** link in an item's CSS tab opens it too.

## Writing CSS

What you type shows on the page as you type it. Your stylesheet comes after {appName}'s own, so your rules win where they overlap, and a new theme still changes everything you haven't styled yourself. Colours chosen in an item's **Style** tab win over your rules, though.

That includes the text's colour on a **Background**, which {appName} sets so it can be read. Not even `!important` changes it: choose a **Text colour** in the Style tab, or move the item's look to CSS with **Move This Look to CSS**.

As you type, the panel suggests:

- your theme's variables inside `var(`, such as `var(--color-primary)`: CSS that uses them follows your theme's colours, corners and fonts;
- the classes your site uses after `.`, and every class {appName}'s styles have;
- your sections' anchors after `#`.

It underlines:

- what isn't valid CSS;
- a variable your theme doesn't have, often a typing slip;
- a file from another website, such as a font or image: your site wouldn't work offline. [Site Check](site-check.md) can keep a copy with your site;
- a rule for a class or id nothing on your site has, faintly.

Each pause in your typing is one step for **Undo** (Ctrl+Z, Cmd+Z on a Mac), named _Edited site CSS_.

## Styling one element

Select an element on the page, then:

Both buttons work on the element selected on the page: with nothing selected they're greyed out, and say so when you point at them or reach them with Tab.

- **Target This Element** adds a rule for it at the end of your stylesheet, ready to type into. An element with an **Anchor ID** is styled by it (`#opening-times`): if you change the anchor later, change it in your stylesheet too, as only links follow it. Any other element gets a class named after it, added to its **CSS classes** in the Advanced tab (`.opening-times`), and numbered (`.heading-2`) when {appName}'s styles or your site already use that name. A copy of the element, made with **Duplicate** or Copy and Paste, keeps the class, so it keeps the look too; an anchor isn't copied.
- **Move This Look to CSS** turns the element's own Style settings, such as its colours, corners and border, into a rule in your stylesheet, and clears them from its Style tab. The rule uses your theme's variables, so it still follows your theme. Settings that style a part inside the element, such as a section's title, stay in its Style tab. So do its text colour and background when moving them would change how the page looks: when the text in a card, a form field or a tab on it goes by them, or the Header joined to it, or when your theme gives every item of its kind colours that would come back. On a see-through background, the rule keeps the text's colour for what's behind the element now: check that it can still be read after you move the element to another section, or change that section's background.

Both are one step for Undo.

## The same stylesheet elsewhere

**File › Settings…**, then **Custom Code**, shows the stylesheet too, as **Stylesheet (custom.css)**, with your site's other code, in the same kind of editor. Changes you make there wait for **Save**. See [Custom Code](custom-code.md).

[Site Check](site-check.md) lists a rule that styles nothing on your site as a Tip, and a file from another website as a Must fix.
