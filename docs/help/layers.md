---

id: layers
title: Layers
summary: See everything on the page as a list, and select, reorder, hide, leave off your website and rename it.
related: [editing-on-the-page, header-and-footer, blog, keyboard-shortcuts]
updated: 2027-01-01
---

# Layers

**Layers**, under the Add panel, lists everything on the page in order: the Header, each section and the elements inside it, and the Footer. Selecting in Layers selects on the page, scrolling it into view, and the other way round. Pointing at a row outlines that item on the page.

On a [blog post](blog.md), Layers also lists the blog's design: its sections above the post's own, after the Header, and those below, before the Footer. Renaming, hiding or adding a note to one of them changes the design, so every post shows it. Each change is one step you can undo, such as _Renamed Heading to 'Date' in the design of 'Blog'_.

It's the easiest way to reach something small or hidden, or to see how a page is built.

## What the icons mean

Each row starts with an icon for the kind of item it is, the same one as in the [Add panel](add-panel.md): a megaphone for a Call to action, a star for an Icon. An item this version of {appName} can't show has an empty dashed square.

After it, a row can have:

- **Link:** a linked copy of a [shared section](header-and-footer.md#shared-sections). On the Header and Footer, it means they're on every page; on a blog's design, on every post.
- **Lock:** the item can't be moved or deleted, only changed: the blog design's own sections.
- **Wind:** the item is set to move in as visitors scroll to it: it has an entrance animation, or it's a section following the theme's [Animations](themes.md#animations). What's already on screen as a page opens shows at once, without moving in.
- **Crossed-out name and a crossed-out eye:** the item isn't published. It's dimmed on the page, with a [Not published](editing-on-the-page.md#not-published) badge.
- **Dimmed row:** the item is inside one that isn't published, so it isn't on your website either. Its own eye still says how it shows by itself, for when the item around it is shown again.
- **Name in italics:** the item is hidden while you edit. It isn't on the page in the editor, but it's on your website.
- **Note:** the item has a [note](editing-on-the-page.md#notes). Point at the icon to read it.

## What you can do

- **Select:** click a row. Ctrl+click (Cmd+click on a Mac) adds a row to the selection; Shift+click selects a run of rows.
- **Reorder:** drag a row up or down. Places it can't go are dimmed, with a line saying why. Hold Ctrl (Cmd on a Mac) while dragging to drop a copy, or Ctrl+Shift to place a linked copy of a shared section.
- **Show or hide:** each row has an eye, faint until you point at the row; point at it to see how the item shows now, then click it and choose. While Content mode locks the layout, the eye is greyed out and says so when you point at it:
  - **Show:** on the page and on your website.
  - **Hide While Editing:** out of your way in the editor, still on your website. Use it for something that covers what you're working on, such as a full-width banner.
  - **Don't Publish:** stays in your site's file, dimmed on the page, but isn't on your website. If links go to it, {appName} [says which](links.md#links-left-behind). Not publishing the Header or Footer leaves it off this page only, which is why the Header and Footer can't use **Hide While Editing**: the menu says so under it.
- **Rename:** double-click a name, or press F2. Names are only for you; visitors never see them.
- **Open and close:** the arrow beside a name, or **Expand all** and **Collapse all**.
- **Filter:** type in the box at the bottom to find items by name or kind. Esc clears it. While the list is filtered, every match shows and the arrows beside the names are off.

The toolbar at the bottom has **Move up**, **Move down**, **Duplicate**, **Don't publish**, **Rename** and **Delete**. On an item that isn't published, **Don't publish** becomes **Show**: its eye shows what pressing it does, open to show the item or crossed out to stop publishing it. When the panel is narrow, Rename and the two Expand and Collapse buttons move into the **…** menu at the toolbar's end, as **Rename**, **Expand All** and **Collapse All**. Hover over a greyed-out one to see why: nothing is selected, or Content mode is locking the layout. Right-click a row for the same menu as on the page.

## Keys in Layers

| Keys                 | What they do                          |
| -------------------- | ------------------------------------- |
| ↑                    | Previous row                          |
| ↓                    | Next row                              |
| → ←                  | Open or close a row                   |
| Ctrl+↑               | **Select Parent**                     |
| Ctrl+↓               | **Select First Element Inside**       |
| Ctrl+←               | **Select Previous Element Beside It** |
| Ctrl+→               | **Select Next Element Beside It**     |
| Ctrl+Alt+↑, or Alt+↑ | **Move Up**                           |
| Ctrl+Alt+↓, or Alt+↓ | **Move Down**                         |
| Enter                | Change its text, on the page          |
| F2                   | Rename                                |
| Delete or Backspace  | Delete                                |

On a Mac, use Cmd instead of Ctrl.
