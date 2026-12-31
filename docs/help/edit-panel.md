---

id: edit-panel
title: The Edit panel
summary: Change the selected section or element's content and options, on every device or just one.
related: [styling, sections, elements, editing-on-the-page]
updated: 2026-12-31
---

# The Edit panel

The **Edit** panel, the first tab of the right column, shows the options of whatever you've selected. It has up to three tabs:

- **Content:** words, images, links, icons and lists of items.
- **Style:** layout, colours, sizes, spacing and animation. See [Styling](styling.md).
- **Advanced:** only in Advanced mode. See [Advanced options](#advanced-options).

In Content mode, only the Content tab is shown. An item with no style of its own, such as a List's item, an FAQ's question or a column, has no Style tab either: it's styled through what holds it, so select the List, the FAQ or the Columns to style it.

## Finding an option

- **Search options**, at the top, finds an option by name, opens its group and highlights it.
- Options sit in groups, such as _Text_, _Image_, _Spacing_ and _Appearance_. Click a group's title to fold or open it. Ctrl+Enter (Cmd+Enter on a Mac) on a title opens or folds every group.
- A group's title turns the highlight colour when something in it has been changed from the usual.
- In a narrow column, a choice too long for its box, such as _Page colours_, ends in "…". Point at it, or press Tab to reach it, to read it whole.

## Lists of items

Sections such as a Gallery, an FAQ or Pricing hold a list of items, in the Content tab. Each item's row shows its first text: click it to open the item. If the text is too long for the row, point at it, or press Tab to reach it, to read it whole.

To change the list:

- **Add** puts a new item at the end;
- the arrows move an item up or down;
- the bin deletes it.

You can also select an item on the page and edit it there. For an FAQ's answers and an Accordion's texts, do that: the item's **Answer** or **Text** is then in the Content tab, with bold, links and lists above it, so you can change it while the item is closed.

## Resetting

On the Style tab, a small dot beside an option's name means it's set on this item rather than coming from the theme, and the words under it say so. A group's title has the dot too when an option in it is set here.

- Right-click an option's name and choose **Reset to Default**, or **Reset to Theme's Look** where the option comes from the theme.
- Right-click a group's title and choose **Reset Group to Default**.

A Reset in these menus is greyed out where it can't put anything back: the option is already the default, or it can't be changed for now (an option greyed out for a reason, such as Hover speed with no hover effect chosen). Point at the Reset, or move to it with the arrow keys, to see why, such as "Already the default."

On a Mac, Cmd+Esc resets the option or group you're on.

## Copying a group to another item

Beside each group's title are **Copy**, **Paste** and **Reset** buttons, faint until you point at the title. Copy a group, such as _Spacing_, select another item, and paste it there. It's one step you can undo.

## Different on each device

Many options can be different on Desktop, Tablet and Mobile. Columns side by side on a computer can sit one under another on a phone, for example.

- Desktop's setting applies everywhere unless you change it for a smaller device.
- To change an option for Tablet or Mobile only, switch the canvas to that device and change it there.
- A **dot** beside the option shows its state:
  - **grey:** this device uses Desktop's setting;
  - **highlight colour:** it has its own setting. Click the dot to go back to Desktop's.
- The small arrow beside an option shows its setting on every device at once.

## Where a value comes from

Some options show where their value comes from, such as _Same as the theme's look for Button_ or _Same as theme (Corners: Large)_. Click it to see that part of the [theme](themes.md).

## Advanced options

In Advanced mode, the **Advanced** tab adds:

- **CSS classes**, with suggestions as you type and **Browse Classes…** to look through them all by kind. {appName} warns about a class it doesn't know and suggests the nearest one. If the list couldn't be read, it says so and the button says **Try Again**: you can still type a class.
- **Anchor ID:** a name for linking straight to this item, such as `opening-times`. Links to a section make one for you.
- **Attributes:** extra HTML attributes such as `data-…`, `aria-…`, `role` or `title`.
- **The item's CSS:** the HTML and CSS {appName} writes for this item, to read and copy. For CSS of your own, **Open Stylesheet** opens [the Stylesheet panel](stylesheet.md).
