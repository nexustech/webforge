---

id: version-history
title: Version History
summary: Save a version of your whole site, and go back to it, preview it, publish it again or open it as a new site.
related: [undo-and-history, saving-and-backups, publish, settings, what-you-get]
updated: 2027-01-02
---

# Version History

A **version** is a copy of your whole site as it was at one moment: every page, image and setting. Save one before a big change, and you can always go back to it, even after closing {appName}. Versions are kept inside your site's file.

[Undo](undo-and-history.md) takes back your last few steps since you opened the site. Version History goes back further, to any version you or {appName} saved.

## Opening Version History

**Version History** is a tab in the left column, beside **Add** and **Undo History**: the box with an arrow. **Site › Version History** opens it too, and so does typing its name in the command search. It lists the site's versions, newest first, each with its name, when it was saved and a small image of the page you were on, from its top, as visitors will see it. The image appears a moment after the version is saved. A version that has been [published](publish.md) also says where and when it last was, such as "Published to “My host”, 7 Nov 2026, 09:15". A long name, or any of these lines, wraps onto the next line, so all of it shows.

## Saving a version

Choose **File › Save Version…**, press Ctrl+Alt+S (Cmd+Alt+S on a Mac), or click **Save Version…** at the top of the panel. Give it a **Version name** that says what it was, such as "Before the new menu", and click **Save Version**. A notice says the version is saved, with **Open Version History** to see it in the list. If it couldn't be saved, the window stays open with the name you typed, and says why: click **Save Version** to try again.

Versions you save yourself are always kept, until you delete them.

A version holds your latest changes, so while they [can't be saved](saving-and-backups.md#closing-while-changes-arent-saved), no version is saved or restored, and a message says why.

## Versions {appName} saves for you

{appName} also saves a version, marked _Saved by {appName}_:

- **Start of the day:** before your first change on each day you edit the site.
- **Before:** before a change that reaches every page, such as deleting a page, named after it ("Before: Delete Page"). At most one every five minutes.
- **Before theme changes:** before you first change the theme. If saving it takes more than a moment, the place you made the change says _Saving a version first…_ until it's done, and your change is made then. A change you confirm waits for its _Before_ version too; one made in the Site panel, such as deleting a page, says so there.
- **Before a restore:** before you go back to another version.
- **Published:** the site as it was when you [published](publish.md) it.
- **Sent, may not be live:** the site as it was sent to Netlify, when {appName} hasn't heard whether it went live, such as when [you close your site while it's publishing](publish.md#if-you-close-your-site-while-its-publishing). It becomes _Published_ once Netlify says it did. If it didn't, {appName} tells you and removes the version, unless you've renamed or kept it.
- **Before _app_'s changes:** before an [AI app](ai-apps.md) first changes your site after you open it, and when you allow an app's [many changes at once](ai-apps.md#many-changes-at-once), named after them.

{appName} keeps the last 20 of these for each site and deletes older ones. Change how many in **Settings › Version History › Versions kept**, from 5 to 100. The version your live site came from is always kept: the newest _Published_ one, and any version you published again since. So is any you [keep](#keeping-a-version-saved-for-you), which doesn't count towards the 20.

## What you can do with a version

Click **…** beside a version, or right-click the version:

- **Preview:** opens the version in your browser, as it was. You can look but not change it, and the site you're editing doesn't change. If something in the version stops the preview, such as an image that's too tall or damaged, {appName} names it: restore the version, then put it right.
- **Restore…:** every page goes back to how it was then. {appName} asks first, and saves a version of the site as it is now before it restores. With **Ask before changes that reach beyond this page** in [Settings](settings.md#interface) off, it's **Restore**, and a message after it offers **Undo**. If it takes more than a second, a notice says _Restoring “name”…_ until it's done. The restore is one step you can [undo](undo-and-history.md).
- **Republish…:** puts the version on your web host again, in place of what's there, without changing the site you're editing. See [Publishing an earlier version](#publishing-an-earlier-version).
- **Open as New Site…:** saves the version as a separate site, with its own file, and opens it. Its publish destinations aren't copied.
- **Rename…:** gives the version a name of your own. See [Renaming a version](#renaming-a-version).
- **Keep This Version:** for a version {appName} saved, so it's never deleted with the oldest. See [Keeping a version saved for you](#keeping-a-version-saved-for-you).
- **Delete…:** deletes the version, after asking. This can't be undone, so it always asks, even with **Ask before changes that reach beyond this page** off. Your site itself doesn't change.

## Renaming a version

Click **…** beside the version, then **Rename…**. Type a new **Version name** and click **Rename**. The new name shows in the list at once, and everywhere the version is named, such as when you restore or republish it. Renaming doesn't change your site, so it isn't a step you undo. If the new name can't be saved, the window stays open with it, and says why.

To go back to the name the version was saved with, such as _Start of the day_ or "Before: Delete Page", leave the name empty and click **Rename**. The dialog says which name it goes back to.

## Keeping a version saved for you

{appName} deletes the oldest of the versions it saves once there are more than **Versions kept**. To keep one, such as the _Start of the day_ before a big change, click **…** beside it, then **Keep This Version**. Its line then says _Kept_, and it stays until you delete it. Kept versions don't count towards **Versions kept**.

Click **Stop Keeping** to put it back among the others. Nothing is deleted at once: it goes in its turn, the next time {appName} saves a version, if it's older than the ones kept by then.

Versions you save yourself, and the one your live site came from, are always kept, so their menus don't have **Keep This Version**. One named _Sent, may not be live_ does have it, as {appName} removes that one if it didn't go live.

## Publishing an earlier version

If something went wrong on your live site, you can put an earlier version back there while you fix the site.

Click **…** beside the version, then **Republish…**. Your [publish destinations](publish.md) open: click **Republish** beside the one to publish it to. {appName} checks the version as it [checks a publish](publish.md#publishing), then sends it. When it's done, **Your Site Is Live**, and the version says where and when it was published.

On Netlify, a version published there before goes back as it was: Netlify keeps your earlier publishes, so {appName} asks it to put that one back, and nothing needs sending. If Netlify no longer has it, {appName} sends the version as usual.

A version with anything [Site Check](site-check.md) says to fix before publishing, such as a script from another website, can't be republished. {appName} says how many things to fix: restore the version, fix them in Site Check, then publish. If an image or a page's name stops it, {appName} says which: restore the version, put it right, then publish your site.

## Space used

The bottom of the panel shows how much space versions use. **Clean Up** removes what nothing in your site, its versions or Undo needs any more, and gives that space back to your computer. Undo still works afterwards.

{appName} gives most of that space back by itself when you close a site you've changed. When the site's file held a lot it hadn't given back as you opened it, at least 4 MB and a quarter of the file, the top of the panel says how much **Clean Up** would give back. That can happen if closing the site was cut short, for example on a busy computer. What your edits leave behind as you work isn't counted: closing the site gives that back. Space you free by deleting versions saved before you opened the site is counted, so deleting a lot of them can bring the suggestion. The suggestion goes once you've used **Clean Up**, or, if you dismiss it with its **×**, until you next open the site.
