---

id: settings
title: Settings
summary: {appName}'s own preferences, such as its appearance, Simple or Advanced mode, your devices and where updates come from.
related: [site-settings, the-editor, ai-apps, assistant]
updated: 2026-12-16
---

# Settings

**Settings** (**File › Settings…**, or Ctrl+, on Windows; on a Mac, **{appName} › Settings…** or Cmd+,) has two parts:

- **App:** how {appName} works for you, on this computer, for every site. Described below.
- **This site:** the open site's [Site Settings](site-settings.md).

Settings opens on the start screen too, before any site is open, with the app's parts alone: **Interface**, **Devices** and **Updates**.

Click **Save** to keep your changes. Once you've changed something, clicking outside Settings doesn't close it, and **Esc** or its **×** asks _Discard your changes?_ first; **Cancel** closes it without saving.

## Interface

- **{appName}'s appearance:** _Same as my computer_, _Dark_ or _Light_. This is how {appName} itself looks; it never changes your website. _Same as my computer_, the first choice, follows your computer's light or dark setting, and changes with it while {appName} is open. **View › Use Light Appearance** (or **Use Dark Appearance**) switches to the other one too.
- **Editing:** _Simple mode_ or _Advanced mode_. Advanced mode adds the Edit panel's Advanced tab, Custom Code and spacing in px. See [The editor](the-editor.md#simple-and-advanced-mode).
- **Text size:** makes all of {appName} bigger or smaller, from 80% to 150%: its text, buttons and panels. Your website stays as it is. **View › Zoom In Interface** and **Zoom Out Interface** (Ctrl+Alt+= or Ctrl+Alt+Plus, and Ctrl+Alt+Minus) change it too. On small screens, large text sizes may not leave room for every button: a screen 1280 pixels wide has room at every size, and one 1024 pixels wide up to 125%.
- **Ask before changes that reach beyond this page:** on, {appName} asks before a change that reaches other pages, such as deleting a page, switching the theme or replacing text everywhere. Off, each is made at once, and a message says how many pages it changed, with **Undo**. A question's **Don't ask me again** turns it off too. A change Undo can't bring back always asks.
- **Show tips:** a short tip the first time you reach some parts of {appName}, such as the first time you select something or switch to Content mode. Each tip shows once. Turn it off to see no more tips.
- **Show the tour and tips again:** tick it and choose **Save** to start over. The tour is offered the next time a site opens, and each tip shows once more. See [Getting started](getting-started.md#the-tour).

## Devices

**Your devices** adds screen sizes of your own to the canvas's device list, such as your own phone or a large monitor. Give each a **Name**, a **Width in pixels** and a **Height in pixels**, between 320 and 2560. You can also add one from the canvas toolbar's **Add device…**.

## Version History

**Versions kept:** how many of the versions {appName} saves by itself to keep for each site, from 5 to 100 (20 at first). Versions you save yourself, and those you [keep](version-history.md#keeping-a-version-saved-for-you), are always kept. See [Version History](version-history.md).

## Updates

**Get updates from:** _Stable_ or _Beta_. Beta gets each new version of {appName} first, to try it out; Stable gets it once it has gone well on Beta.

- Until {appName} 1.0, every new version is a Beta version, so {appName} gets its updates from Beta unless you choose Stable. From 1.0 it's Stable, unless you choose Beta.
- Going back from Beta to Stable never puts an older version on: {appName} waits for a Stable version newer than the one you have.

How updates arrive is in [Getting started](getting-started.md#updates). A Windows install of {appName} looks for a new version when it starts and every six hours, on GitHub, where its new versions are published, and Settings says so above this choice. It sends nothing about your sites. On a Mac, {appName} doesn't look for new versions by itself yet: Settings says so, and to update it, download the new version and install it over this one.

## Assistant

**Assistant Settings…** opens the [assistant](assistant.md)'s settings: turning it on or off, where its requests go, the model that answers and its monthly limit. What you change there happens at once, without **Save**. Settings stays open behind it, with any changes you haven't saved yet.

## AI apps

**Open AI Apps…** opens [AI apps](ai-apps.md), where you let AI apps such as Claude work on your site. What you change there happens at once, without **Save**. Settings stays open behind it, with any changes you haven't saved yet.
