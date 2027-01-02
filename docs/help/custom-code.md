---

id: custom-code
title: Custom Code
summary: Add your own HTML, CSS or JavaScript, and what {appName} asks when code comes from somewhere else.
components: [CustomCode]
related: [elements, site-settings, edit-panel, export, stylesheet]
updated: 2027-01-02
---

# Custom Code

Most sites never need code. When you do (for a widget a booking service gave you, say, or a style {appName} doesn't offer), Advanced mode lets you add your own. Turn it on with **View › Use Advanced Mode**.

Your code goes into your website exactly as you write it. {appName} can't check it, so a mistake in it can break your pages.

## The Custom Code element

The **Custom Code** element, in the Add panel's **Advanced** group, places your own HTML on a page, wherever you put it. The editor shows the HTML without its scripts, styles or anything from the web; your website runs them. Use [Preview](preview.md) to see it working.

Select it and write its code in the Edit panel. The page shows it as you type, and each pause in your typing is one step for **Undo**. For more room, drag the box's bottom corner, or choose **Open in a Larger Editor…**: there, nothing changes until you choose **Save**.

## Writing code

In Advanced mode, each box for code numbers its lines and colours its parts, and helps as you type. It suggests:

- HTML tags and what they take, CSS properties, and JavaScript's own words;
- your site's classes in a `class`, and your sections' anchors after `#` in a link;
- the same classes and anchors in a script, in text that starts with `.` or `#`, and in the stylesheet, with your theme's variables too.

Choose a suggestion with the arrow keys and Enter, or press Esc to close them. Ctrl+Space shows them when you want them.

It underlines what may be wrong, and writes the most serious one under the box with its line:

- a tag that isn't closed, or is closed in the wrong place, such as a `<div>` without its `</div>`. It waits until you leave the line;
- a file from another website: [Site Check](site-check.md) would stop your site being exported with it. The mark goes once you allow its address in Settings. Only `https://` addresses can be allowed, so change one that starts with `http://` first;
- in the stylesheet, what [the Stylesheet panel](stylesheet.md#writing-css) underlines.

F8 goes to the next one. None of them stops you saving. Tab moves on to the next control, as in any other box.

## Code for every page

**File › Settings…**, then **Custom Code** under _This site_ (or **Custom Code…** in Search Commands), holds code for the whole site. It's there in Advanced mode, or once the site has code:

- **Stylesheet (custom.css):** CSS of your own. The [Stylesheet panel](stylesheet.md) shows it on the page as you type.
- **Script (custom.js):** JavaScript of your own. It never runs in the editor.
- **HTML in every page's head**, and **HTML at the end of every page**.
- **Allowed outside addresses:** your website loads nothing from other websites, so it works from any folder or host. If your code must load a file from another website, add that website's `https://` address here. Otherwise [Site Check](site-check.md) lists the file as a Must fix, and can keep a copy of it with your site instead. An address that isn't a web address starting with `https://` is marked, with what to change, as you move on from it or when you save.

**Save** changes only the boxes you changed. If an [AI app](ai-apps.md) changes another while Settings is open, its code stays, and {appName} still asks you about it before you preview or export.

## Code from somewhere else

Code runs for everyone who visits your website. Before you preview or export a site whose code was written somewhere other than in {appName} on this computer, {appName} asks first. That includes code in a site someone sent you, code you pasted in, and the code of a section or element made for your site. It lists each piece of code and offers:

- **Keep the Code:** you trust where it came from. {appName} won't ask about it again on this computer.
- **Leave It Out:** builds your site without it, this time.
- **Review:** shows you the code first.

The Stylesheet counts as code when it can load files (with `url()`, `image-set()` or `@import`) or add words to your pages (with `content:`, a list's markers in quotes, or `@counter-style`), as either could change what visitors see or tell another website they visited. CSS that only changes colours, sizes and spacing is never asked about.

To keep the code of one section or element made for your site without previewing or exporting, click it on the page and choose **Keep the Code…** in the Edit panel. One an AI made is [shown to you first](elements.md#reviewing-what-an-ai-made). See [On another computer](elements.md#on-another-computer).

Code you type into {appName} yourself never needs this.
