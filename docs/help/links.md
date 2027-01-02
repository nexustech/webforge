---

id: links
title: Links
summary: Link to a page, a section, an email address, a phone number, a website or a file.
related: [editing-on-the-page, elements, media, pages]
updated: 2027-01-01
---

# Links

Buttons, images, menu items and text can link somewhere. To add a link:

- **Buttons, images and other items:** click **Add Link…** in the Edit panel. An image's is its **Image link**, beside **Open larger when clicked**, which it takes the place of.
- **Text:** select some words while typing and press Ctrl+K (Cmd+K on a Mac), or click **Link…** on the text toolbar. The same works in the Edit panel, in an FAQ's **Answer** or an Accordion item's **Text**. If an AI app changes the text while you're choosing, {appName} says your link wasn't saved: select the words again and add it once more.

**Link to** offers five kinds of link:

| Link to         | What it does                                                                                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Page**        | Opens one of your pages. Choose a **Section** too, to go straight to that part of the page, such as the opening hours                                            |
| **Email**       | Starts an email to the address, with an optional subject                                                                                                         |
| **Phone**       | Rings the number on a phone                                                                                                                                      |
| **Web address** | Opens another website. Type its address, such as `example.com`; {appName} adds `https://`                                                                        |
| **File**        | Opens or downloads a file from [Media](media.md), such as a PDF menu or price list. Turn on **Download the file instead of opening it** to have visitors save it |

**Open in a new tab** keeps your site open behind the link. It's offered for a page, a web address or a file, and a file opens in a new tab unless you turn it off. Click **Save** to add the link.

Links don't open while you edit. Use [Preview](preview.md) to try them.

A button shows on your website once it has a link. Until then, your site leaves it out: in the editor it's greyed out, with a note saying to add one, and [Site Check](site-check.md) lists it. It doesn't stop you publishing.

On a [one-page site](one-page-sites.md), the menu and buttons link to sections of the home page this way.

## Menu links to sections

Your [menu](pages.md#the-menu) can link to sections of a page, as a [one-page site](one-page-sites.md)'s does: _Services_, _Prices_, _Contact_. On your website, the menu then shows where visitors are. As they scroll, the item of the section they're reading is marked, as the item of the page they're on is. A dropdown holding it is marked too. In the editor and on other pages, nothing changes.

To turn this off, select the Header and turn off **Highlight the section in view** in its **Style** tab. It's there once your menu links to a section. You may want it off when your site has several pages and the menu links to a section of the home page too: there the section's item lights up beside _Home_.

When you rename a page or change its file name, {appName} updates the links to it. If a page or file a link points to is deleted, [Site Check](site-check.md) lists the broken link.

The links to a section follow it too. In Advanced mode, a section's **Anchor ID** is in the **Advanced** tab of the Edit panel: change it, and every link to the section on your site goes to the new one, in the same step for **Undo**. If you clear it, those links no longer go to the section, and a notice says where they are.

Links you wrote yourself in [Custom Code](custom-code.md) don't follow, and neither can addresses outside your site. If you printed a QR code, or gave Google or Facebook an address that ends in the old anchor, such as `about.html#opening-times`, it opens the page at the top instead: change it there too, or keep the anchor as it is.

## Links left behind

When you delete a section or page that links go to, choose **Don't publish** for it, or make the page a draft, a notice says how many links no longer go to the right place and where they are, such as the menu or “About”. It names the part of [Site Check](site-check.md) that lists them.

The notice stays until you close it. While you work, it counts down as you change or remove the links, and goes once none is left. **Undo** on it puts back what you took away. After another change that button goes, so it never takes back later work: use [Undo History](undo-and-history.md) instead.
