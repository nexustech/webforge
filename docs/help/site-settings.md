---

id: site-settings
title: Site Settings
summary: Your site's name, web address, business details, social profiles, search engine and analytics settings, and form service.
related: [settings, forms, pages, site-check, custom-code, moving-from-another-builder]
updated: 2027-01-02
---

# Site Settings

**Site Settings** hold the details your whole site shares. Change them here, once, and every page that shows them updates. Open them with **Site › Site Settings…**.

They're in the same **Settings** window as {appName}'s own preferences, under **This site**. Click **Save** to keep your changes, as one step you can undo. **Save** changes only what you changed: if an [AI app](ai-apps.md) changes other details while Settings is open, its changes stay. If you both changed the same one, yours is kept.

If something can't be saved yet, {appName} marks it and says what to change: a field, or in a list such as **Opening hours**, the row at fault, outlined, with the reason under it or under the field to change.

## General

- **Site name:** shown in the Header, in browser tabs and in search results.
- **Description:** a sentence or two about your business. Search engines show it for any page without a description of its own.
- **Style brief:** how your site should look and feel, in your own words: its mood, who it's for and what to avoid, such as _Warm and calm, for families; nothing loud_. The [assistant](assistant.md) and [AI apps](ai-apps.md) read it before they style your site, so a site styled over several sittings stays one site. An AI can propose a change to it, but only you can allow one: its question shows the brief before and after, even while it works without asking. It's never published, and a phone number or price written in it isn't taken as one of your business's details. With the assistant on, what you write in the quick start's **Tell us about your business** becomes your first style brief; so does the one an AI app fills in when it [starts a site for you](ai-apps.md#starting-a-new-site-from-a-description), once you've checked it. Up to 2,000 characters: from 1,600, the box shows how many you've used, and a longer one is kept as you wrote it but can't be saved until it's shorter.
- **Language:** the language your site is written in, chosen by name, such as _English (United Kingdom)_ or _German_. It decides how your site writes times and dates, such as _17:30_ and _29 December 2026_, or _5:30 PM_ and _December 29, 2026_. A new site starts in the English of the country your computer writes its dates for, whatever language its menus are in, when that English is in the list. For the United States, or a country with no English in the list, it starts as plain _English_, which writes them as Americans do. With the assistant on, **Start a Site…** lets you [choose another](assistant.md#writing-your-pages-words). When the language names a country, search engines take your address's country from it, so choose your business's own. A site you made earlier keeps its language until you change it here. Spelling checks use it too. The words your site writes itself, such as _Menu_, _Back to top_, _Accept all_ and the days of the week, are in this language when it's French, German or Spanish, and in English for any other.
- **Logo:** your business's logo, from Media. The Header shows it in place of the site's name or beside it; choose which, and its size, in the [Header's options](header-and-footer.md#header-and-footer). Search engines show it too, once your site has a web address. A logo with a transparent background looks best.
- **Logo for dark backgrounds:** a light version of your logo, such as a white one, from Media. The Header shows it in place of your logo wherever it sits on a dark colour: on a dark theme, on a dark section or on an image under a dark overlay, when its [Background](header-and-footer.md#the-header-on-the-first-section) is the first section's. Without one, your logo shows there too. While you drag a colour in Theme Studio, the Header changes to the other logo once you let go.
- **Site icon:** the small image in browser tabs and bookmarks. Choose a square image from Media.

  An [AI app](ai-apps.md) can set or clear the **Logo**, the **Logo for dark backgrounds** and the **Site icon** too, choosing among your images in Media, but only once you allow it: its question shows the new image, even while it works without asking. It can't add an image itself.
- **Show a back-to-top button:** a button that appears once visitors scroll down. It isn't shown in the editor.
- **Business type** and **More precisely:** what kind of business this is, such as _Restaurant_, _Plumber_ or _Vehicle repair_. Search engines use it. If what you offer isn't a place people visit, such as an app, choose _Services_, then _A new app or product_: search engines are then told nothing about opening hours, prices or a place on the map, and [Site Check](site-check.md) doesn't ask for them.
- **Help AI tools read your site:** adds a plain-text copy of each page to your website, for AI tools that read them. Search engines don't read them. Off unless you turn it on.
- **Ask AI companies not to train on this site:** asks the crawlers of OpenAI, Anthropic, Google, Apple and other AI companies not to use your site to train their AI. It's a request, not a block: well-behaved crawlers follow it, others may not. It turns off **Help AI tools read your site**, which would invite them in. Off unless you turn it on.
- **Labels on your site:** the words your site writes itself, in your own wording. Click **Change a Label**, choose one by where it shows, such as _Header and Footer: Menu_, and type what it should say. Remove it to go back to the standard label. The cookie banner's text is under **Analytics**.

## Web address

- **Web address:** where your site will be, such as `https://www.example.com`. Search engines and sharing need it. Without it your site has no sitemap and no image when it's shared.

## Social & sharing

- **Social profiles:** your pages on Facebook, Instagram, X, LinkedIn, YouTube, TikTok, GitHub or elsewhere. The **Social links** element shows them.
- **Share image:** the image shown when someone shares a page from your site. Each page can choose its own.
- **X username**.

## Contact details and opening hours

Shown under **Contact & hours**.

- **Business name**, **Email address**, **Phone number** and **Address**.
- **Opening hours:** add a row for each set of days, with the time you open and close.
- **Note on opening hours:** such as "Closed on bank holidays".
- **Price range:** as people would say it, such as "£" or "£10–£30". Search engines aren't told it, or the place on the map below, for _A new app or product_ or a personal site.
- **Latitude** and **Longitude:** where you are on a map. In most map apps, press and hold your place to see these two numbers.

The **Opening hours and contact** section and the **Map** show these details, and so can headings and text. When a detail is empty, the editor shows a reminder to add it here, but once you have opening hours it doesn't ask for a note on them.

{appName} also writes these details into your home page in a form search engines read, so they can show your hours and address. It only writes the details your pages show. If your business type is _Food and drink_ and you've filled in your **Web address**, it also tells them which page has your **Food and drink menu**. For a restaurant without one, it's the page with your **Pricing** section.

## Search engines

- **Let search engines show the site:** turn it off while the site isn't ready to be found.
- **Include a sitemap for search engines:** a list of your pages that helps search engines find them. Needs the web address.
- **Google verification code** and **Bing verification code:** paste the code from Google Search Console or Bing Webmaster Tools, to prove the site is yours. Nothing is sent from {appName}.
- **Old addresses kept working:** the old addresses of pages you renamed or moved after publishing, each with the page it goes to. **Remove** one to stop it working. **Add an Old Address** for a page of an older website: type its address, such as `old-page.html` or the whole address copied from your browser, and choose the page it goes to. See [Keeping old addresses working](pages.md#keeping-old-addresses-working).

## Analytics

- **Google Analytics measurement ID:** such as `G-ABC123DEF4`, to count your visitors. Leave it empty for no analytics.
- **Ask visitors before counting them (cookie banner):** shows a banner with _Accept all_ and _Decline_. Google Analytics only starts if a visitor accepts. With the banner off, visits are still counted, but without cookies and in less detail.
- **Banner text:** your own wording for the banner. Accepting also loads videos and maps.

With Google Analytics on, **Add Page › Cookie Policy Page** writes a page about your site's cookies for you to check. See [Terms and cookie pages](pages.md#terms-and-cookie-pages).

## Forms

- **Form service:** where your forms send their messages. See [Forms](forms.md).

## Custom Code

In Advanced mode, a **Custom Code** section adds code of your own to every page. See [Custom Code](custom-code.md).
