---

id: media
title: Media
summary: Add images and files to your site, describe them, and choose what stays in view.
related: [elements, links, site-check]
updated: 2026-12-29
---

# Media

**Media**, in the right column, holds your site's images and files. They're kept inside your site's file, so they travel with it.

## Adding files

- Click **Add Images or Files…**, or drag files from your computer onto the Media panel. If adding them takes more than a second, a notice counts them in, such as _3 of 20 added_, and **Add Images or Files…** waits until they're in. **Cancel** stops it: those already in stay, and the notice says _Added 3 of 20 to Media_, with **Undo**. If something goes wrong partway, those already in stay too, and {appName} says why the rest didn't come in.
- Paste an image onto the page and it's added to Media too. If you select something else before it's in, or press **Cancel** partway, what came in is in Media but not placed.
- In an image option, **Add a New Image…** adds one and places it straight away. It takes images only. If you close the picker or select another element before it's in, it's added to Media but not placed, and **Cancel** on its notice places nothing either.

{appName} takes:

- **images:** JPEG, PNG and WebP, but not an animated WebP, nor [an iPhone's HEIC](#iphone-photos-heic);
- **files:** PDF, Word, Excel, PowerPoint, OpenDocument, plain text and CSV.

Each file can be up to 50 MB, and each image up to 200 megapixels. {appName} counts a megabyte as 1,000,000 bytes, as a Mac does, so Windows' File Explorer shows the same file a little smaller: 50 MB here is about 47.6 MB there. A file gets a web-friendly name from its file name, such as `shop-front`.

{appName} keeps your images exactly as you add them, except those a website can't use as they are. It changes these as it adds them, and a message says which:

- **A WebP** is converted to a JPEG, or to a PNG if it's transparent or was saved without losing detail. If its file would then be over 50 MB, it's made smaller too, and left out if it's still over 50 MB.
- **A very large image,** over 50 megapixels, is made smaller: 24 megapixels at most, still far more than a page shows.
- **A very tall image,** over 16,383 pixels, such as a screenshot of a whole web page, is made smaller until it fits. Its writing may then be hard to read: to keep it sharper, crop it in another program first, or add it in parts.

The file on your computer stays as it was. This can take a few seconds for a large image; **Cancel** stops it. If {appName} can't convert an image, it says so and adds the rest.

Media, and every place you choose an image (an Image's **Choose an Image…**, Site Settings' **Logo** and **Site icon**, a page's **Share image**), shows each file by its file name. A long name is shortened in the middle, keeping its end and its extension, such as `rive…ast.jpg`; point at it to see it whole.

### iPhone photos (HEIC)

iPhones, and some other phones, save what their camera takes as HEIC files. Many browsers can't show those, so {appName} doesn't add them: a message says so, and **Show Me How** opens this page. Save each one as a JPEG, then add that.

**On the iPhone:**

1. In the Photos app, open the one you want, or select several, and tap the Share button.
2. Tap **Options**, choose **Most Compatible**, then close Options.
3. Send it to your computer, such as by email or AirDrop.

To have the camera save JPEGs from now on, open the iPhone's **Settings**, then **Camera**, then **Formats**, and choose **Most Compatible**. Those already taken stay as they are.

**On a Mac,** whichever phone it came from: open it in Preview, choose **File › Export…**, set **Format** to **JPEG** and click **Save**. For several at once, select them in Finder, Control-click one, and choose **Quick Actions › Convert Image**.

**On Windows,** whichever phone it came from: right-click it, choose **Open with › Paint**, then **File › Save as › JPEG picture**. If Windows can't open it, save it as a JPEG on the phone instead.

## An image's details

Select an image in Media to see:

- **Alt text:** a short description for people who can't see the image, such as "Fresh bread on the counter". It's used everywhere the image is placed, and search engines read it too. [Site Check](site-check.md) lists images without it.
- **Focal point:** click the part of the image that must stay in view. When a shape or a small screen cuts the image to fit, that part stays.
- **Crop:** _Original_, _Square_, _4:3_, _3:2_, _16:9_ or _3:4_, centred on the focal point.
- **Replace…:** swaps in one new image everywhere the image is used. Its name, alt text and focal point stay. **Cancel** on its notice leaves the image as it was.
- **Delete:** if a page uses it, or a shared section not yet on a page does, {appName} asks first, saying how many pages use it, or which of those shared sections do; otherwise it goes at once. An image chosen in [Site Settings](site-settings.md) (the **Logo**, the **Logo for dark backgrounds**, the **Site icon** or the **Share image**) counts as used on every page. With **Ask before changes that reach beyond this page** in [Settings](settings.md#interface) off, it never asks, and a message says where it was used, with **Undo**. Either way, you can undo it.

## Placing an image

Image options in the Edit panel have **Choose an Image…**. Double-click an image, or press Enter, to place it. **Alt text here** gives this one place its own description; leave it empty to use the one from Media.

## Files

Files show their type and size, such as "Word file, 820 KB". **Replace…** swaps in another file, but not an image. To offer one on your site, [link to it](links.md) with the **File** kind of link. Only files something links to go on your website.

## On your website

When you export, {appName} makes each image in modern sizes for phones, tablets and computers. Each has a copy that older browsers can show. Images load as visitors scroll to them, so pages open quickly. Images and files that no page uses are left out.

An image shown across the whole page, such as a section's background or a Hero's _Image behind the text_, looks best when its file is at least 2560 pixels wide: it then stays sharp on a large screen. {appName} never enlarges an image, so a smaller one looks a little soft there.

An image can be up to 16,383 pixels tall on your website. {appName} makes a taller one fit as you add it, but a site made in an earlier version may still have one. If a page uses it, {appName} doesn't export or publish your site, or show its preview, and says which image it is. **Crop** it in Media, or replace it with a shorter one. {appName} also stops, and names the image, if its file is damaged: **Replace…** it.

An image taken with a phone is shown the way up it was taken, in {appName} and on your website.
