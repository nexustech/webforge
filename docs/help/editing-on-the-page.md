---

id: editing-on-the-page
title: Editing on the page
summary: Select, type, move, copy and delete sections and elements right on the page.
related: [the-editor, edit-panel, layers, styling, links, keyboard-shortcuts]
updated: 2027-01-02
---

# Editing on the page

## Selecting

- **Click** a section or element to select it. A blue outline appears around it and a small bar of buttons beside it, and the [Edit panel](edit-panel.md) shows its options.
- **Ctrl+click** (Cmd+click on a Mac) or **Shift+click** adds an item to the selection, or takes it out. With several items selected you can delete, duplicate, move them, or keep them off your website, together.
- The line above the page shows where the selection sits, such as _Page › Hero › Button_. Click any step to select it.
- From the keyboard:
  - **↑** and **↓** select the previous or next item.
  - **Ctrl+↑** selects what contains the item, and **Ctrl+↓** selects the first thing inside it.
  - **Ctrl+←** and **Ctrl+→** move between items side by side.

## The bar on the selected item

The bar sits just above the item, or below it when there's no room above. For an item taller than the page you can see, it sits at the top or bottom edge of the page. It stays clear of the item's own text where it can, as you scroll and as you type. When the item is scrolled out of sight, its bar goes with it. On a page shown narrower than the bar, such as a zoomed-out page while you type, the bar wraps onto more rows, so every button stays on the page. On a page shown wider than the canvas, such as at 100% in a small window, the bar stays in the part you can see, also as you scroll sideways, so you never have to scroll to reach its buttons.

Hover over a button on the bar, the + beside a section, a handle or a button on the text toolbar to see what it does. When a button is greyed out, that also says why: **Move up** is off on the first item, for example.

