---

id: saving-and-backups
title: Saving, copies and backups
summary: How {appName} saves your work, how to copy a site to another computer, and what happens if something goes wrong.
related: [version-history, undo-and-history, export, getting-started, what-you-get]
updated: 2027-01-02
---

# Saving, copies and backups

## Your site's file

Each site is one file, ending `.wforge`, wherever you chose to save it. Its pages, images, files and settings are all inside. Double-click it to open the site in {appName}.

If you save a file under a name without its ending, such as "bakery.com", the ending is added: "bakery.com.wforge". If that folder already has a file of that name, you're asked before it's replaced. Usually your computer asks, in its own words. If {appName} asks, **Choose Another Name…** leaves that file alone and lets you type another name, and **Replace** puts the new one in its place for good.

## Saving

{appName} saves as you work, so there's no Save button. It saves a moment after you stop typing, and when you switch page, switch to another program or close the window. If Windows shuts down or restarts, or you sign out, {appName} saves your changes and closes first. If they can't be saved, or a dialog is open with changes in it, it [asks before it closes](#closing-while-changes-arent-saved). Press Ctrl+S (Cmd+S on a Mac) to save at once.

A name you're still typing, such as a layer's in Layers, is saved too when you close the window, open another site or press Ctrl+S.

The title bar shows **Saved** or **Saving…**, to the right of **Redo**. If a save fails, it shows **Not saved** with a red warning mark: point at it, or click it, to read why your changes weren't saved and what to do. Most of the time {appName} tries again by itself after your next change. Two problems need something from you:

- **The site's file is read-only.** Nothing you change is saved until you allow changes to the file and open the site again, so make a note of what you've changed first. Close the site. On Windows, right-click its file, choose _Properties_ and clear _Read-only_. On a Mac, select the file, choose _File › Get Info_ and clear _Locked_. If it isn't ticked, another program, such as a backup, may have been using the file: opening the site again is enough. If the file is on a disc, or somewhere you can't change files, copy it to a folder of your own and open the copy.
- **One of your changes can't be saved.** Nothing you do after it is saved either, until it's put right. If you know what you last emptied or changed, put that right first, so you keep the rest. If you don't, press Ctrl+Z (Cmd+Z on a Mac) until the title bar says **Saved**. If it happens again, tell us with **Help › Report a Problem…**.

### Closing while changes aren't saved

If your latest changes can't be saved when you close {appName} or your site, or open another site, {appName} tries once more, then asks: _Your latest changes aren't saved. Close anyway?_

- **Keep Working** leaves your site open, just as it is. Point at **Not saved** in the title bar to see why, put it right, then close again. If you were making a new site, or opening one from a ZIP file or a version, it may already be saved: {appName} then says where, and you can open it later.
- **Close Without Saving** closes the site. Your changes since it last said **Saved** are lost, and Undo can't bring them back.

If a dialog is open with changes in it, such as Site Settings, {appName} asks _An open dialog has changes that aren't saved. Close anyway?_ These changes are saved only when you finish in the dialog, with **Save** for example.

- **Keep Editing** leaves the dialog open, with your changes in it.
- **Close Without Saving** closes the site, and the dialog's changes are lost.

If your latest changes can't be saved either, one question asks about both, with **Keep Working** in place of **Keep Editing**.

If your site is still being published too, the same question says so. If your changes are saved and only the publish is unfinished, {appName} [asks about that alone](publish.md#if-you-close-your-site-while-its-publishing).

If Windows is shutting down, it says {appName} is stopping it, and waits for your answer. If you choose _Shut down anyway_ there, or the computer turns off, those changes are lost.

Until your changes are saved, [publishing](publish.md), saving or restoring a [version](version-history.md), **Clean Up** and **Save a Copy as ZIP…** stop and say why, as they'd miss them. [Export](export.md) still works, and has your latest changes: it's a way to keep a copy of the website as you see it.

The [assistant](assistant.md) and [AI apps](ai-apps.md) can still change your site then, but the version {appName} saves before their first change can't be saved. It tries again before their next change, and that version then has the changes they made meanwhile. Undo still takes those back.

## Opening sites

- **File › Open Site…** (Ctrl+O) opens a site's file.
- **File › Open Recent** lists the last five sites you opened, by the name in Site Settings. Where two have the same name, each has its folder beside it, or its file's name when they're in the same folder. **Clear Recent…** empties the list but keeps pinned sites; it never deletes a site. If the list can't be read, {appName} says so and lists none: open your site with **Open Site…** instead.
- Opening another site saves the one that's open first. If it can't be saved, is still being published, or has a dialog open with changes in it, {appName} [asks you](#closing-while-changes-arent-saved). The question is a window of its own, so if you can't see it, it may be behind this one.
- **File › Close Site** closes your site and shows the start screen. If that takes more than a second, a message says it's closing. If it can't be closed, a message says so and it stays open.

## Versions

To keep your site as it is before a big change, and go back to it later, save a version: **File › Save Version…** (Ctrl+Alt+S). {appName} saves some by itself too, such as one at the start of each day you edit. See [Version History](version-history.md).

## A copy of your site as a ZIP file

**File › Save a Copy as ZIP…** saves your whole site, with its images, versions and settings, as one ZIP file. Use it to keep a backup somewhere safe, or to move the site to another computer. Passwords for publishing don't go in it, nor any version saved by an early test version of {appName} (see [A site from an early version](#a-site-from-an-early-version)), which this one can't open. If saving the copy takes more than a second, a message says so until it's done.

**File › Open Site from ZIP…** opens such a ZIP again. {appName} asks where to save it as a new site. Once it's open, a notice says where its file is saved: it's a site of its own, and the ZIP stays as it was.

This isn't your website: to make that, see [Export](export.md).

## Backups

Backups are for when your site's file is damaged or can't be opened; to go back to an earlier state of your site, use [Version History](version-history.md). While you work, {appName} keeps backups of your site's file on this computer: one when you open the site, then one every half hour while you edit. It keeps the last five.

If your site's file is ever damaged (for example by a sync service such as OneDrive or Dropbox), {appName} says so when you open it, and offers:

- **Restore Latest Backup**;
- **Choose a Backup…**.

The damaged file is kept beside the restored one, so nothing is lost. {appName} checks a backup before it offers it. If the newest can't be opened, the button says **Restore This Backup** and the message says when that one is from. If the newest was saved by a newer version of {appName}, the message says so: choose **Cancel** and update {appName} first if you want that one. If the newest couldn't be checked just then, the message says that too: choose **Cancel** and open the site again to try it. If a backup you choose can't be opened, {appName} says so, changes nothing and asks again.

If there's no backup of it yet, or none that can be opened, {appName} says the file is damaged and can't be opened, and what to do: choose another file, or a copy of the site you saved. If the only backup that may open was saved by a newer version of {appName}, it asks you to update first.

Your open site, if you have one, is saved again just before a backup is restored. If that can't be done, {appName} [asks you](#closing-while-changes-arent-saved), and **Keep Working** restores nothing.

### A site this version can't open

Now and then a site's file isn't damaged, but this version of {appName} can't open what's in it. {appName} says so and leaves the file as it is. Trying again is safe: it takes no backup of a site it can't open, so your earlier backups stay. An update to {appName} may open the site, so try that first.

If {appName} has a backup that it can open, it says when that one is from. **Restore This Backup** opens your site as it was then, and keeps the file you have now beside it, with "before restoring" in its name. **Cancel** changes nothing.

If it has none, [tell us](#reporting-a-problem) with **Help › Report a Problem…**.

## A copy from before an update

Now and then a new version of {appName} saves sites in a newer way, which the version before it can't open. So the first time the new version saves a change to a site made in an older one, it first keeps a copy of the site's file exactly as it was. Opening a site without changing it keeps nothing and changes nothing.

When it keeps one, {appName} says so, with a **Save…** button. **File › Save the Copy from Before the Update…** does the same; it's only there for a site that has such a copy. It saves the copy as a site file of its own, named for the versions of {appName} that open it, such as "Rosa's Bakery (for {appName} 0.3.1)". Open that file in the older version.

- The copy stays on this computer, with the backups, until you save it somewhere else. There's one for each site file, so a copy of a site's file you made yourself has its own; a later update replaces it.
- If {appName} can't keep the copy, for example because the disk is full, it doesn't save your change either, and the title bar says why. It tries again with your next change.

## A site from a newer version

A site saved by a newer version of {appName} doesn't open in an older one. {appName} says it was saved by a newer version and asks you to update. It changes nothing in the file, and your backups stay as they are.

## A site from an early version

A site saved by an early test version of {appName}, before version 0.6.0, doesn't open in this one. {appName} says so and changes nothing in the file.

To bring it here, open the site in {appName} 0.6.0 and choose **File › Save a Copy as ZIP…**. Then, in this version, choose **File › Open Site from ZIP…** and open that ZIP. Its versions come with it. Opening and saving the site in 0.6.0 isn't enough: {appName} only rewrites a site in its own format once you change something.

- **Versions** saved by those early versions can't be shown, restored or published. Version History says so if you choose one.
- **A site's ZIP** made with an early version doesn't open here either: open that ZIP in {appName} 0.6.0 with **Open Site from ZIP…**, then save a new ZIP from it there. A ZIP of a site that has versions from an early version opens without those versions.
- **Something copied** in an early version can't be pasted. Copy it again from a site open in this version.

## If {appName} closes unexpectedly

Your work is saved as you go, so it's there when you open {appName} again, except perhaps a change you made just before. {appName} also saves a crash report on your computer. It contains none of your site's content or personal details, and it's never sent anywhere.

The next time you open {appName}, a message at the bottom of the window says it closed unexpectedly and to check that your latest changes are in your site, after the tour's offer if that's showing. You don't have to close it first. **Open Crash Reports Folder** shows where the reports are, to attach one to a report (see below). The message stays until you close it.

## Reporting a problem

If something goes wrong, tell us: choose **Help › Report a Problem…**. {appName} sends nothing itself. You see everything in your report first, and send it yourself.

1. Write what happened: what you did, what you expected, and what happened instead. Under it, {appName} shows what's sent with your message: its version and your computer's system, such as _Windows 10.0.26300 (x64)_. Nothing of your site goes with it.
2. To show the problem, click **Take a Screenshot of This Window**. It shows {appName}'s window only, without the dialog, and it's taken only when you click. Click **Save Screenshot…** to save it as a file, then attach it to your report.
3. Click **Open a GitHub Issue**: your browser opens our report form with your message, the version and your system filled in, for you to send. Or click **Copy My Message** to paste it into a message of your own. A very long message is cut short to fit the form: {appName} says so, and you paste the rest in from **Copy My Message**. If your message can't be copied, {appName} says that too: click it again.

A GitHub issue is public: anyone can read it, and you need a GitHub account to send one. Leave out personal details, such as a customer's name or address, and don't attach a screenshot that shows them.

Your message is kept, even if you close the dialog or {appName}, until you click **Clear Message**. If {appName} has closed unexpectedly, you can attach a crash report too: see below.

## Sharing a crash report

Crash reports stay on your computer: {appName} never sends one. You choose whether to share one, for example when someone helping you asks for it.

1. Choose **Help › Open Crash Reports Folder**. The folder opens on your computer.
2. Find the newest report. Each one's name starts with `crash-` and then the date and time, such as `crash-20261109-153000-main.json`.
3. Attach that file to your message or report, or drag it in.

A report says which version of {appName} you have, what kind of computer it runs on, and where in {appName} the problem happened. It has no words or images from your sites, no file names from your computer, and nothing about you. It's a text file, so you can open it to see for yourself.

{appName} keeps the last 20 reports for up to 30 days, and deletes older ones by itself.

## What {appName} counts on your computer

{appName} also keeps a usage summary on your computer, beside the crash reports: how often you use its parts, what went wrong and how long things took. For example, how many sites you started, how many times you exported, and which kinds of sections you added. It holds only counts, times and the names {appName} gives its own parts, so none of your words, images, file names or web addresses can be in it, and nothing about you.

{appName} never sends it. It helps the people testing {appName} tell us what to improve, if they choose to send it with their report.

To see it, choose **Help › Diagnostics…**. It shows everything the summary holds, in words, such as _Sites exported: 2_ or _Sites started › Start a Site: 1_: each part named as {appName} names it everywhere else. The saved report keeps the short names {appName} stores them by, as the people reading it need. It also shows a random install number, which tells two reports from the same computer apart without saying whose they are, and your computer's details: its system, memory, display scale and language, such as _in English (United Kingdom)_.

- **Save Report…** saves one file, the summary and your newest crash reports, wherever you choose. Attach it to your report or email.
- **Open the Folder** opens the folder that holds the summary and the crash reports.
- **Clear…** asks first, then removes everything the summary holds and starts again with a new install number. Crash reports stay in their folder. If the summary can't be cleared, {appName} says so: try again.
