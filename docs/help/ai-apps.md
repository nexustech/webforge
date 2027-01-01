---

id: ai-apps
title: AI apps
summary: Let an AI app on this computer, such as Claude, read and change the site you have open.
related: [undo-and-history, version-history, site-check, what-you-get]
updated: 2027-01-01
---

# AI apps

You can let an AI app on this computer, such as Claude Desktop, work on the site you have open: ask it to rewrite a page's text, add a section or check the site. Each change it makes is a step in [Undo History](undo-and-history.md), named after the app, so you can undo it like your own.

This is off until you turn it on. When it's on, apps on this computer can connect, with nothing to paste; nothing on the internet or on another computer can.

An app you add reads your site's content to work on it, and may send what it reads to the company that makes it. What it reads goes from {appName} to the app on this computer, not to the makers of {appName}. If your site holds other people's details, such as names in testimonials, staff or contact details, an app may read them. Only add an app you trust with your site. **AI Apps** says this too, above **Let AI apps connect**.

While it's on, any program on this computer can read and change the site you have open, even one you haven't added, and even one running in another person's account on the same computer. While one is connected, the title bar shows it as _Unlisted AI app_, and {appName} asks you before each change it makes. If you share this computer, or don't trust every program on it, turn AI apps off when you're not using them.

## Turning it on

