/** Publishing (Phase 4): publish destinations, and connecting to them. */
export const publish = {
  // An FTP, FTPS or SFTP publish destination (4.3, F-PB-1, B5).
  "publish.fileTransfer.title": "Publish to Your Web Host",
  "publish.fileTransfer.description":
    "{appName} uploads your site to the folder your web host serves. Your host's control panel shows these details.",
  "publish.fileTransfer.confirm": "Save",
  "publish.fileTransfer.name": "Name",
  "publish.fileTransfer.name.help":
    "How the list of destinations shows it. Leave it empty to use the host's name.",
  "publish.fileTransfer.preset": "Control panel",
  "publish.fileTransfer.preset.help": "Fills in the usual settings for it.",
  "publish.fileTransfer.preset.cpanel": "cPanel",
  "publish.fileTransfer.preset.plesk": "Plesk",
  "publish.fileTransfer.preset.other": "Another, or I don't know",
  "publish.fileTransfer.protocol": "Connection",
  "publish.fileTransfer.protocol.ftps": "FTPS (encrypted)",
  "publish.fileTransfer.protocol.sftp": "SFTP (encrypted)",
  "publish.fileTransfer.protocol.ftp": "FTP (not encrypted)",
  "publish.fileTransfer.host": "Host",
  "publish.fileTransfer.host.placeholder": "ftp.example.com",
  "publish.fileTransfer.port": "Port",
  "publish.fileTransfer.port.help": "Leave empty for the usual one: {port}.",
  "publish.fileTransfer.user": "User name",
  "publish.fileTransfer.signIn": "Sign in with",
  "publish.fileTransfer.signIn.password": "A password",
  "publish.fileTransfer.signIn.key": "A private key file",
  "publish.fileTransfer.password": "Password",
  "publish.fileTransfer.password.help": "Kept safely by your computer, never in your site's file.",
  "publish.fileTransfer.password.saved":
    "Saved on this computer. Leave it empty to keep it, or type a new one.",
  "publish.fileTransfer.passphrase": "Key passphrase",
  "publish.fileTransfer.folder": "Folder",
  "publish.fileTransfer.folder.help":
    "Where your host serves your site from, such as /public_html.",
  "publish.fileTransfer.url": "Web address",
  "publish.fileTransfer.url.help":
    "Where visitors find your site, such as https://www.example.com.",
  // Real redirects on an Apache host (5.15, CC-7): off unless the person turns it on.
  "publish.fileTransfer.redirectRules": "Redirect old addresses on Apache hosts (.htaccess)",
  "publish.fileTransfer.redirectRules.help":
    "Most hosts reached by FTP run Apache. Turn this on to send a renamed page's old address on with a permanent redirect, which search engines follow. {appName} writes only its own lines in your host's .htaccess file and leaves the rest alone.",
  // Beside More Options while it's folded (#1172): "SFTP · port 2222 · /site".
  "publish.fileTransfer.summary.ftps": "FTPS",
  "publish.fileTransfer.summary.sftp": "SFTP",
  "publish.fileTransfer.summary.ftp": "Plain FTP",
  "publish.fileTransfer.summary.port": "port {port}",
  "publish.fileTransfer.summary.redirects": "Apache redirects on",
  // The site's publish destinations (4.4a): where the Publish button publishes to.
  "publish.destinations.title": "Publish",
  "publish.destinations.description":
    "Where {appName} publishes this site. Each destination's password is kept by this computer, never in your site's file.",
  "publish.destinations.loading": "Reading the destinations…",
  // Why Add Destination is off for the moment the destinations are read (#2023).
  "publish.destinations.add.reading": "Still reading the destinations: wait a moment.",
  "publish.unpublished.one":
    "1 section or element isn't published, so it won't be on your website.",
  "publish.unpublished.other":
    "{count} sections and elements aren't published, so they won't be on your website.",
  "publish.unpublished.version.one":
    "1 section or element in this version isn't published, so it won't be on your website.",
  "publish.unpublished.version.other":
    "{count} sections and elements in this version aren't published, so they won't be on your website.",
  "publish.unpublished.show": "Show",
  // Items a build leaves out (#2937), counted once the site's own components are drawn.
  "publish.leftOut.one": "1 item will be left out of your website.",
  "publish.leftOut.other": "{count} items will be left out of your website.",
  "publish.leftOut.checking": "Checking what can be shown…",
  "publish.leftOut.unchecked":
    "{appName} couldn't finish checking what will be left out of your website. Close Publish and open it again to check.",
  "publish.destinations.unreadable":
    "The destinations couldn't be read. Close Publish and open it again.",
  // A site with no destinations yet: where it's hosted, as cards (#1014, product owner).
  "publish.first.question": "Where is your website hosted?",
  // Goes on with the chosen answer, which opens chosen as the usual one (#1750, UR-10).
  "publish.first.next": "Next",
  "publish.first.fileTransfer": "A web host with a control panel",
  "publish.first.fileTransfer.description":
    "cPanel, Plesk or another. You'll need its address, your user name and your password.",
  "publish.first.netlify": "Netlify",
  "publish.first.netlify.description": "Sign in with your Netlify account.",
  "publish.first.none": "I don't have a host yet",
  "publish.first.none.description":
    "What kind of host works, and other ways to put your website online.",
  "publish.destinations.add": "Add Destination",
  "publish.destinations.close": "Close",
  "publish.destinations.where": "{host} · {folder}",
  "publish.destinations.netlifySite": "Netlify: {url}",
  "publish.destinations.add.fileTransfer": "Web Host with a Control Panel…",
  "publish.destinations.add.netlify": "Netlify…",
  "publish.destinations.netlify": "Netlify",
  "publish.destinations.signIn.none":
    "No password saved on this computer. Edit the destination to add one.",
  "publish.destinations.signIn.changed":
    "Its host changed since the password was saved here. Edit the destination to type the password again.",
  "publish.destinations.test": "Test Connection",
  "publish.destinations.test.label": "Test the connection to “{name}”",
  "publish.destinations.testing": "Testing…",
  // Why Publish and Test Connection are off (#2187).
  "publish.destinations.testing.reason": "Testing the connection: wait for it to finish.",
  "publish.run.signInFirst": "No password saved here: edit the destination to add one first.",
  "publish.run.passwordChanged":
    "Its host changed since the password was saved: edit the destination to type it again.",
  "publish.run.noNetlifySite": "No Netlify site yet: edit the destination to make one first.",
  "publish.destinations.edit": "Edit…",
  "publish.destinations.edit.label": "Edit “{name}”…",
  "publish.destinations.remove": "Remove…",
  "publish.destinations.remove.label": "Remove “{name}”…",
  "publish.destinations.removeTitle": "Remove “{name}”?",
  "publish.destinations.removeBody":
    "{appName} stops publishing there, and this computer forgets its password. Nothing on your host changes.",
  "publish.destinations.removeCancel": "Cancel",
  "publish.destinations.removeConfirm": "Remove",
  "publish.destinations.signInNeeded":
    "Type the password again: the host, the user name or the host's key changed since it was saved.",
  "publish.destinations.addressStep": "Changed Site Settings: Web address",
  // Why the destinations couldn't be read or changed.
  "publish.destinations.failed.no-site": "No site is open. Open your site, then try again.",
  "publish.destinations.failed.stale-session":
    "Another site has opened in this window. Open this site again to change its destinations.",
  "publish.destinations.failed.read-only":
    "This site's file can't be changed here, so neither can its destinations. Update {appName}, then open the site again.",
  "publish.destinations.failed.no-keychain":
    "This computer can't keep passwords safely, so {appName} can't save one. Unlock your system's keyring (on Linux, GNOME Keyring or KWallet), then try again.",
  "publish.destinations.failed.bad-key": "Choose the private key file again.",
  "publish.destinations.failed.full": "{max} destinations already: remove one to add another.",
  "publish.destinations.failed.duplicate":
    "This destination is already in the list. Go back to the list to publish to it.",
  "publish.destinations.failed.unknown": "The destinations couldn't be changed. Try again.",
  // Problems the form words itself.
  "publish.fileTransfer.error.host": "Use the host's name, such as ftp.example.com.",
  "publish.fileTransfer.error.folder": "Use a folder, such as /public_html.",
  "publish.fileTransfer.error.host.empty": "Enter your host's address, such as ftp.example.com.",
  "publish.fileTransfer.error.user.empty": "Enter the user name your host gave you.",
  "publish.fileTransfer.error.folder.empty":
    "Enter the folder your host serves your site from, such as /public_html.",
  "publish.fileTransfer.error.password": "Type the password.",
  "publish.fileTransfer.error.key": "Choose your private key file.",
  "publish.fileTransfer.error.passphrase":
    "This key needs its passphrase. Fill in “Key passphrase”.",
  "publish.fileTransfer.error.plainFtp": "Read the warning about plain FTP first.",
  "publish.fileTransfer.error.hostKey": "Test the connection to check this host first.",
  // The private key file (SFTP).
  "publish.keyFile.chooseTitle": "Choose Your Private Key File",
  "publish.keyFile.choose": "Choose Key File…",
  "publish.keyFile.chosen": "Using “{name}”",
  "publish.keyFile.none": "No key file chosen.",
  "publish.keyFile.saved": "Using your saved key.",
  "publish.keyFile.unreadable": "That file couldn't be read. Choose another key file.",
  "publish.keyFile.tooLarge":
    "That file is too large to be a private key. Choose the key file itself, often in your .ssh folder.",
  "publish.keyFile.unsupported":
    "That key is saved in a format {appName} can't read. Save it again in the OpenSSH format, which most hosts' control panels offer.",
  "publish.keyFile.notAKey":
    "That file isn't a private key. Choose the private one, not the file ending in .pub.",
  // Plain FTP's warning, once per destination (B5).
  "publish.plainFtp.title": "Plain FTP isn't encrypted",
  "publish.plainFtp.body":
    "Your password and your site's files travel unprotected, so someone on the same network could read them. Use FTPS or SFTP if your host offers either.",
  "publish.plainFtp.accept": "Use Plain FTP Anyway",
  // A Netlify destination (4.4b): sign in, then choose a site.
  "publish.netlify.title": "Add a Netlify Destination",
  "publish.netlify.editTitle": "Edit Netlify Destination",
  "publish.netlify.description":
    "Sign in to Netlify, then choose the Netlify site to publish to, or a new one. {appName} keeps your sign-in on this computer only.",
  "publish.netlify.confirm": "Save",
  "publish.netlify.name": "Name",
  "publish.netlify.name.help": "How the list shows it. Left empty, it takes the site's name.",
  "publish.netlify.defaultName": "Netlify",
  "publish.netlify.token": "Personal access token",
  "publish.netlify.token.help":
    "Make one on Netlify, in User settings › Applications › Personal access tokens, and paste it here.",
  "publish.netlify.token.saved":
    "This computer has the sign-in saved for this destination. Paste a new token only to change it.",
  "publish.netlify.connect": "Connect",
  // Why Connect is off, with no token pasted (#1677).
  "publish.netlify.connect.noToken": "No token yet: paste yours first.",
  "publish.netlify.signingIn": "Signing in to Netlify: finish it in your browser first.",
  "publish.netlify.signIn": "Sign In with Netlify",
  "publish.netlify.connecting": "Connecting to Netlify…",
  "publish.netlify.waitingBrowser":
    "Approve {appName} in the browser page that opened, then come back here.",
  "publish.netlify.connected": "Signed in to Netlify.",
  "publish.netlify.loadingSites": "Getting your Netlify sites…",
  "publish.netlify.sites.tryAgain": "Try Again",
  "publish.netlify.sites.failed": "Your Netlify sites couldn't be read. Try again.",
  "publish.netlify.site": "Netlify site",
  "publish.netlify.site.help": "One of your Netlify account's sites, or a new one.",
  "publish.netlify.site.choose": "Choose a site…",
  "publish.netlify.site.option": "{name} ({url})",
  "publish.netlify.site.new": "A new site",
  "publish.netlify.newSite": "New site's name",
  "publish.netlify.newSite.help":
    "Part of its address: name.netlify.app. Left empty, Netlify makes one up.",
  "publish.netlify.newSite.reading": "Getting your Netlify sites: wait until they're listed.",
  "publish.netlify.newSite.unread": "Your Netlify sites couldn't be read: choose Try Again first.",
  "publish.netlify.newSite.signInAgain":
    "Netlify no longer takes this sign-in: sign in to Netlify again first.",
  "publish.netlify.newSite.private":
    "Netlify may keep a new site private, so visitors get its sign-in page, until you make it public. After your first publish, open the site on Netlify and choose Make public.",
  "publish.netlify.protected.title": "Visitors have to sign in to see this site",
  "publish.netlify.protected.body":
    "Visitors get Netlify's sign-in page instead of your site. If your site is for everyone, open it on Netlify and choose Make public (once it's been published), or turn off its visitor access or password protection.",
  "publish.netlify.cancelSignIn": "Cancel Sign-In",
  "publish.netlify.cancelSignIn.failed":
    "{appName} couldn't cancel the sign-in. Try Cancel Sign-In again.",
  "publish.netlify.failed.not-set-up":
    "This copy of {appName} can't sign in through Netlify's page yet. Paste a personal access token instead.",
  "publish.netlify.failed.unauthorized":
    "Netlify didn't accept the sign-in. Check the token, or make a new one on Netlify.",
  "publish.netlify.failed.timeout": "Netlify didn't answer in time. Try again.",
  "publish.netlify.failed.cancelled":
    "Signing in was cancelled. Sign in again, or paste a token instead.",
  "publish.netlify.failed.network":
    "Netlify couldn't be reached. Check your internet connection and try again.",
  "publish.netlify.failed.rate-limited":
    "Netlify asked {appName} to wait. Try again in a few minutes.",
  // A new site asked for, and no answer: it may be there, so trying again could make a second.
  "publish.netlify.createTimedOut":
    "Netlify didn't answer in time, and may have made the site already. Look for it under Netlify site before you try again.",
  // No clear answer, and it may be there too: the line dropped, or Netlify's own error.
  "publish.netlify.createUnsure":
    "{appName} didn't hear whether Netlify made the site. Look for it under Netlify site before you try again.",
  // Beside either, once Publish has closed.
  "publish.netlify.openPublish": "Open Publish",
  "publish.netlify.failed.signed-out": "The sign-in has run out. Sign in to Netlify again.",
  "publish.netlify.failed.failed": "Netlify didn't answer as expected. Try again.",
  "publish.netlify.error.signIn": "Sign in to Netlify, or paste a token and choose Connect.",
  "publish.netlify.error.site": "Choose a Netlify site, or a new one.",
  // Test connection.
  "publish.test.button": "Test Connection",
  "publish.test.testing": "Connecting…",
  "publish.test.ok": "Connected. {appName} can publish your site here.",
  "publish.test.unauthorized": "The host refused the user name or password.",
  "publish.test.not-found": "Signed in, but there's no folder of that name. Check the folder.",
  "publish.test.rate-limited": "The host asked to wait. Try again in a few minutes.",
  "publish.test.rejected": "The host refused the request. Check the folder and your permissions.",
  "publish.test.network":
    "The host couldn't be reached. Check its name, the port and your internet connection.",
  "publish.test.timeout": "The host didn't answer in time. Check its name and port, and try again.",
  "publish.test.untrusted-host":
    "This computer doesn't trust the host's security certificate, so nothing was sent.",
  "publish.test.no-encryption":
    "This host doesn't offer FTPS. Choose SFTP if your host offers it, or plain FTP.",
  "publish.test.bad-key": "The private key couldn't be opened. Check its passphrase.",
  "publish.test.other-site": "This folder has another site published there with {appName}.",
  // The next four can't show from a test today: it reads no file and changes none (#2949, #3197, #3249).
  "publish.test.too-large":
    "The host sent a file that's far too large. Ask your host to check your website's folder.",
  "publish.test.rules-refused":
    "The host wouldn't let {appName} change .htaccess. Ask your host whether your account can change it.",
  "publish.test.rules-unfinished":
    "The change to .htaccess on the host didn't finish. Publish your site to put the file right.",
  "publish.test.list-unreadable":
    "The host wouldn't let {appName} read .webforge-publish.json. Ask your host to let your account read that file.",
  "publish.test.cancelled": "The test was cancelled. Test the connection again when you're ready.",
  "publish.test.failed":
    "The connection didn't work. Check the host, user name and password, then try again.",
  // An SFTP host's key, trusted the first time (ADR 0006 §7).
  "publish.hostKey.title": "Is this your host?",
  "publish.hostKey.body":
    "Your host's key is {hostKey}. If it matches the one your host shows, trust it: {appName} will then refuse any other.",
  "publish.hostKey.changedTitle": "The host's key has changed",
  "publish.hostKey.changedBody":
    "The host now shows {hostKey}. Trust it only if your host says it changed its key; otherwise someone may be in the way.",
  "publish.hostKey.trust": "Trust This Host",
  // Publishing the site to a destination (4.5, F-PB-2): its progress, in a toast with Cancel.
  "publish.run.publish": "Publish",
  "publish.run.publish.label": "Publish to “{name}”",
  "publish.run.working": "Publishing…",
  "publish.run.cancel": "Cancel",
  "publish.run.cancelling": "Cancelling…",
  // Publish clicked again before the last one, or its Cancel, has ended (#3138).
  "publish.run.busy": "The last publish hasn't finished yet. Wait for it, then publish again.",
  // Cancelled as Netlify was making it live, and Netlify couldn't be asked whether it did (#3144).
  "publish.run.cancelUnsure":
    "{appName} couldn't tell whether publishing to “{destination}” was cancelled in time. Open that website to see whether it has changed.",
  // Stopped on a web host with files sent already (#3177). The product owner agreed the first.
  "publish.run.partWay":
    "Publishing stopped part-way, so some of your changes may already be on your website. Publish again to finish, or open Version History and republish the version you want.",
  "publish.run.partWay.first":
    "Publishing stopped part-way, so some of your changes may already be on your website. Publish again to finish.",
  "publish.run.partWay.republish":
    "Republishing stopped part-way, so your website may be a mix of two versions. Open Version History and republish the version you want.",
  // Under what went wrong, for a publish that failed part-way.
  "publish.run.partWay.detail": "Your website may already have some of the changes.",
  // Failed once Netlify had all of it, so it may be live, or go live yet (#3178).
  "publish.run.unsure.network":
    "{appName} lost touch with Netlify while publishing to “{destination}”, so that website may have changed. Open it to see.",
  "publish.run.unsure.timeout":
    "Netlify is taking a long time to finish publishing to “{destination}”. That website may change soon, or may have already. Open it to see.",
  "publish.run.unsure.other":
    "Publishing to “{destination}” stopped before {appName} could tell whether it went live. Open that website to see whether it has changed.",
  // What became of a publish nobody heard the end of (#3178), found out later; {date} is a date and
  // a time.
  "publish.settled.live": "“{destination}” went live with what you sent on {date}.",
  "publish.settled.live.republished":
    "“{destination}” went live with the version you republished on {date}.",
  "publish.settled.replaced":
    "What you sent to “{destination}” on {date} went live, but that website has been published again since.",
  "publish.settled.notLive":
    "What you sent to “{destination}” on {date} didn't go live. Publish again to send it.",
  // A publish to a web host that closing the site cut off (#3233): with an earlier publish there,
  // without one, and a saved version's.
  "publish.settled.cutOff":
    "Publishing to “{destination}” on {date} was cut off, so that website may be a mix of old and new. Publish again to finish.",
  "publish.settled.cutOff.first":
    "Publishing to “{destination}” on {date} was cut off, so that website may be unfinished. Publish again to finish.",
  "publish.settled.cutOff.republished":
    "Republishing to “{destination}” on {date} was cut off, so that website may be a mix of two versions. Open Version History and republish the version you want.",
  "publish.progress.preparing": "Comparing with what's on your host",
  "publish.progress.uploading": "Sending file {done} of {total}",
  "publish.progress.finishing": "Waiting for Netlify to finish",
  "publish.progress.verifying": "Checking your site is live",
  // Republishing a saved version from Version History (4.6b): the destinations, to choose where.
  "publish.republish.title": "Republish “{name}”",
  "publish.republish.description":
    "Choose where to publish this version. The site you're editing stays as it is.",
  "publish.republish.button": "Republish",
  "publish.republish.button.label": "Republish to “{name}”",
  "publish.republish.mustFix.one":
    "This version has 1 thing to fix before it's published: restore it, fix it in Site Check, then publish.",
  "publish.republish.mustFix.other":
    "This version has {count} things to fix before it's published: restore it, fix them in Site Check, then publish.",
  // What in the version stops it (#2882), as its preview says it (versionHistory.previewFailed).
  "publish.republish.failed.image-too-tall":
    "This version can't be published: the image “{image}” is too tall. An image can be up to {max} pixels tall. Restore the version, crop the image in Media, or replace it with a shorter one, then publish your site.",
  "publish.republish.failed.unreadable-image":
    "This version can't be published: the image “{image}” is larger than 50 megapixels, or its file is damaged. Restore the version, replace the image in Media, then publish your site.",
  "publish.republish.failed.reserved-name":
    "This version can't be published: Windows keeps the name of the page “{page}”, or its folder's, for itself. Restore the version, rename the page in the Pages panel, then publish your site.",
  "publish.republish.failed.not-drawn":
    "{appName} couldn't draw “{item}” {where} just now, so this version wasn't published. Try again in a minute, or restore the version, set the item to Don't publish, then publish your site.",
  // Your site is live: where, what the live check found, and Open and Copy Link.
  "publish.live.title": "Your Site Is Live",
  "publish.live.at": "Visitors can see it at {url}.",
  // Instead, when they have to sign in, or it couldn't be checked.
  "publish.live.address": "It's at {url}.",
  "publish.live.noAddress":
    "It's on your host now. Edit the destination to add its web address, so {appName} can check it and link to it.",
  // Cancel was pressed, and the publish went live all the same (#3144).
  "publish.live.tooLate":
    "Cancel came too late, so your site was published. To go back, open Version History and republish the version you want.",
  // Whether visitors can see a site on Netlify couldn't be checked.
  "publish.live.visitorsUnchecked":
    "{appName} couldn't check whether visitors can see it. Open it in a private browser window to make sure.",
  "publish.live.check.different":
    "That address shows another page for now. Your host may take a few minutes, or the address may point somewhere else.",
  "publish.live.check.unreachable":
    "That address couldn't be reached to check it. A new site can take a few minutes to appear, so check again then.",
  // A publish that stopped had left the host's .htaccess part-written, or missing (#3249).
  "publish.live.rulesPutBack":
    "{appName} put .htaccess back on your host from the copy it had kept there. If you deleted or changed that file yourself, check that it's as you want it.",
  "publish.live.summary": "Sent: {uploaded} · Unchanged: {unchanged} · Removed: {removed}",
  // Files of an earlier publish that the web host wouldn't remove (#3197): over the pages and
  // documents visitors may still open, each of them, then the rest, and what happens next.
  "publish.live.stillThere.pages.one":
    "Your web host refused to remove a page, so visitors may still be able to open it:",
  "publish.live.stillThere.pages.other":
    "Your web host refused to remove {count} pages, so visitors may still be able to open them:",
  "publish.live.stillThere.documents.one":
    "Your web host refused to remove a file, so visitors may still be able to open it:",
  "publish.live.stillThere.documents.other":
    "Your web host refused to remove {count} files, so visitors may still be able to open them:",
  // Always two or more: at least one of each.
  "publish.live.stillThere.pagesAndDocuments.one":
    "Your web host refused to remove a page or a file, so visitors may still be able to open it:",
  "publish.live.stillThere.pagesAndDocuments.other":
    "Your web host refused to remove {count} pages and files, so visitors may still be able to open them:",
  "publish.live.stillThere.page": "“{title}”, at {address}",
  "publish.live.stillThere.others.one":
    "Your web host refused to remove a file that isn't in what you just published, such as an image or a style. Anyone who has its address may still be able to open it.",
  "publish.live.stillThere.others.other":
    "Your web host refused to remove {count} files that aren't in what you just published, such as images or styles. Anyone who has a file's address may still be able to open it.",
  // The same, under a list of pages and documents.
  "publish.live.stillThere.othersToo.one":
    "Your web host refused to remove another file that isn't in what you just published, such as an image or a style. Anyone who has its address may still be able to open it.",
  "publish.live.stillThere.othersToo.other":
    "Your web host refused to remove {count} other files that aren't in what you just published, such as images or styles. Anyone who has a file's address may still be able to open it.",
  "publish.live.stillThere.next":
    "{appName} tries again the next time you publish here. If this message comes back, ask your web host why it can't remove files.",
  // A republish Netlify answered by putting the version's earlier publish back (#70).
  "publish.live.restored":
    "Netlify put back this version as it was published before, so nothing needed sending.",
  // Over the lines Export's report has for the items it left out (#2937).
  "publish.live.leftOut": "Left out of your website",
  "publish.live.versionNotSaved":
    "This publish couldn't be kept in Version History. Your site is published: save a version yourself if you want one.",
  "publish.live.open": "Open in Browser",
  "publish.live.copy": "Copy Link",
  "publish.live.copied": "Link copied",
  // Copy Link failed (#1971): the address is in the dialog, in publish.live.at.
  "publish.live.copyFailed":
    "The link couldn't be copied. Select the address above, and copy it from there.",
  "publish.live.openFailed":
    "Your site couldn't be opened in your browser. Open your browser and go to your site's address.",
  "publish.live.done": "Done",
  // A folder another site was published to with {appName} (A8): replace it only when asked.
  "publish.replace.title": "Replace the Site in This Folder?",
  "publish.replace.body":
    "The folder on “{name}” has another site that {appName} published. Publishing this one replaces it.",
  "publish.replace.cancel": "Cancel",
  "publish.replace.confirm": "Replace It",
  // Why a publish didn't happen, and what to do; nothing on the host changed unless it says so.
  "publish.failed.signInNeeded":
    "The site wasn't published, as this computer doesn't have the destination's password. Edit the destination to type it again, then publish.",
  "publish.failed.republishSignInNeeded":
    "The version wasn't republished, as this computer doesn't have the destination's password. Edit the destination to type it again, then republish the version.",
  "publish.failed.unauthorized":
    "Your host refused the user name or password. Edit the destination to check them.",
  "publish.failed.not-found":
    "Your host has no folder of that name. Edit the destination to check the folder.",
  "publish.failed.rate-limited": "Your host asked to wait. Publish again in a few minutes.",
  "publish.failed.rejected":
    "Your host refused the files. Check the folder, and that your account can change it.",
  "publish.failed.network":
    "Your host couldn't be reached. Check your internet connection and publish again.",
  "publish.failed.timeout":
    "Your host didn't answer in time. Check your internet connection and publish again.",
  "publish.failed.untrusted-host":
    "This computer doesn't trust your host's security certificate, so nothing was sent. Ask your host about its certificate, or edit the destination to choose SFTP.",
  "publish.failed.no-encryption":
    "Your host doesn't offer FTPS. Edit the destination to choose SFTP, or plain FTP.",
  "publish.failed.bad-key":
    "The private key couldn't be opened. Edit the destination to choose it again.",
  "publish.failed.other-site":
    "This folder has another site that {appName} published. Edit the destination to choose another folder.",
  // Its list of what's published there, or its .htaccess (#2949): named for the host's support.
  "publish.failed.too-large":
    "Your host sent a file that's far too large, so publishing stopped. Ask your host to check .webforge-publish.json and .htaccess in your website's folder.",
  // {setting} is the switch's own label, publish.fileTransfer.redirectRules (#3197).
  "publish.failed.rules-refused":
    "Your pages were sent, but your host wouldn't let {appName} change .htaccess. Old addresses may not work as they should, and pages that should be gone may still be online. Edit the destination to turn off “{setting}”, then publish again.",
  // Both files are named for the host's support (#3249). The second is the whole copy.
  "publish.failed.rules-unfinished":
    "Publishing stopped while {appName} was changing .htaccess on your host, so that file may be incomplete. Your website may not open, or a password on it may not work. Publish again to put it right. If this comes back, ask your host to restore .htaccess from .htaccess.webforge-upload, beside it.",
  "publish.failed.list-unreadable":
    "Your host wouldn't let {appName} read .webforge-publish.json, its list of what's published there, so nothing was sent. Ask your host to let your account read that file, then publish again.",
  "publish.failed.failed": "Publishing didn't finish. Publish again to send the rest.",
  "publish.failed.build-failed":
    "Something went wrong preparing your site, so nothing was sent. Try again, and if it happens again, report it from Help › Report a Problem.",
  "publish.failed.not-drawn":
    "{appName} couldn't draw “{item}” {where} just now, so nothing was sent. Try again in a minute, or set it to Don't publish and publish without it.",
  "publish.failed.reserved-name":
    "The page “{page}” can't be published: Windows keeps its name, or its folder's, for itself. Rename it in the Pages panel and publish again.",
  "publish.failed.unreadable-image":
    "The image “{image}” can't be published: it's larger than 50 megapixels, or its file is damaged. Replace it in Media and publish again.",
  "publish.failed.image-too-tall":
    "The image “{image}” can't be published: it's too tall. An image can be up to {max} pixels tall. Crop it in Media, or replace it with a shorter one, and publish again.",
  "publish.failed.no-site": "No site is open. Open your site, then publish again.",
  "publish.failed.stale-session":
    "Another site has opened in this window. Open this site again to publish it.",
  "publish.failed.no-destination": "That destination has been removed. Choose another.",
  "publish.failed.no-version":
    "That version is no longer in this site, so it can't be republished. Choose another version.",
  "publish.failed.unreadable-version":
    "{appName} can't read that version, so it can't be republished. Choose another version.",
  "publish.failed.not-saved":
    "Your latest changes aren't saved, so nothing was published. Look at Not saved in the title bar to see why, then publish again.",
  "publish.failed.no-answer":
    "The editor took too long to say whether everything is saved, so nothing was published. Publish again.",
  "publish.failed.unknown": "Publishing didn't work. Publish again.",
  // A publish that stopped for no reason of its own, by how far it came (#1014).
  "publish.failed.start":
    "{appName} couldn't start publishing, so nothing was sent. Publish again.",
  "publish.failed.stage.build":
    "{appName} stopped while getting your site ready, so nothing was sent. Publish again.",
  "publish.failed.stage.connect":
    "{appName} couldn't compare your site with what's on your host, so nothing was sent. Check your internet connection and publish again.",
  "publish.failed.stage.upload":
    "Publishing stopped while sending your files. Publish again to send the rest.",
  "publish.failed.stage.verify":
    "Your files were sent, but {appName} couldn't check that your website is live. Open its address in your browser to see it.",
} as const;
