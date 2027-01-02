/** Site Check (F-CHK-1, 3.6): its panel, its rules' verdicts, its fixes. Friendly, not alarming. */
export const siteCheck = {
  "siteCheck.title": "Site Check",
  "siteCheck.level.must": "Must fix",
  "siteCheck.level.should": "Should fix",
  "siteCheck.level.tip": "Tips",
  "siteCheck.allClear": "Nothing to fix. Your site is ready to export.",
  "siteCheck.count.must.one": "1 must fix",
  "siteCheck.count.must.other": "{count} must fix",
  "siteCheck.count.should.one": "1 should fix",
  "siteCheck.count.should.other": "{count} should fix",
  "siteCheck.count.tip.one": "1 tip",
  "siteCheck.count.tip.other": "{count} tips",
  // The title bar's Site Check button (#1009): Must fix and Should fix together, then tips.
  "siteCheck.button.toFix.one": "1 to fix",
  "siteCheck.button.toFix.other": "{count} to fix",
  "siteCheck.button.clear": "No problems",
  "siteCheck.fix": "Fix",
  "siteCheck.fix.label": "Fix: {item}",
  // A text marked as an example whose detail is right after all (#1228): its mark is cleared.
  "siteCheck.confirm": "This Is Correct",
  "siteCheck.confirm.label": "This is correct: {item}",
  // A finding its buttons tell apart from another in the same place (#1164).
  "siteCheck.item.inRule": "{item}, {rule}",
  "siteCheck.item.nth": "{item} ({n})",
  // The assistant drafts what's missing, for the person to review (#873).
  "siteCheck.write": "Write One…",
  "siteCheck.write.label": "Write one with the assistant: {item}",
  "siteCheck.ignore": "Ignore",
  "siteCheck.ignore.label": "Ignore: {item}",
  "siteCheck.show.label": "Show {item}",
  "siteCheck.restore.one": "Show 1 ignored item again",
  "siteCheck.restore.other": "Show {count} ignored items again",
  "siteCheck.ignore.failed":
    "{appName} couldn't remember what you ignored in Site Check, so the list is back as it was. Try again.",
  "siteCheck.ignore.readOnly":
    "This site's file is read-only, so what you ignore in Site Check is forgotten when you close it. To keep it, close the site, allow changes to its file and open it again.",
  "siteCheck.status.pass": "Passed",
  "siteCheck.passed": "Passed ({number})",

  // Each rule: its name, the verdict when it passes, and when it doesn't.
  "siteCheck.rule.deviceNames": "Page names",
  "siteCheck.rule.deviceNames.pass": "Every page's name works as a file name on any computer",
  "siteCheck.rule.deviceNames.fail.one": "1 page has a name Windows can't use as a file name",
  "siteCheck.rule.deviceNames.fail.other":
    "{count} pages have a name Windows can't use as a file name",
  "siteCheck.rule.homePage": "Home page",
  "siteCheck.rule.homePage.pass": "The site has a home page",
  "siteCheck.rule.homePage.fail.one": "The site has no home page",
  "siteCheck.rule.homePage.fail.other": "The site has no home page",
  "siteCheck.rule.brokenLinks": "Broken links",
  "siteCheck.rule.brokenLinks.pass": "Every link goes somewhere",
  "siteCheck.rule.brokenLinks.fail.one": "1 link goes to a page or file that's gone",
  "siteCheck.rule.brokenLinks.fail.other": "{count} links go to a page or file that's gone",
  "siteCheck.rule.draftLinks": "Links to draft pages",
  "siteCheck.rule.draftLinks.pass": "No link goes to a draft page",
  "siteCheck.rule.draftLinks.fail.one": "1 link goes to a draft page, which isn't published",
  "siteCheck.rule.draftLinks.fail.other": "{count} links go to a draft page, which isn't published",
  // A section or element the website leaves out, though it's still on the page in the editor (#2791).
  "siteCheck.rule.leftOutLinks": "Links to sections that can't be in your website",
  "siteCheck.rule.leftOutLinks.pass":
    "No link goes to a section or element that can't be in your website",
  "siteCheck.rule.leftOutLinks.fail.one":
    "1 link goes to a section or element that can't be shown on your website",
  "siteCheck.rule.leftOutLinks.fail.other":
    "{count} links go to a section or element that can't be shown on your website",
  "siteCheck.rule.unpublishedLinks": "Links to sections that aren't published",
  "siteCheck.rule.unpublishedLinks.pass":
    "No link goes to a section or element that isn't published",
  "siteCheck.rule.unpublishedLinks.fail.one":
    "1 link goes to a section or element that isn't published",
  "siteCheck.rule.unpublishedLinks.fail.other":
    "{count} links go to a section or element that isn't published",
  "siteCheck.rule.buttonLinks": "Buttons without a link",
  "siteCheck.rule.buttonLinks.pass": "Every button goes somewhere",
  "siteCheck.rule.buttonLinks.fail.one":
    "1 button has text but no link, so your site leaves it out",
  "siteCheck.rule.buttonLinks.fail.other":
    "{count} buttons have text but no link, so your site leaves them out",
  "siteCheck.rule.placeholders": "Placeholder text",
  "siteCheck.rule.placeholders.pass": "No placeholder text left",
  "siteCheck.rule.placeholders.fail.one": "1 text is still a placeholder",
  "siteCheck.rule.placeholders.fail.other": "{count} texts are still placeholders",
  // A template's made-up email address or phone number (#1254), or a text marked as holding an
  // example (#1228, WN-3), still on the site.
  "siteCheck.rule.sampleDetails": "Examples to check",
  "siteCheck.rule.sampleDetails.pass": "No examples or sample contact details left",
  "siteCheck.rule.sampleDetails.fail.one": "1 place still has an example or a sample detail",
  "siteCheck.rule.sampleDetails.fail.other": "{count} places still have examples or sample details",
  "siteCheck.rule.pageTitles": "Page titles",
  "siteCheck.rule.pageTitles.pass": "Every page has a title",
  "siteCheck.rule.pageTitles.fail.one": "1 page has no title",
  "siteCheck.rule.pageTitles.fail.other": "{count} pages have no title",
  "siteCheck.rule.emptyPages": "Empty pages",
  "siteCheck.rule.emptyPages.pass": "Every page has something on it",
  "siteCheck.rule.emptyPages.fail.one":
    "1 page has no sections: visitors see only the Header and Footer",
  "siteCheck.rule.emptyPages.fail.other":
    "{count} pages have no sections: visitors see only the Header and Footer",
  "siteCheck.rule.webAddress": "Web address",
  "siteCheck.rule.webAddress.pass": "The site's web address is in Site Settings",
  "siteCheck.rule.webAddress.fail.one":
    "Add your web address: without it, the site has no sitemap, no image when it's shared and no business details for search engines",
  "siteCheck.rule.webAddress.fail.other":
    "Add your web address: without it, the site has no sitemap, no image when it's shared and no business details for search engines",
  "siteCheck.rule.externalResources": "Files from other websites",
  "siteCheck.rule.externalResources.pass": "Your site loads nothing from other websites",
  "siteCheck.rule.externalResources.fail.one":
    "1 file comes from another website, so your site won't work offline. Remove it, or allow its address in Settings › Custom Code, which takes only https:// addresses",
  "siteCheck.rule.externalResources.fail.other":
    "{count} files come from other websites, so your site won't work offline. Remove them, or allow their addresses in Settings › Custom Code, which takes only https:// addresses",
  "siteCheck.rule.unusedCssRules": "Stylesheet rules",
  "siteCheck.rule.unusedCssRules.pass": "Every rule in your stylesheet styles something",
  "siteCheck.rule.unusedCssRules.fail.one":
    "1 rule in your stylesheet styles nothing on your site. Check its classes for a typing slip, or delete it",
  "siteCheck.rule.unusedCssRules.fail.other":
    "{count} rules in your stylesheet style nothing on your site. Check their classes for a typing slip, or delete them",
  "siteCheck.rule.forms": "Forms",
  "siteCheck.rule.forms.pass": "Every form has somewhere to send its messages",
  "siteCheck.rule.forms.fail.one": "1 form has nowhere to send its messages",
  "siteCheck.rule.forms.fail.other": "{count} forms have nowhere to send their messages",
  "siteCheck.rule.privacyPage": "Privacy page",
  "siteCheck.rule.privacyPage.pass":
    "The site has a privacy page, or doesn't collect visitors' details",
  "siteCheck.rule.privacyPage.fail.one":
    "The site collects visitors' details, through a form, a newsletter signup or Google Analytics, but has no privacy page to say what you do with them",
  "siteCheck.rule.privacyPage.fail.other":
    "The site collects visitors' details, through a form, a newsletter signup or Google Analytics, but has no privacy page to say what you do with them",
  "siteCheck.rule.buyButtonLinks": "Buy buttons",
  "siteCheck.rule.buyButtonLinks.pass": "Every Buy button has a payment link",
  "siteCheck.rule.buyButtonLinks.fail.one":
    "1 Buy button has no payment link, so your site leaves it out",
  "siteCheck.rule.buyButtonLinks.fail.other":
    "{count} Buy buttons have no payment link, so your site leaves them out",
  "siteCheck.rule.buyButtonHttps": "Secure payment links",
  "siteCheck.rule.buyButtonHttps.pass": "Every payment link starts with https://",
  "siteCheck.rule.buyButtonHttps.fail.one":
    "1 Buy button's payment link doesn't start with https://, so your site leaves the button out",
  "siteCheck.rule.buyButtonHttps.fail.other":
    "{count} Buy buttons' payment links don't start with https://, so your site leaves the buttons out",
  "siteCheck.rule.missingImages": "Missing images",
  "siteCheck.rule.missingImages.pass": "Every image is in Media",
  "siteCheck.rule.missingImages.fail.one": "1 image was deleted from Media",
  "siteCheck.rule.missingImages.fail.other": "{count} images were deleted from Media",
  // An item a build leaves out (#2937): one of the site's own components, or from a newer version.
  "siteCheck.rule.leftOut": "Won't be on your website",
  "siteCheck.rule.leftOut.pass": "Every item can be shown on your website",
  "siteCheck.rule.leftOut.fail.one": "1 item won't be on your website",
  "siteCheck.rule.leftOut.fail.other": "{count} items won't be on your website",
  "siteCheck.rule.altText": "Alt text",
  "siteCheck.rule.altText.pass": "Every image has alt text",
  "siteCheck.rule.altText.fail.one": "1 image has no alt text",
  "siteCheck.rule.altText.fail.other": "{count} images have no alt text",
  "siteCheck.rule.contrast": "Colour contrast",
  "siteCheck.rule.contrast.pass": "Text is easy to read on its background",
  "siteCheck.rule.contrast.fail.one": "1 colour is hard to read on its background",
  "siteCheck.rule.contrast.fail.other": "{count} colours are hard to read on their background",
  "siteCheck.rule.largeImages": "Large images",
  "siteCheck.rule.largeImages.pass": "No image is bigger than it needs to be",
  "siteCheck.rule.largeImages.fail.one": "1 image is over 4000 pixels",
  "siteCheck.rule.largeImages.fail.other": "{count} images are over 4000 pixels",
  "siteCheck.rule.largeFiles": "Large downloads",
  "siteCheck.rule.largeFiles.pass": "No linked file is over 10 MB",
  "siteCheck.rule.largeFiles.fail.one": "1 linked file is over 10 MB, slow to download on a phone",
  "siteCheck.rule.largeFiles.fail.other":
    "{count} linked files are over 10 MB, slow to download on a phone",
  "siteCheck.rule.templateImages": "Images from the template",
  "siteCheck.rule.templateImages.pass": "Every image is your own",
  "siteCheck.rule.templateImages.fail.one":
    "1 image is still the template's: replace it with your own",
  "siteCheck.rule.templateImages.fail.other":
    "{count} images are still the template's: replace them with your own",
  "siteCheck.rule.underlinedText": "Underlined text",
  "siteCheck.rule.underlinedText.pass": "Only links are underlined",
  "siteCheck.rule.underlinedText.fail.one":
    "1 underlined text isn't a link, which visitors may click",
  "siteCheck.rule.underlinedText.fail.other":
    "{count} underlined texts aren't links, which visitors may click",
  "siteCheck.rule.notes": "Notes",
  "siteCheck.rule.notes.pass": "No open notes",
  "siteCheck.rule.notes.fail.one": "1 note to resolve",
  "siteCheck.rule.notes.fail.other": "{count} notes to resolve",
  "siteCheck.rule.unpublished": "Not published",
  "siteCheck.rule.unpublished.pass": "Everything is published",
  "siteCheck.rule.unpublished.fail.one":
    "1 section or element isn't published, so it's left out of your website",
  "siteCheck.rule.unpublished.fail.other":
    "{count} sections and elements aren't published, so they're left out of your website",
  "siteCheck.rule.outdatedYear": "Year on your site",
  "siteCheck.rule.outdatedYear.pass": "Your published site shows this year",
  "siteCheck.rule.outdatedYear.fail.one":
    "Your published site still shows the year you last published it in. Publish again to show this year",
  "siteCheck.rule.outdatedYear.fail.other":
    "Your published site still shows the year you last published it in. Publish again to show this year",
  "siteCheck.rule.pastAnnouncement": "Announcement bar",
  "siteCheck.rule.pastAnnouncement.pass": "No announcement is past its last day",
  "siteCheck.rule.pastAnnouncement.fail.one":
    "The Announcement bar's last day has passed. Delete it, as visitors still see it for a moment on every page",
  "siteCheck.rule.pastAnnouncement.fail.other":
    "{count} Announcement bars are past their last day. Delete them, as visitors still see them for a moment on every page",
  // A Blog's posts (6.10b).
  "siteCheck.rule.postSummary": "Post summaries",
  "siteCheck.rule.postSummary.pass": "Every post has a summary",
  "siteCheck.rule.postSummary.fail.one":
    "A post has no summary, which Latest posts and the blog's feed show. Add one in its Page Settings",
  "siteCheck.rule.postSummary.fail.other":
    "{count} posts have no summary, which Latest posts and the blog's feed show. Add them in their Page Settings",
  // words: a blog post's picture, as the glossary has it
  "siteCheck.rule.postPicture": "Post pictures",
  // words: a blog post's picture, as the glossary has it
  "siteCheck.rule.postPicture.pass": "Every post has a picture",
  // words: a blog post's picture, as the glossary has it
  "siteCheck.rule.postPicture.fail.one":
    "A post has no picture, which its page, Latest posts and shares show. Choose one in its Page Settings",
  // words: a blog post's picture, as the glossary has it
  "siteCheck.rule.postPicture.fail.other":
    "{count} posts have no picture, which their pages, Latest posts and shares show. Choose them in their Page Settings",
  "siteCheck.rule.blogFeed": "Blog feed",
  "siteCheck.rule.blogFeed.pass": "Your blog's feed is written with the site",
  "siteCheck.rule.blogFeed.fail.one":
    "Your blog has no feed for readers to follow until Site Settings have your site's web address",
  "siteCheck.rule.blogFeed.fail.other":
    "Your blog has no feed for readers to follow until Site Settings have your site's web address",

  // Being found (3.17): what stops people finding the site. Nothing on keywords or lengths (SEO-11).
  "siteCheck.group.found": "Being found",
  "siteCheck.group.found.intro": "What helps people find your site with a search engine.",
  "siteCheck.badge.must": "Must fix",
  "siteCheck.badge.should": "Should fix",
  "siteCheck.badge.tip": "Tip",
  "siteCheck.rule.searchHidden": "Search engines",
  "siteCheck.rule.searchHidden.pass": "Search engines may list your site",
  "siteCheck.rule.searchHidden.fail.one":
    "Your site is hidden from search engines, so people won't find it there",
  "siteCheck.rule.searchHidden.fail.other":
    "Your site is hidden from search engines, so people won't find it there",
  "siteCheck.rule.pageDescriptions": "Page descriptions",
  "siteCheck.rule.pageDescriptions.pass": "Every page has a description",
  "siteCheck.rule.pageDescriptions.fail.one":
    "1 page has no description, so search engines pick words from it for its result",
  "siteCheck.rule.pageDescriptions.fail.other":
    "{count} pages have no description, so search engines pick words from them for their results",
  "siteCheck.rule.sameTitles": "Different titles",
  "siteCheck.rule.sameTitles.pass": "Every page has a title of its own",
  "siteCheck.rule.sameTitles.fail.one":
    "1 page has the same title as another, so search results can't tell them apart",
  "siteCheck.rule.sameTitles.fail.other":
    "{count} pages have the same title as another, so search results can't tell them apart",
  "siteCheck.rule.sameDescriptions": "Different descriptions",
  "siteCheck.rule.sameDescriptions.pass": "Every page has a description of its own",
  "siteCheck.rule.sameDescriptions.fail.one":
    "1 page has the same description as another, so search results can't tell them apart",
  "siteCheck.rule.sameDescriptions.fail.other":
    "{count} pages have the same description as another, so search results can't tell them apart",
  "siteCheck.rule.mainHeading": "Main heading",
  "siteCheck.rule.mainHeading.pass": "Every page has one main heading",
  "siteCheck.rule.mainHeading.fail.one":
    "1 page doesn't have one main heading. Search engines take the first heading as the page's subject",
  "siteCheck.rule.mainHeading.fail.other":
    "{count} pages don't have one main heading. Search engines take the first heading as the page's subject",
  "siteCheck.rule.businessDetails": "Business details",
  "siteCheck.rule.businessDetails.pass":
    "Nothing is missing that search engines show with a business",
  "siteCheck.rule.businessDetails.fail.one":
    "1 detail search engines show with a business is missing from Site Settings",
  "siteCheck.rule.businessDetails.fail.other":
    "{count} details search engines show with a business are missing from Site Settings",
  "siteCheck.rule.businessProfile": "Google Business Profile",
  "siteCheck.rule.businessProfile.pass": "Done",
  "siteCheck.rule.businessProfile.fail.one":
    "Set up or check your Google Business Profile: it's what ranks a local business on Google",
  "siteCheck.rule.businessProfile.fail.other":
    "Set up or check your Google Business Profile: it's what ranks a local business on Google",
  "siteCheck.rule.searchConsole": "Google Search Console",
  "siteCheck.rule.searchConsole.pass": "Done",
  "siteCheck.rule.searchConsole.fail.one":
    "Verify your site in Google Search Console to see how people find it, then paste its code in Site Settings",
  "siteCheck.rule.searchConsole.fail.other":
    "Verify your site in Google Search Console to see how people find it, then paste its code in Site Settings",

  // Page size on a phone (SEO-13, #2286): what a build's pages weigh. Sizes only, as nothing was
  // timed: no text here says a page is slow.
  "siteCheck.group.pageSize": "Page size on a phone",
  "siteCheck.pageSize.check": "Check Page Sizes",
  "siteCheck.pageSize.never":
    "See how much a phone downloads for each page, and what the largest part is. Exporting or publishing your site checks this too.",
  "siteCheck.pageSize.checked": "Last checked: {when}",
  "siteCheck.pageSize.changed": "Your site has changed since. Check again for the new sizes.",
  "siteCheck.pageSize.allGood": "Every page is a reasonable size for a phone.",
  // Every tip it has is ignored.
  "siteCheck.pageSize.ignored": "You've ignored the tips this found.",
  "siteCheck.pageSize.untrusted":
    "Some items weren't measured, as you haven't chosen to keep their code.",
  "siteCheck.pageSize.leftOut": "Some items weren't measured, as they won't be on your website.",
  // Why Check Page Sizes is off (#1010).
  "siteCheck.pageSize.checking": "Page sizes are being checked: wait for that to finish.",
  "siteCheck.pageSize.exporting":
    "An export is running, which checks page sizes too: wait for it to finish.",
  "siteCheck.pageSize.publishing": "Your site is being published: wait for that to finish.",
  "siteCheck.pageSize.working": "Checking page sizes…",
  "siteCheck.pageSize.failed.build-failed":
    "Something went wrong preparing your site, so its page sizes weren't checked. Try again, and if it happens again, report it from Help › Report a Problem.",
  "siteCheck.pageSize.failed.not-drawn":
    "{appName} couldn't draw “{item}” {where} just now, so page sizes weren't checked. Try again in a minute, or set it to Don't publish and check without it.",
  "siteCheck.pageSize.failed.unreadable-image":
    "Page sizes can't be checked: the image “{image}” is larger than 50 megapixels, or its file is damaged. Replace it in Media and check again.",
  "siteCheck.pageSize.failed.image-too-tall":
    "Page sizes can't be checked: the image “{image}” is too tall. An image can be up to {max} pixels tall. Crop it in Media, or replace it with a shorter one, and check again.",
  "siteCheck.pageSize.failed.reserved-name":
    "Page sizes can't be checked: Windows keeps the name of the page “{page}”, or its folder's, for itself. Rename it in the Pages panel and check again.",
  "siteCheck.rule.pageWeight": "Whole pages",
  "siteCheck.rule.pageWeight.fail.one":
    "1 page is a lot for a phone to download. Start with its largest part",
  "siteCheck.rule.pageWeight.fail.other":
    "{count} pages are a lot for a phone to download. Start with the largest part of each",
  "siteCheck.rule.firstView": "Top of the page",
  "siteCheck.rule.firstView.fail.one":
    "1 page needs a lot downloaded before a phone can show its top. Start with its largest part",
  "siteCheck.rule.firstView.fail.other":
    "{count} pages need a lot downloaded before a phone can show their top. Start with the largest part of each",
  "siteCheck.rule.fontsWeight": "Fonts",
  "siteCheck.rule.fontsWeight.fail.one":
    "Your fonts are a lot for a phone to download. Choose a lighter one in the Theme tab",
  "siteCheck.rule.fontsWeight.fail.other":
    "Your fonts are a lot for a phone to download. Choose a lighter one in the Theme tab",
  "siteCheck.place.fonts": "Theme › Fonts",
  "siteCheck.detail.pageSize": "{size}. The largest part is {part}, {partSize}",
  "siteCheck.detail.fontsSize": "{size} on one page. The largest is {font}, {fontSize}",
  "siteCheck.pageSize.part.html": "the page's words and layout",
  "siteCheck.pageSize.part.styles": "your site's styles",
  "siteCheck.pageSize.part.scripts": "scripts",
  "siteCheck.pageSize.part.fonts": "fonts",
  "siteCheck.pageSize.part.picture": "an image",
  "siteCheck.pageSize.part.other": "a file your Custom Code loads",

  "siteCheck.done": "Done",
  "siteCheck.done.label": "Done: {item}",
  "siteCheck.guide.failed": "Your web browser didn't open. Try again in a moment.",

  // On the export's and Publish's reports (#1171).
  "siteCheck.report.toFix.one": "Site Check lists 1 thing to fix.",
  "siteCheck.report.toFix.other": "Site Check lists {count} things to fix.",
  "siteCheck.report.show": "Show in Site Check",

  // Where each finding is.
  "siteCheck.place.page": "{element} on “{page}”",
  "siteCheck.place.header": "{element} in the Header",
  "siteCheck.place.footer": "{element} in the Footer",
  "siteCheck.place.shared": "{element} in the shared section “{name}”",
  "siteCheck.place.sharedUnnamed": "{element} in a shared section",
  "siteCheck.place.someElement": "An element",
  // An example to check, told apart from others of its kind by its text (#1449).
  "siteCheck.place.named": "{element} “{text}”",
  // An item of a list (#2942): "Member “Rosa” in Team cards", or by its number, "Member 2 in Team
  // cards", when it has no text.
  "siteCheck.place.item": "{item} in {element}",
  "siteCheck.place.itemNumber": "{item} {number}",
  "siteCheck.place.design": "{element} in the design of “{name}”",
  "siteCheck.place.menu": "Menu item “{name}”",
  "siteCheck.place.address": "Site Settings › Web address",
  "siteCheck.place.code.css": "Custom Code › Stylesheet",
  "siteCheck.place.code.js": "Custom Code › Script",
  "siteCheck.place.code.head": "Custom Code › HTML in every page's head",
  "siteCheck.place.code.bodyEnd": "Custom Code › HTML at the end of every page",
  // The page's colours are in the Theme tab's words (`theme.contrast.hardToRead`, #1174). Reversed
  // sections' are kept short: the starter theme has three, and longer rows wrap, so fewer show in
  // the drawer at 960 x 600 (#1164).
  "siteCheck.place.reversed": "{foreground} on {background}, in reversed sections",
  "siteCheck.place.untitled": "Untitled page ({file})",
  "siteCheck.place.contact.address": "Site Settings › Address",
  "siteCheck.place.contact.phone": "Site Settings › Phone number",
  "siteCheck.place.contact.email": "Site Settings › Email address",
  "siteCheck.place.contact.openingHours": "Site Settings › Opening hours",
  "siteCheck.place.search": "Site Settings › Search engines",
  "siteCheck.place.pages": "Pages",
  "siteCheck.place.guide.businessProfile": "Open Google Business Profile",
  "siteCheck.place.guide.searchConsole": "Open Google Search Console",
  "siteCheck.detail.contrast": "{ratio}:1, needs {required}:1",
  // An Icon's or Social links' colour (#670): graphics need 3:1, not text's 4.5:1 (WCAG 1.4.11).
  "siteCheck.detail.contrastGraphic": "{ratio}:1, needs {required}:1 for an icon or logo",
  // Text on a gradient (CT-13): at its end where it's hardest to read; a theme colour that reads
  // on both, when one does.
  "siteCheck.detail.contrastGradient": "{ratio}:1 at one end of its gradient, needs {required}:1",
  "siteCheck.detail.contrastGradientSuggested":
    "{ratio}:1 at one end of its gradient, needs {required}:1. As the text's colour, {colour} reads on both ends",
  // Simple mode shows no ratio (UI rules §8.3, #1738). A text's or an icon's row already says it's
  // hard to read; a gradient's says where, as the colour field does, and a colour that reads.
  "siteCheck.detail.contrastGradientSimple": "Hard to read at one end of its gradient",
  "siteCheck.detail.contrastGradientSuggestedSimple":
    "Hard to read at one end of its gradient; as the text's colour, {colour} reads on both ends",
  // Text that's hard to read only with the pointer on it, by the colour chosen for that, and a Text
  // colour in the pale boxes it goes into: a question's, a card's (#2980).
  "siteCheck.detail.contrastHovered": "{ratio}:1 with the pointer on it, needs {required}:1",
  "siteCheck.detail.contrastHoveredSimple": "Hard to read with the pointer on it",
  // A section's title or subtitle with a colour of its own, on the section's when hovered (#3065).
  "siteCheck.detail.contrastTitleHovered":
    "Title: {ratio}:1 with the pointer on the section, needs {required}:1",
  "siteCheck.detail.contrastTitleHoveredSimple":
    "Title hard to read with the pointer on the section",
  "siteCheck.detail.contrastSubtitleHovered":
    "Subtitle: {ratio}:1 with the pointer on the section, needs {required}:1",
  "siteCheck.detail.contrastSubtitleHoveredSimple":
    "Subtitle hard to read with the pointer on the section",
  "siteCheck.detail.contrastInBox": "{ratio}:1 in the boxes inside it, needs {required}:1",
  "siteCheck.detail.contrastInBoxSimple": "Hard to read in the boxes inside it",
  // The same of an icon (#3091), which is seen, not read.
  "siteCheck.detail.contrastGraphicHovered":
    "{ratio}:1 with the pointer on it, needs {required}:1 for an icon or logo",
  "siteCheck.detail.contrastGraphicHoveredSimple": "Hard to see with the pointer on it",
  "siteCheck.detail.contrastGraphicInBox":
    "{ratio}:1 in the boxes inside it, needs {required}:1 for an icon or logo",
  "siteCheck.detail.contrastGraphicInBoxSimple": "Hard to see in the boxes inside it",
  "siteCheck.detail.size": "{width} × {height} pixels",
  "siteCheck.detail.linkedPicture":
    "This image is a link, and without alt text its link has no name",
  "siteCheck.detail.insecure": "{url}: change it to https://, or remove it",
  "siteCheck.detail.noHeading": "No main heading: add a large Heading or a Hero",
  "siteCheck.detail.headings.one": "{count} main heading: keep one large Heading or Hero",
  "siteCheck.detail.headings.other": "{count} main headings: keep one large Heading or Hero",
  "siteCheck.detail.sameAs": "The same as “{file}”",
  // Simple mode names the page, not its file (UI rules §8.3, #1738).
  "siteCheck.detail.sameAsPage": "The same as “{page}”",
  "siteCheck.detail.publishedYear": "Shows {year}",
  "siteCheck.detail.selector": "{selector}: nothing on your site matches it",
  "siteCheck.detail.draftPage": "Goes to “{page}”, a draft",
  // One of the site's own components, left out as the export's report says (C5, #2163).
  "siteCheck.detail.leftOutSection":
    "Goes to “{section}”, which can't be shown on your website. Change or remove the link",
  "siteCheck.detail.unknownSection":
    "Goes to a section or element this version of {appName} can't show. Update {appName}, or change the link",
  // Why an item is left out (#2937), as the export's report has it (`export.report.item…`).
  "siteCheck.detail.leftOut.nothingShown": "It shows nothing with what's in its fields",
  "siteCheck.detail.leftOut.code": "Its code has a mistake",
  "siteCheck.detail.leftOut.looseListItem": "Its code has a list item that isn't in a list",
  "siteCheck.detail.leftOut.looseTablePart":
    "Its code has a table row or cell that isn't in a table",
  "siteCheck.detail.leftOut.looseInTable": "Its code has something in a table that isn't in a cell",
  "siteCheck.detail.leftOut.tooManyClasses": "Its code has more than 400 different classes",
  "siteCheck.detail.leftOut.unknownBehaviour":
    "Its code asks for something {appName} doesn't offer",
  "siteCheck.detail.leftOut.misplacedPart":
    "Its code puts a carousel or tabs together in a way that can't work",
  "siteCheck.detail.leftOut.newer":
    "It needs a newer version of {appName}. Update {appName}, or remove it",
  "siteCheck.detail.leftOut.unknown":
    "This version of {appName} can't show it. Update {appName}, or remove it",
  "siteCheck.detail.unpublishedSection": "Goes to “{section}”, which isn't published",
  // The first detail in a text marked as an example (#1228): "01632 960123 looks like an example".
  "siteCheck.detail.example": "{detail} looks like an example",
  // Every made-up detail in a list's item, or in up to five of a form field's choices (#2942), which
  // This Is Correct confirms: "£45, 9am and “Our best baker” look like examples".
  "siteCheck.detail.examples.one": "{details} looks like an example",
  "siteCheck.detail.examples.other": "{details} look like examples",
  "siteCheck.detail.examples.words": "“{text}”",
  // A text marked as an example with no detail that looks like a fact (#1449). Templates, the
  // assistant and AI apps all mark text, and an AI app's may be a real customer's words: so it
  // says what the mark is, not who wrote it.
  "siteCheck.detail.exampleText": "Marked as an example until you check it",
  "siteCheck.detail.exampleRating":
    "Rated {rating} out of 5, marked as an example until you check it",

  // Fixes, each one undo step.
  "siteCheck.history.renamed": "Renamed the file of {item}",
  "siteCheck.history.bundled": "Kept a copy of a file from {host}",

  // Download and bundle (C8, 3.9): asked first, nothing downloaded without the person's yes.
  "siteCheck.bundle.title": "Keep a Copy of This File with Your Site?",
  "siteCheck.bundle.description":
    "{appName} downloads {url} now and keeps it in your site, so the exported site loads its own copy and works offline.",
  "siteCheck.bundle.licence":
    "The file comes from someone else's website. Make sure its licence lets you share it with your site.",
  "siteCheck.bundle.confirm": "Download and Bundle",
  "siteCheck.bundle.cancel": "Cancel",
  "siteCheck.bundle.working": "Downloading the file…",
  "siteCheck.bundle.failed.not-https":
    "Only a file from an https:// address can be kept with your site. Use the file's https:// address, if it has one.",
  "siteCheck.bundle.failed.local":
    "That address is on this computer or its network, not another website, so it can't be kept with your site. Use the file's address on the web instead, if it has one.",
  "siteCheck.bundle.failed.offline":
    "The file couldn't be downloaded. Check your internet connection and try again.",
  "siteCheck.bundle.failed.not-found":
    "There's no file at that address any more. Check the address, or remove what uses it.",
  "siteCheck.bundle.failed.too-large":
    "The file is over 10 MB, too large to keep with your site. Use a smaller copy of it.",
  "siteCheck.bundle.failed.not-a-file":
    "That address isn't a script, stylesheet, font, image, sound or video, so it can't be kept with your site. Check the address.",
  "siteCheck.bundle.failed.no-site":
    "The file couldn't be kept: no site is open. Open the site, then try again.",
  "siteCheck.bundle.failed.stale-session":
    "The file couldn't be kept: another site was opened meanwhile. Open this site again, then try again.",
  "siteCheck.bundle.failed.read-only":
    "The file couldn't be kept: the site file can't be changed. Update {appName}, then open the site again.",
  "siteCheck.bundle.failed.unknown":
    "The file couldn't be kept with your site. Check your internet connection, then try again.",
  "siteCheck.history.titled": "Gave {item} a title",
  // *This is correct* on a text marked as an example (#1228): "Kept Testimonial's example as correct".
  "siteCheck.history.confirmedExample": "Kept {item}'s example as correct",

  // Export stops for what must be fixed (X5).
  "siteCheck.exportBlocked.one":
    "1 thing must be fixed before exporting: fix it in Site Check, then export.",
  "siteCheck.exportBlocked.other":
    "{count} things must be fixed before exporting: fix them in Site Check, then export.",
  // Publish stops for what must be fixed: publishing's rules are the stricter (ADR 0016).
  "siteCheck.publishBlocked.one":
    "1 thing must be fixed before publishing: fix it in Site Check, then publish.",
  "siteCheck.publishBlocked.other":
    "{count} things must be fixed before publishing: fix them in Site Check, then publish.",
} as const;