Choose **File › AI Apps…** (or search for it in **Search Commands…**, or choose **Open AI Apps…** in [Settings](settings.md#ai-apps)) and tick **Let AI apps connect**. Untick it to cut off every app at once.

## Connecting Claude Desktop

You need Claude Desktop installed on this computer.

1. Click **Add AI App…**, at the bottom of the window. It waits for **Let AI apps connect** to be ticked, and says so when you point at it or reach it with Tab. **Claude Desktop** is already chosen, and named so. Click **Add**.
2. Click **Install in Claude Desktop**. Claude Desktop opens {appName}'s extension and asks whether to install it.
3. In Claude Desktop, install the extension. There's nothing to paste.
4. Back in {appName}, click **Done**. You can do this before Claude Desktop connects: it can take as long as it needs, and {appName} keeps it in your AI apps until you remove it.

Now ask Claude about your site, or ask it to make a change.

If {appName} says **Nothing opened the extension**, Claude Desktop may not be installed. Install it, then open the file {appName} shows in its folder with Claude Desktop.

### If Claude can't reach your site

Claude can reach your site only while {appName} is open and **Let AI apps connect** is ticked. If Claude says {appName} isn't answering, open {appName} and check that box.

Before it sends anything, the extension checks that it really is {appName} answering. If the check fails, Claude says {appName} didn't answer as it should, and nothing is sent. That happens when:

- {appName}'s address for AI apps has changed: add Claude Desktop again, and install its new extension;
- another program is answering at {appName}'s address while {appName} is closed: open {appName}, then ask Claude again.

If you removed Claude Desktop from your AI apps, Claude says {appName} doesn't have it: add it again there, and install its new extension.

Each new extension is a newer version of the one Claude Desktop has, so it takes the old one's place. If Claude Desktop lists both, remove the older one in its settings.

An extension installed before this version asked for a key. It keeps working only if Claude Desktop is still in your AI apps and the key was pasted in whole. If Claude says {appName} didn't take the key, or that something else is answering, remove Claude Desktop in AI apps, add it again, and install its new extension.

## Your AI apps

**Your AI apps** lists each app as _Connected_, _Not connected_ or _Not connected yet_ (it hasn't connected since you added it). An app waits as long as it needs to connect: it stays in the list until you remove it. While one is connected, an icon in the title bar says so, with its name; click it to open AI apps.

If {appName} couldn't read your AI apps, it says so where they'd be listed: click **Try Again**.

If {appName} says **Your AI apps couldn't be read, so they need connecting again**, the file they were in is damaged. {appName} says this as it starts, until you open **AI Apps**, and keeps the file. Tick **Let AI apps connect**, then add each app again. For Claude Desktop, install its new extension too.

Under an app that connects directly, such as Claude Code, VS Code or Cursor, its row shows the app's own **Address**, while **Let AI apps connect** is ticked. To give it to the app again, select it, or click **Copy this app's address** beside it. Claude Desktop's row shows none: its extension holds its address.

A program you haven't added that connects shows in the title bar as _Unlisted AI app_, and its changes are named so in Undo History. It can't be let work without asking.

An app that connects directly, such as Claude Code or VS Code, added before this version of {appName}, says _Added before this version: set it up with its own address to see when it connects_. It still works, as _Unlisted AI app_. To see its name again, copy the address from its row and put it in the app's settings for MCP servers, in place of the one it has. Once it connects there, its row says whether it's connected.

To stop an app reaching your sites, click **Remove “_name_”…** beside it, then **Remove**: {appName} stops answering it at once. To use it again, add it again. For Claude Desktop, remove {appName}'s extension in Claude Desktop's settings too, unless you'll add it again. Removing an app doesn't stop a program reaching {appName} at its address as _Unlisted AI app_: untick **Let AI apps connect** for that.

If {appName} says **{appName}'s address for AI apps has changed**, another program was using {appName}'s address while it was closed. Apps that connect directly, such as Cursor or Claude Code, have the old address, so {appName} removes them: add them again with the new one. Claude Desktop checks it's {appName} before it sends anything, so it stays, but its extension has the old address: remove it and add it again, then install its new extension. {appName} says this as it starts, until you open **AI Apps**.

## Starting a new site from a description

You can ask an app to start a whole new site, such as "a site for my garage, Rapidfix Vehicle Repair, in red". The app never makes the site itself. {appName} opens **Start a Site** filled in with what the app chose: the kind of business, the name, what you do, a template, its pages, the colours and any contact details. It opens on the last step, so you can check each step with **Back** and change anything.

If you told the app how the site should look and feel, such as "calm, for families, nothing loud", it can fill in a **Style brief** too, at the top of the last step. Read it there, and change it or clear it as you like: what you leave is kept with your site as its style brief, which the app reads before it styles the site. It's never published, and you can change it later in [Site Settings](site-settings.md#general). If the app sends none, the step doesn't ask, and your site starts without one.

Nothing is made until you click **Create Site**. The site you have open is saved first, and the new one opens in its place. Click **Cancel** and nothing is made: the app is told you said no.

An app can't start a new site while you're in [Content mode](the-editor.md#design-and-content-mode), or while you have **Start a Site** or **New Site** open yourself, or opening.

### Build a site from a description

{appName} offers apps a prompt, **Build a site from a description**, which Claude Desktop lists with its other prompts. Choose it, describe your business and the site you want, and the app works in this order:

1. it starts the site with **Start a Site**, for you to check and create;
2. it makes the pages, sections, text and colours as one set of changes, which you allow once (see [Many changes at once](#many-changes-at-once));
3. it runs Site Check, and asks you for your own images to replace the template's;
4. it opens the [Preview](preview.md) in your browser;
5. it tells you what's still yours to do: your photos, where the contact form sends messages, and publishing.

### Links

An app can make the links you can make in the link dialog, in text and in a button's link: to one of your pages, a section on a page that has an anchor, a file in Media, an email address, a phone number or another website. A link to one of your pages follows the page if you rename it.

## Images

An app never adds an image itself, and {appName} downloads nothing. To use your own photos, the app asks you: {appName} shows **_app_ asks you to add images or files**, with the app's reason, such as "Photos of your workshop and team".

- Click **Add Files…** to choose them on your computer, as **Add Images or Files…** in [Media](media.md#adding-files) does. They're added to Media as one step in Undo History, and the app is told which you added.
- Click **Not Now**, or choose no files, and nothing is added.

Take as long as you need to choose: the app waits. If you're still choosing after about 25 seconds, the app is told you are, and it asks again a little later for what you added. While you choose, it can't ask you for more files. If you leave the question itself unanswered for a minute, it closes, and nothing is added.

A site made from a template starts with the template's images. Site Check's tip **Images from the template** lists those your pages still show, so you and the app know which to replace. When an app puts a new image in place of another, the alt text that described the old one is cleared, as it is when you do it, and the app is told to ask you to describe the new image or write a description itself.

## What an app can do

An app works on the site you have open in {appName}, and only that one. It can:

- read your site's pages, settings and theme, and the sections and elements it can add, with their options;
- add, change, move and delete sections and elements, and change text;
- add, rename, move and delete pages, and change a page's title, description, **Hide in menu** and **Hide this page from search engines**, as [Page Settings](pages.md) does. When an app renames a page of a site you've published, the page's old address keeps working, as **Rename…** does, in the same step: see [Keeping old addresses working](pages.md#keeping-old-addresses-working);
- change your business's details in [Site Settings](site-settings.md): its name, description, language and type, web address, contact details, opening hours, social profiles and search engine settings;
- switch your site to another of the built-in [themes](themes.md#choosing-a-theme), with a [font pairing](themes.md#font-pairings) if you like. It reads the same words about each that you do, what it's like and who it suits, so you can ask for "something warmer" or "a theme for a law firm". It isn't told about **My themes**, the ones you've made: choose one of those yourself in the Theme tab;
- change the theme, all of it or one part, such as the line height of your headings. The app is told what every setting does and the values it can have, and which of the theme's colours the change leaves hard to read, as [Site Check](site-check.md) finds them, with a shade of each that reads, where there is one. It can also check a change to the theme first, without making it;
- see what's in [Media](media.md), and place your images in elements. It can see which image is your logo, and an image's main colours, which {appName} works out on your computer, to match the theme to your logo. It never sees the image itself;
- set or clear your **Logo** and **Site icon** in [Site Settings](site-settings.md), choosing among the images in Media. It always asks first, and the question names the image before and after by its file name and shows the new one small;
- make a section or element for your site when none of the built-in ones does what you ask, and read and change the code of one [made for your site](elements.md#a-section-or-element-made-for-your-site). You [look at it, then keep or discard it](elements.md#reviewing-what-an-ai-made), in {appName}. See [Asking an AI to make one](elements.md#asking-an-ai-to-make-one). In Content mode it can only read the code;
- read your site's **Style brief** (see [Site Settings](site-settings.md#general)) before it styles your site, and take your wishes there into account. It can propose a new one, but always asks first, showing the brief before and after, even while it works without asking. Not in Content mode;
- ask you to add images or files (see [Images](#images));
- run [Site Check](site-check.md), and open the [Preview](preview.md) in your browser. The app is told the page's address, which works on this computer only, so it can look at its work: how the page looks at desktop and phone widths, and whether its images show. It sees the Preview only when it opens it in your browser, so you see it too.

It can't change publishing, forms, analytics, Custom Code or search engines' verification codes: those stay yours. It can't read your Custom Code either. It never adds an image or file itself.

### Examples, never made-up facts

An AI never passes off a made-up fact as yours. If it needs one you didn't give, such as a price, an opening time or a phone number, it writes an example, and {appName} marks that text as one. {appName} also marks any text that holds such a detail it can't find in [Site Settings](site-settings.md) or elsewhere on your site, whether the AI said so or not. In a price, any number you didn't give counts, whatever the currency. In a text, a price in figures or in words does, such as £45 or two hundred dollars. On your site, a price is found where it's in a price's own place, or written in a text with its currency or its decimals: £45 or 4.50, not 45 alone. A price only in Site Settings, a page's title or description, or an image's alt text isn't looked for. {appName} can't see what you told an AI app, so a detail you gave it may be marked too: check it and click **This Is Correct**. A testimonial or a quote an AI writes is always an example, as are the words and names on a **Carousel**'s slides once it gives them the _Testimonials_ layout, and so is a rating it gives, even one you told it: check it and click **This Is Correct**. [Site Check](site-check.md)'s **Examples to check** lists each, and publishing waits until you've edited it or clicked **This Is Correct**. What you've checked stays checked until its text or rating changes. On the page, an example has a dotted violet outline and an **Example** chip, but a price has only the chip (see [Examples](editing-on-the-page.md#examples)).

Some changes ask you first, with **Allow**:

- changes that reach every page: the theme, a new page with a menu entry, deleting a page, Site Settings, the Header or Footer, or a shared section;
- changing where visitors' money or details go, such as a Buy button's payment link, even on one page, though not a link to one of your own pages that replaces no web address, email address or phone number. The question names the element, such as the plan by its name, and where the link goes now and would go: a web address, or one of your pages, files or lists by its name.

A change to Site Settings names each setting it changes, from what it is to what it would be, such as _Language: from English to French._ More than two lines of opening hours, and your place on a map, are only said to change.

Deleting a page asks as **Delete Page** does, and says how many pages change: links to it on other pages stop working. An app can't delete the Home page or _Page not found_.

The question waits for your answer, however long you're away: walking away isn't a no. **Allow** makes the change when you come back. If you haven't answered within about 25 seconds, the app is told the change is waiting, with a number it can ask about later, so it can find out whether you allowed it without asking you to look. If it sends the same change again meanwhile, it isn't made twice. Until then, it waits to send other changes. If the app gives up within those 25 seconds, or you close the site, the question closes and nothing changes. Only **Cancel** is a no, and after one the app waits a little before it asks you again.

In [Content mode](the-editor.md#design-and-content-mode), an app can change text and content only, and can't start a new site. It can change your business's name, description, contact details, opening hours and social profiles, and a page's title and description. It can't add, move, rename or delete pages, hide them, or change other settings. It can still see Media and ask you for images.

Before an app's first change after you open your site, {appName} saves a version of it, _Before app's changes_, in [Version History](version-history.md). It saves one for each app, however often the app reconnects, until you open the site again.

### How an AI is told to design

{appName}'s themes and sections are designed already, so an AI app is told to choose well among them, as the [assistant](assistant.md) is:

- to start a new site from the theme that suits your business, and keep its fonts, which are chosen to go together;
- to choose a theme when you ask for a new look, and to adjust the look through the [theme](themes.md) rather than one element at a time, checking first which colours a change would leave hard to read, and fixing them;
- to keep to one strong colour, your theme's **Brand** colour, for what should stand out;
- to vary the sections down a page, and break up a long page with a section whose **Colours** are set to _Reversed_;
- to make your home page's main heading say what your business does and where, and each button say what happens when it's clicked;
- to set the site's **Animations** once for the whole site rather than section by section, to keep it gentle, and never to animate a page's main heading or first image, which visitors should see at once.

It's told about the words it writes too: to use the tone you ask for, or the one your site already has, and plain words otherwise; to say what your business does before any praise; and to leave a customer's quote as it is. It writes in your site's language. If you write to it in another while your site is in English and its pages still hold a template's words, it's told to ask which you want, then change **Language** in [Site Settings](site-settings.md).

An app is told all this as soon as it connects, whether or not it uses **Build a site from a description**, and so is the rule on [examples](#examples-never-made-up-facts) above.

### Working without asking

To let an app get on while you're away, let it work without asking. It then makes changes that reach every page, such as the theme, a new page in the menu or the Header, without a question. Either:

- in **AI Apps**, under the app, tick **Work without asking on this site**; or
- in its question, click **Allow, and Don't Ask Again on This Site**, which ticks the same box.

It's for the site you have open, and it stays on until you untick it: closing the site or {appName} doesn't turn it off. Untick it in **AI Apps** and the app's next change asks again. Each app has its own box, and each site its own tick. Removing the app clears it. {appName} keeps the setting itself: it isn't saved with your site, a copy of your site opened from **Save a Copy as ZIP…** starts with it off, and the app can't tick it.

Only let an app work without asking if you trust every program on this computer. {appName} knows an app by its address, or by its extension, not by a key, so another program that finds out that address can act as that app: with its name, and working without asking as it does. Its changes are still steps in Undo History, named after that app, so you can undo them.

While an app works without asking on the site you have open, the AI apps icon in the title bar changes to a lightning bolt, and says which app. With AI apps off, nothing can connect, so the bolt goes; the box stays ticked for when you turn them on again. Each change is still a step in [Undo History](undo-and-history.md), named after the app, so you can undo it, and the version _Before app's changes_ is still saved first.

Some changes ask whatever you chose:

- changing where visitors' money or details go, such as a Buy button's payment link or a form's address. A link to one of your own pages, or a section on one, doesn't ask, unless it replaces a web address, email address or phone number, such as a payment link;
- changing your web address, phone number, email address or a social profile, or whether search engines may show your site;
- changing your **Logo** or **Site icon**;
- starting a new site.

In Content mode, an app still can't change what Content mode doesn't allow. Your site's language is one: change it yourself, in **Site › Site Settings…**.

### While you were away

When you come back to {appName} after an app has worked without asking, **While You Were Away** shows what it changed while you were gone, app by app and page by page. Changes that reach every page, such as the theme, are listed under **Every page**.

- Click **Show** and a page's name to go to that page.
- **Undo All of** the app's **Changes** puts your site back as it was before the first of those changes, from the last version [Version History](version-history.md) saved before it. Any other change made since is taken back too, so another app's changes listed after it go from the list. It's one step in [Undo History](undo-and-history.md), so **Undo** brings the changes back, and {appName} saves your site as it was just before, in Version History.
- **Keep** closes it, and keeps the changes.

It shows only what an app changed without asking while {appName} wasn't the window in front.

### Many changes at once

For a bigger job, such as building out your pages, an app can send its changes together, with a title such as "Build the Rapidfix site". {appName} checks every change first. If any of them can't be made, nothing changes and the app is told which one. Then it asks you once, with **Allow**, and says what the changes would do. First, set apart, any change to where visitors' payments or details go, such as a Buy button's payment link, and any change to Site Settings, each from the old value to the new one. Then:

- the pages added, deleted, renamed and moved, and those whose **Page Settings** change;
- any page it hides in the menu or from search engines, or shows again, from before to after;
- whether the theme changes;
- how many sections and elements are added, changed, moved and removed;
- the other changes that would have asked on their own, such as a change to the Header.

A long list names the first ten, and counts the rest. If the question is longer than the window, it scrolls, and **Allow** and **Cancel** stay in view.

If you allow it, {appName} saves a version of your site first, _Before app's changes:_ and the title, unless it saved one before a change to every page in the last five minutes. Then it makes every change as one step in Undo History, named after the title, such as **AI (Claude Desktop): Build the Rapidfix site**. One Undo takes it all back.

In Content mode, a set of changes that holds even one change Content mode doesn't allow is refused whole.

An app reads your site's content to work on it, and what it does with it is up to the app: Claude, for example, sends what it reads to Anthropic to answer you. Only add an app you trust with your site.

## ChatGPT

ChatGPT has no choice of its own in **Add AI App…** yet. Its desktop app can add a server on this computer by its address, in **Settings › MCP servers**, for Codex to use; ChatGPT doesn't say that its ordinary chats can use it.

1. In {appName}, click **Add AI App…**, choose **Another app**, name it "ChatGPT", and click **Add**.
2. Click **Copy this app's address**.
3. In ChatGPT's desktop app, open **Settings › MCP servers**, and add a server at that address (Streamable HTTP), named `webforge`.

As with the other developer tools, ChatGPT can't check who answers at the address (see below).

## For developers: Claude Code, VS Code and other apps

Developer tools connect to {appName} directly, at an address on this computer. Each app you add gets its own, `http://127.0.0.1:<port>/mcp/<id>`, which tells {appName} which app it is: it isn't a key, and there's no key to paste. **Add AI App…** sets up Claude Code and VS Code for you, and shows the address for any other app.

While **Let AI apps connect** is ticked, **AI Apps** shows {appName}'s address under it, port and all, as **Address for AI apps**. An app set up at that address, without an id, connects as _Unlisted AI app_. Select it, or click **Copy the address** beside it. If AI Apps says {appName} couldn't start listening for AI apps, nothing can connect: untick **Let AI apps connect**, then tick it again.

Unlike Claude Desktop's extension, these tools can't check who answers at the address. While {appName} is closed, another program on this computer could answer there and read what the tool sends. So turn {appName}'s server off in the tool while {appName} is closed: in Claude Code, with `/mcp`; in VS Code, with **MCP: List Servers** › **webforge** › **Stop Server**.

### Claude Code

You need [Claude Code](https://code.claude.com/docs/en/setup) installed.

1. Click **Add AI App…**, choose **Claude Code**, and click **Add**. {appName} shows the **Address** it adds Claude Code at, then two steps.
2. **Add {appName} to Claude Code:** click **Copy the add command**, and run it in a terminal, or in PowerShell on Windows. It adds {appName}'s server, named `webforge`, at Claude Code's own address, for all your projects:

   ```
   claude mcp add --transport http --scope user webforge http://127.0.0.1:<port>/mcp/<id>
   ```

3. **Start Claude Code.** When it connects, {appName} says so, without you closing anything, and in Claude Code `/mcp` lists `webforge` as connected. Then click **Done**: you can click it before Claude Code connects, too.

If Claude Code says a server named `webforge` already exists, from an earlier time you added it, remove that one first with `claude mcp remove --scope user webforge`, then run the command again.

### VS Code (GitHub Copilot)

You need VS Code with GitHub Copilot, whose agent mode uses {appName}'s tools.

1. Click **Add AI App…**, choose **VS Code (GitHub Copilot)**, and click **Add**.
2. Click **Install in VS Code**. VS Code shows {appName}'s server, named `webforge`: click **Install**.
3. In VS Code, start the server if it doesn't start itself: **MCP: List Servers** › **webforge** › **Start Server**. There's nothing to paste.
4. Back in {appName}, click **Done**. In Copilot Chat, choose **Agent**, and ask about your site.

If {appName} says **VS Code didn't open**, VS Code may not be installed. Install it, then click **Install in VS Code** again.

If VS Code already has a server named `webforge`, from an earlier time you added it, remove that one first: **MCP: List Servers** › **webforge** › **Uninstall**.

### Other apps

1. Click **Add AI App…**, choose **Another app**, give it a **Name** such as "Cursor", and click **Add**.
2. {appName} shows the app's own **Address**. Click **Copy this app's address**.
3. In the app's settings for MCP servers, add an HTTP (Streamable HTTP) server at that address. It needs no header or key.

Some things to know:

- The port is chosen once and kept, so the address stays the same each time {appName} starts, unless another program takes it (see [If an AI app stops connecting](#if-an-ai-app-stops-connecting)).
- Requests from web pages are refused. Requests from this computer need no key: the id in an app's address names it, and an address without one connects as _Unlisted AI app_. An id {appName} doesn't have, of an app you removed, is told it isn't added.
- {appName} never logs what an app sends or reads, only which tool it used.

### If an AI app stops connecting

If another program used {appName}'s port while {appName} was closed, {appName} chooses a new one, so its address for AI apps changes. **AI Apps** says **{appName}'s address for AI apps has changed** beside the new address. An app set up with the old address can't connect until it has the new one, and {appName} removed apps that connect directly, such as Claude Code, so add them again.

For Claude Code:

1. In a terminal, remove the server Claude Code has at the old address:

   ```
   claude mcp remove --scope user webforge
   ```

2. In {appName}, click **Add AI App…**, choose **Claude Code**, and follow its steps (see [Claude Code](#claude-code)). Its add command holds the new address.

For another app, add it again in **AI Apps**, then put its new address in its settings for MCP servers, in place of the old one.

If an app that connects directly, such as Claude Code, VS Code or Cursor, stops connecting and AI Apps doesn't say the address has changed, check that **Let AI apps connect** is ticked. If it is, copy the address from the app's row in **AI Apps**, and put it in the app's settings, in place of the one it has. For Claude Desktop, whose row shows no address, see [If Claude can't reach your site](#if-claude-cant-reach-your-site). Don't give it the address under **Address for AI apps**: an app there connects as _Unlisted AI app_, which {appName} asks about before each change, and its row in AI Apps never says it's connected.
