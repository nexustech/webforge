---

id: publish
title: Publish
summary: Put your website on your web host or on Netlify, and update it with one click whenever you change something.
related: [export, site-check, site-settings, version-history]
updated: 2027-01-02
---

# Publish

**Publish** puts your website on your web host, or on Netlify, for you, and after that sends only what changed. Where it goes is called a **publish destination**: your web host's address, your user name and the folder it serves, or your Netlify site. Set it up once, then publish with one click.

Click **Publish**, the filled button at the right of the title bar, choose **File › Publish…**, or press Ctrl+U (Cmd+U on a Mac) when you're not typing text.

## Choosing a web host

Your website is a folder of plain files, so any host that can serve plain files works:

- **Any web host you can upload files to.** Most hosting plans come with a control panel, such as cPanel or Plesk, that shows the details {appName} asks for: its address, your user name and your password. See [Adding your web host](#adding-your-web-host).
- **Netlify,** which hosts websites for you and has a free plan. See [Adding Netlify](#adding-netlify).

If your host offers none of these, for example only a page in your browser where you upload files, you can still put your site there: [export](export.md) it as a folder or a ZIP file, then upload the files with your host's own tools.

## Adding your web host

The first time you publish, {appName} asks **Where is your website hosted?**, with **A web host with a control panel** already chosen: click **Next**, or press Enter. After that, click **Add Destination** and choose **Web Host with a Control Panel…**. The details take the place of the list in Publish, and **Back** returns to the list, asking first if you've changed something. Fill in the details from your web host's control panel:

- **Host**, such as `ftp.example.com`.
- **User name**, and your **Password**. The eye button in the field shows what you typed, so you can check a long one before you test it; it hides it again too.

**Test Connection**, just below them, checks the details first: anything missing is marked, and nothing connects until it's filled in. The first time you test or save an SFTP destination, {appName} shows the host's key and asks you to confirm it's your host.

If a destination can't be saved, the form says why beside **Save**, and what to do, until you change something. While a save takes more than a moment, **Save** shows a spinner, and pressing it again doesn't save twice. A destination already in the list, with the same name and details, isn't added again.

**More Options** has the rest. Most people can leave it as it is: it starts with cPanel's usual settings, over an encrypted connection. Beside it, a short line says what's set there, such as _SFTP · port 2222 · /site_. If **Save** finds something there to fix, or **Test Connection** says to check the connection, the port or the folder, it opens and takes you to that setting. In a small window the details scroll, and **Back** and **Save** stay at the bottom.

- **Control panel:** _cPanel_ or _Plesk_ fills in the usual settings for you. If you're not sure, choose _Another, or I don't know_.
- **Connection:**
  - _FTPS (encrypted)_ or _SFTP (encrypted)_: use one of these if your host offers it. With SFTP you sign in with **A password** or **A private key file**.
  - _FTP (not encrypted)_: sends your password unprotected, so {appName} asks you to confirm.
- **Port:** leave it empty for the usual one.
- **Folder:** the folder your host serves your website from, such as `/public_html`.
- **Web address:** your site's address. It starts as the one in Site Settings, if there is one. If Site Settings has none yet, {appName} fills it in there too.
- **Name:** anything that helps you recognise it. Leave it empty to use the host's name.
- **Redirect old addresses on Apache hosts (.htaccess):** off unless you turn it on. Most hosts reached by FTP run Apache. Turn it on and each publish also sends a renamed page's old address on with a permanent redirect, which search engines follow, as Netlify does (see [Keeping old addresses working](pages.md#keeping-old-addresses-working)). {appName} writes only its own block of lines in your host's `.htaccess` file, between a `# BEGIN` line and an `# END` line with its name, and leaves everything else in the file as it is. Turn it off and the next publish takes the block out again.

## Adding Netlify

[Netlify](https://www.netlify.com) hosts websites for you, and has a free plan. Choose **Netlify**, then **Next**, the first time you publish, or click **Add Destination** and choose **Netlify…**, then:

1. **Sign in to Netlify.** Make a _personal access token_ on Netlify (in **User settings › Applications › Personal access tokens**), paste it into **Personal access token** (its eye button shows what you pasted), and click **Connect** (it waits for a token, and says so). Where it's offered, **Sign In with Netlify** opens Netlify in your browser instead: approve {appName} there, then come back. **Cancel Sign-In** stops waiting; if it can't, it says so, and you can press it again. An account can have any number of sites: all of them are listed.
2. **Choose the Netlify site** to publish to, or **A new site**. A new site's name becomes part of its address, such as `rosas-bakery.netlify.app`. Leave it empty and Netlify makes one up.
3. **Name** it if you like, then click **Save**. If Site Settings has no web address yet, {appName} fills in the Netlify site's.

As with a web host, **Back** returns to the list. A sign-in you made and didn't save isn't kept.

Once your site has a Netlify destination, [forms](forms.md) can send their messages with **Netlify Forms**.

### When visitors have to sign in

Netlify can show visitors its sign-in page instead of your site. {appName} warns you when it does: for the site you choose, and on **Your Site Is Live** after publishing to Netlify. It's usually because the site is still **private**: Netlify may keep a new site private, and {appName} reminds you of this when you choose **A new site**. If it can't check after publishing, it says so: open your site in a private browser window to make sure. If your site is for everyone:

- **A private site:** open it on Netlify and choose **Make public**. Netlify offers this once the site has been published.
- **Visitor access or password protection:** turn it off in the site's settings on Netlify.

### If Netlify doesn't answer

{appName} waits up to 30 seconds for Netlify, then says so. If you were making a new site, Netlify may have made it already: look for it in the list of sites before you try again. The same goes if the connection drops while it's being made. {appName} reads the list again first, and **Save** won't make another new site until it has. If the list can't be read, click **Try Again** under it. If Netlify asks {appName} to wait, try again in a few minutes.

## Publishing

{appName} saves your latest changes first. If they [can't be saved](saving-and-backups.md#closing-while-changes-arent-saved), nothing is published and a message says why, so your website never misses what you see in the editor.

If anything on your site is set to **Don't publish**, the dialog says how many items won't be on your website. Click **Show** to select the first on its page; **Show** on its [Not published](editing-on-the-page.md#not-published) badge puts it back. When you republish an earlier version, the line counts that version's, without **Show**.

If something on your site can't be shown, such as a [section made for your site](elements.md#a-section-or-element-made-for-your-site) with a mistake in its code, the dialog says how many items will be left out of your website. It looks at every page, so the line can take a moment to appear. Click **Show in Site Check** to see each one and why. You can publish without them. If {appName} can't check this, the dialog says so: close it and open it again.

Click **Publish** beside a destination. With more than one, the destination you last published to has the coloured **Publish**, and Enter as the dialog opens publishes there; before your first publish, the first one ready to publish to has it. {appName}:

1. Runs [Site Check](site-check.md). If anything is _Must fix_, nothing is sent: Site Check opens to show what to fix first.
2. Builds your site, compares it with what's on your host, and sends only new and changed files. A notice shows how far it's got; **Cancel** stops it at once, and your live site keeps working. If {appName} can't cancel, it says so and carries on: press **Cancel** again. See also [If you cancel at the last moment](#if-you-cancel-at-the-last-moment).
3. Removes files your site no longer has. It only ever removes files it published itself, so anything else on your host is left alone. If your web host won't let it, see [If your host refuses to remove something](#if-your-host-refuses-to-remove-something).

An item this version of {appName} can't show is left out of your website, as it is from an [export](export.md): see [An item that can't be shown](elements.md#an-item-that-cant-be-shown). So is a [section or element made for your site](elements.md#a-section-or-element-made-for-your-site) that can't be shown. Once your site is live, {appName} lists what was left out, with its page and why. When you republish an earlier version that Netlify still has, Netlify puts it back as it was, so there's no list.

If the folder already has another site that {appName} published, it asks before replacing it.

When it's done, **Your Site Is Live** says where visitors can see it, and how many files were sent, unchanged and removed. If [Site Check](site-check.md) still lists anything to fix, it says how many: click **Show in Site Check** to see them. **Open in Browser** opens it and **Copy Link** copies its address. If either can't, {appName} says so: select the address it shows, copy it, and open it in your browser yourself. A new site can take a few minutes to appear.

Each publish is kept in [Version History](version-history.md) as _Published_. To put an earlier version back on your host, use its **Republish…** there: see [Publishing an earlier version](version-history.md#publishing-an-earlier-version).

Where your text uses `{year}`, your published site shows the year you published it in. In a new year, [Site Check](site-check.md#tips) reminds you to publish again.

### If you cancel at the last moment

**On Netlify,** nothing changes on your website until everything has been sent. After that, **Cancel** may be too late. The notice says _Waiting for Netlify to finish_ while Netlify puts your site live, and **Cancel** then asks Netlify to stop.

- **It stopped in time:** the notice closes, and your website stays as it was.
- **It was too late:** **Your Site Is Live** opens and says so. To go back, open [Version History](version-history.md#publishing-an-earlier-version) and republish the version you want.
- **{appName} couldn't tell:** it says so, naming the destination, and the message stays until you close it, or until you publish there again and your site is live. Open that website to see whether it has changed. {appName} also asks Netlify again, and tells you if it finds out (see [If you close your site while it's publishing](#if-you-close-your-site-while-its-publishing)).

**On a web host** (FTP, FTPS or SFTP), your files replace the old ones as they're sent.

- **Before the first file,** **Cancel** stops at once: the notice closes, and your website stays as it was.
- **Part-way,** it stops at once too, but the files already sent stay on your website. {appName} says that publishing stopped part-way, and the message stays until you close it, or until you publish there again and your site is live. Publish again to finish, or [republish an earlier version](version-history.md#publishing-an-earlier-version): either puts every page right.
- **After the last file,** it's too late: your new website is live. {appName} finishes removing old files, and **Your Site Is Live** opens and says that **Cancel** came too late. If nothing on your website needed changing, it doesn't say that.

### If you close your site while it's publishing

If you close {appName} or your site, or open another site, once your website has begun to change, {appName} asks first: _Your site is still being published. Close anyway?_ **Wait** leaves your site open and lets the publish finish. If the publish finishes while you're being asked, the question closes by itself and your site stays open. Before anything has changed on your website, closing stops the publish and nothing is asked.

If you choose **Close Anyway**, or {appName} is closed by your computer shutting down:

- **On a web host,** the publish stops where it is, so your website may be a mix of old and new, or unfinished if it was your first publish there. The next time you open your site, {appName} tells you, with the destination and the date. Publish again to finish. It tells you each time you open the site, until you publish there again and your site is live.
- **On Netlify,** your site may still go live. {appName} asks Netlify the next time you open your site, and tells you whether what you sent went live, and if the website has been published again since. If you've published there again and that went live, it doesn't mention the earlier one, unless the earlier one is what your website shows. Until then, [Version History](version-history.md#versions-appname-saves-for-you) lists what you sent as **Sent, may not be live**.

### If publishing doesn't work

{appName} says what went wrong and what to do, such as checking the user name, password or folder in **Edit…**, or publishing again once your internet connection is back. If it stopped for no reason it can name, it says how far it got: before anything was sent, while sending your files, or after sending them, while checking your site is live. Publishing again sends whatever didn't arrive. If your web host may already have some of the changes, {appName} says that too, and the message stays until you close it, or until you publish there again and your site is live.

If the connection drops while Netlify is finishing, or Netlify takes a long time, your website may have changed all the same. {appName} says so, naming the destination: open that website to see. It goes on asking Netlify for two minutes, and again the next time you open your site, and tells you what happened.

- **Your host sent a file that's far too large:** {appName} reads two small files in your website's folder, `.webforge-publish.json` and `.htaccess`. One of them has grown far past its size, or your host never stopped sending it. Ask your host to check both. Don't delete `.webforge-publish.json` yourself: it's the list of what {appName} put there, and without it pages you've deleted stay online.
- **Your host wouldn't let {appName} change `.htaccess`:** your pages were sent, but old pages haven't been removed yet, and old addresses may not work as they should. There are two ways out:
  - Ask your host to let your account change `.htaccess`, then publish again.
  - Or click **Edit…**, turn off **Redirect old addresses on Apache hosts (.htaccess)** and publish again. That finishes the publish and removes the old pages. Lines {appName} wrote in `.htaccess` before stay there and go on working, until your host lets it take them out.

  If your host won't let {appName} read that file, and no page has an old address to send on, {appName} leaves the file alone and doesn't mention it. Lines it wrote there earlier stay too. To take them out, ask your host to delete the block between the `# BEGIN` and `# END` lines with {appName}'s name.
- **Publishing stopped while {appName} was changing `.htaccess`:** part of that file may be missing, so your website may not open, or a password on it may not work. {appName} keeps a whole copy beside it, `.htaccess.webforge-upload`. Publish again, and {appName} puts the file back from the copy. **Your Site Is Live** then says so: if you deleted or changed `.htaccess` yourself in the meantime, check that it's as you want it. If the message comes back, ask your host to restore `.htaccess` from that copy. Ask it too to let your account read `.htaccess`, or to remove the copy once the file is restored, or the message comes back. Don't delete the copy yourself: it may be the only whole one. If your host has no file of that name, look for `..htaccess.webforge-upload`, which earlier versions of {appName} used.
- **Your host wouldn't let {appName} read `.webforge-publish.json`:** that's its list of what it put in your website's folder. Nothing was sent, as without the list {appName} can't tell which old pages to remove, or whether the folder has another site in it. Ask your host to let your account read the file, then publish again. If your host can't do that, and the folder holds only this site, ask it to delete the file instead. The next publish then sends everything again, and pages you've removed from your site since you last published stay online until you delete them in your host's file manager.

Only one publish runs at a time. If you click **Publish** before the last one, or its **Cancel**, has finished, {appName} says so: wait for it, then publish again.

### If your host refuses to remove something

When you delete a page, rename it or set it to **Don't publish**, {appName} removes its old file from your host the next time you publish. Some web hosts refuse that. Your new site is live all the same, and **Your Site Is Live** lists the pages your host refused to remove, and any files you linked to, such as a price list, as visitors may still be able to open them. The rest, such as images and styles, are only counted.

You don't have to do anything at once: {appName} tries again each time you publish there, and the message stops once the files are gone. If it comes back:

1. Ask your web host why your account can't remove files. Often the folder, or the file, belongs to another account.
2. If a page has to go now, sign in to your host's control panel, open its file manager and delete the page's file, such as `about.html`, from your website's folder. {appName} notices the next time you publish.

A page your host refused to remove over FTP before {appName} could tell isn't listed. If you find one still online, delete it in your host's file manager in the same way.

## Testing, changing and removing

Each destination has:

- **Publish**.
- **Test Connection:** says whether {appName} can sign in and reach the folder, or what's wrong. What it says shows until you close **Publish**: each time it opens, you test again.
- **Edit…**.
- **Remove…:** {appName} forgets the destination and its password. Nothing on your host changes.

A site can have up to 20 destinations.

## Your passwords

Passwords, and Netlify sign-ins, are kept safe by your computer's own password store, never in your site's file. **Publish** and **Test Connection** wait until the destination's password is saved on this computer. So they don't travel with a copy of your site, and you'll type them again on another computer.