| Button                         | What it does                                                                                                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Select the surrounding element | Selects what contains this item                                                                                                                                                      |
| Drag to reorder                | Drag it somewhere else on the page                                                                                                                                                   |
| Move up · Move down            | Moves it before or after its neighbour                                                                                                                                               |
| Edit                           | Starts typing in its text, or chooses another image for an Image                                                                                                                     |
| Style                          | Opens [Style this…](styling.md#style-this)                                                                                                                                           |
| Don't publish · Show           | Keeps it off your website without deleting it, dimmed here. To hide it only while you edit, use [Layers](layers.md)                                                                  |
| Duplicate                      | Places a copy just after it                                                                                                                                                          |
| Delete                         | Removes it. _Undo_ appears for a few seconds, or longer if [links went to it](links.md#links-left-behind). On a Mac the key is Cmd+Delete; the delete key on its own clears the text |

## Changing text

Click a text item where you want to type, and type. Or select an item and start typing to add to the end of the text; **Backspace** clears it first. **Enter**, or **Edit** on its bar, puts the caret at the end without typing anything. On an item with no text of its own, such as an image, Backspace deletes it.

While you type, a small toolbar offers:

- **Bold**, **Italic** and **Underline**;
- **Highlight** and **Text colour**, from your theme's colours;
- **Link…** and **Remove link** (see [Links](links.md));
- bulleted and numbered lists;
- alignment;
- **Rewrite…**, while the assistant is on: a friendlier or shorter version of the selected text, or its spelling and grammar fixed, for you to check first (see [Rewriting text](assistant.md#rewriting-text)).

**Link…** and **Rewrite…** work on the words you select, so they're greyed out until you select some. With the caret in a link, **Link…** changes that link and **Remove link** takes it away; elsewhere, **Remove link** is greyed out.

If something else changes the text you've been typing in, such as _Undo_ at the top of the window or [Find and Replace](find-and-replace.md), the toolbar goes away. Click in the text to bring it back.

Keys while typing:

- **Shift+Enter** starts a new line.
- **Alt+Enter** splits the text into two elements.
- **Shift+Space** types a space that never breaks across lines, for "10 am" or "£ 5".
- Several spaces in a row stay, here and on your site. This works in the Edit panel too.

A title breaks into lines of about the same length, and a paragraph avoids ending with one word on a line of its own. So a word can move to another line as you type. Each web browser breaks lines in its own way, so a visitor's can differ a little from what you see here.

Right-click while typing to see spelling suggestions.

## Adding

- **A section:** hover over a section and click the **+** beside it, then choose from the Add panel. Or use the [Add panel](add-panel.md) itself.
- **An element:** select a section, then click an element in the Add panel, or drag it into the section.

## Moving and copying

- **Drag** an item to move it. Hold **Ctrl** (Cmd on a Mac) while you drag to drop a copy instead.
- **Move up** and **Move down** are on the bar, and on Ctrl+Alt+↑ and Ctrl+Alt+↓. On Windows, Alt+↑ and Alt+↓ work too.
- **Cut**, **Copy** and **Paste** (Ctrl+X, Ctrl+C, Ctrl+V) work on whole sections and elements, even between two of your sites. Pasted in another site, they bring the images they show and the files they link to, which join that site's [Media](media.md).
- **Duplicate** (Ctrl+D) places a copy just after the item.

## Spacing and sizes

When a section or element is selected, drag the handles on its edges to change its **Space inside** (padding) and **Space outside** (margin). On an image, the side handles change its width. Each drag is one step you can undo.

To choose a size instead, click a spacing handle without dragging it. A list of sizes opens beside it: _Default_ (the element's own spacing), None, S, M, L and XL. Under them, choose whether the size goes on **This Side**, on the side across from it too (**Top and Bottom** or **Left and Right**), or on **Every Side**. Holding Shift as you click starts it at the side across too; Ctrl+Shift (Cmd+Shift on a Mac) starts it at every side. Esc closes the list and changes nothing.

In Advanced mode (**View › Use Advanced Mode**, see [The editor](the-editor.md)), the list also has **Size in px…**: choose it, and a box for the size takes the list's place. Above the box, it names the sides it will set, such as _Sets Top and Bottom_, and under it, the sizes it takes: _0 to 400_. Type a whole number in that range and press Enter to set those sides to exactly that many pixels, or press Esc to leave them as they are. A side set this way shows as _Custom (20 px)_ in the list. Dragging its handle keeps the pixels until the side reaches a size, then moves through the sizes as usual. In Simple mode it shows as _Custom_, and choosing a size replaces it; nothing is lost or rounded until you do.

From the keyboard, press Tab from the selected element's toolbar to reach its handles, the arrow keys to move between them, and Enter or Space to open a handle's list of sizes.

Where a side's space inside is too thin to hold its handle at the zoom you're using, the handle sits just outside the edge, or on the edge at the side of the page, so it never covers what you've written.

## The right-click menu

Right-click a section or element, on the page or in [Layers](layers.md), for:

- **Rename** and **Duplicate**. On the page, an element of the Header or Footer is renamed in Layers, and one inside a linked copy of a shared section is renamed once the copy is detached from it: the menu says which under **Rename**. Any item that's greyed out says why under it;
- **Save as Shared Section…**, or **Detach from Shared Section** (see [Header, Footer and shared sections](header-and-footer.md));
- **Select Similar** (every item like this one on the page) and **Select Parent**;
- **Cut**, **Copy**, **Paste** and **Paste as Linked Copy**;
- **Style This…**, **Copy Style**, **Paste Style**, and **Apply Look to Every ‹item› on This Page** or **on the Site** (**Apply Look to All Like It…** when the item has no kind's name to give; see [Styling](styling.md)). The Header and Footer are styled in the Edit panel's **Style** tab instead, so on them **Style This…** and **Apply Look** are greyed out, and so is **Select Similar**, which finds only the page's own items. An item inside another (a List's item, an FAQ's question, a column) is styled through what holds it, so on it **Style This…**, **Copy Style** and **Apply Look** are greyed out too;
- **Add Note…** or **Edit Note…**, and **Resolve Note** (see [Notes](#notes));
- **Help for This Element**, which opens its help page at what it says about that kind of section or element (see [The editor](the-editor.md#help));
- **Delete**.

On the keyboard, Shift+F10 or the menu key opens the same menu.

## Not published

An item set to **Don't publish** stays in your site's file but isn't on your website. On the page it's dimmed, with a **Not published** badge in its top right corner, so it doesn't look like something your visitors will see. The badge is only in the editor: Preview, your website and the images you save of a page don't have it.

- **Put it back:** click the badge to select the item, then click **Show** beside it. It's one step you can undo. In Content mode, which locks the layout, the badge has no **Show**.
- **Items inside it:** they aren't published either, so only the outermost item has a badge. [Layers](layers.md) dims their rows.
- **In a numbered list:** it has no number, and the others are numbered as they will be on your website.
- **Finding them all:** [Site Check](site-check.md#tips) lists each one as a tip, [Publish](publish.md#publishing) says how many your website leaves out, and [Preview](preview.md#drafts-and-things-you-dont-publish) says how many the page does. Each counts a section left out once, as the badges do.
- **The Header or Footer on one page:** _Hide the Header on this page_, in Page Settings, takes it off that page altogether, in the editor too, so there's nothing to badge.

## Notes

A note is a reminder for you on a section or element, such as _Swap this photo before launch_. It's never on your website.

- **Add one:** right-click the item and choose **Add Note…**, or use Edit › Add Note…. Type the note and click **Save**.
- **Where it shows:** the item has a dashed amber outline on the page, and a note icon in [Layers](layers.md); point at the icon to read it. [Site Check](site-check.md) lists every open note under _Tips_.
- **Change or resolve it:** **Edit Note…** opens it again. **Resolve Note**, or emptying it and saving, removes it.

Adding, changing and resolving a note are each one step you can undo.

## Examples

When an AI writes a detail you didn't give it, such as a price, an opening time or a phone number, or when a template's made-up review, person, figure or price comes with your new site, the text is marked as an _example_: it isn't your business's fact yet. It's never marked on your website, but it needs checking before you publish.

- **Where it shows:** the item has a dotted violet outline on the page, unless only its price is an example. Select it, and its bar has an **Example** chip: click it to edit the text. [Site Check](site-check.md) lists every item with examples under **Examples to check**, a section's prices together.
- **Clearing it:** edit the text, and its mark goes in the same step, in every copy of a shared section too. A rewrite of the assistant's that you use keeps the mark, as the words are still the AI's: edit them, or check them. If the example happens to be right, click **This Is Correct** in Site Check.

## Toolbars for some elements

Some items have extra buttons of their own, at the right end of the line above the page that shows where the selected item sits:

- **Heading:** its level, _Title_, _Heading_ or _Subheading_.
- **List:** **Add item** before or after the selected item, or at the end. With the whole List selected, only **At the end** works: the others say to select an item first.
- **Columns:** **Add column**, **Remove last column**, the **Column widths** on the device you're viewing, and **Show column outlines**. In a narrow window it hides its labels (point at a button to see its name), then moves **Show column outlines** into **…**.
- **Header:** in the Mobile view, **Show mobile menu**, to see and edit the menu as it opens on a phone.
- **Footer** and its columns: **Start from** _Simple_, _Columns_ or _Full_, **Add column** and **Remove last column**. See [Header and Footer](header-and-footer.md#header-and-footer).
