# 0006. Publishing: publisher core, Netlify, credentials

- Status: Accepted (2026-11-08, after 0.2's live Netlify check, decision 6). Started in spec/04 item 0.2 (Netlify, #12); item 0.3 (FTP/FTPS/SFTP, #13) added its part (decision 7), and item 4.1 (#69) the publish run and its check of the live site (decision 8)
- Date: 2026-10-20
- Related: [research 08](../../research/stack/08-publishing.md) (B1, B5, B6), [architecture §6, §7, §9](../../spec/01-architecture.md#6-key-interfaces), `packages/publish`, `apps/desktop/src/main/credential-store.ts`, `apps/desktop/src/main/netlify-auth.ts`

## Context

Research 08 chose three MVP publish targets: Folder/ZIP, FTP/FTPS/SFTP and Netlify (B1). Every target follows one flow:

1. build;
2. diff against what was published;
3. upload assets → pages → `index.html` last;
4. clean up;
5. verify;
6. record.

Credentials never go in the `.wforge` file. Item 0.2 checks the Netlify half: digest deploys, re-deploying only what changed, restore, Netlify Forms on API deploys, and sign-in from a desktop app.

## Decision

### 1. One publisher interface, credentials outside the destination

- `Publisher<D>` (architecture §6) has `test(dest)` and `publish(build, dest, signal)`, which yields `PublishEvent`s (`preparing`, `uploading`, `published`).
- `D` holds what the `.wforge` file stores, e.g. `{ siteId }`. The token or password is given to the publisher when it is created, so it can't leak into project data.
- Failures are `PublishError`s with a code the app translates: `unauthorized`, `not-found`, `rate-limited`, `rejected`, `network`, `cancelled`, `failed`. Messages name the request, never a credential or site content.

### 2. Manifests and order

- A manifest maps each site path to its SHA-1 digest (Netlify's digest; good enough to detect changes, not used for security).
- `diffManifest` returns the uploads (new or changed), the unchanged files, and the removals. It only removes files the previous manifest lists, so files someone else put on a host stay (08).
- `manifestSchema` validates manifests read back from a server. A path with `..`, a leading `/`, `\`, `:` or control characters is rejected, so a tampered manifest can't make clean-up delete outside the site folder.
- `uploadOrder`: assets → pages → `index.html`. Removals run in reverse, pages before assets.

### 3. Netlify: our own small REST client, not `@netlify/api`

- Webforge uses about ten endpoints. A typed client over `fetch` validates every response with zod (standards: zod at every network boundary), lets us control retries and error codes, and keeps the token out of messages. The generated SDK would give us none of that for free.
- **Digest deploy:**
  1. `POST /sites/:id/deploys` with `{ files: { "/path": sha1 } }`;
  2. upload each digest in `required` once (`PUT /deploys/:id/files/:path`, in upload order);
  3. poll `GET /deploys/:id` until `ready`.

  A Netlify deploy is a complete, atomic version of the site. So `removed` is always 0, and a publish that fails or is cancelled before Netlify has every file leaves the live site untouched.
- **Cancelling once Netlify may have every file** (#3144). Netlify goes on with such a deploy whether or not anyone waits for it, so stopping the wait isn't a cancel.
  - `createDeploy` is left to answer, as only the deploy's id can stop it. Then we call `POST /deploys/:id/cancel` and read the deploy until it settles, for at most 10 s in all.
  - What the deploy says decides the outcome: `error` or gone is `cancelled`; `ready` is `published`; anything else, or no answer, is `cancelled` with `unsure`.
  - A restore can be cancelled until `restoreDeploy` is sent. Netlify documents no way to undo one, so it's then left to finish. If the site can't be read after it, the address comes from the restore's own answer.
  - Netlify's documentation doesn't say whether its cancel stops a deploy made of sent files, nor what it answers when it's too late. Neither has been tried on a real site. The outcome doesn't depend on it, as it follows the deploy's state.
- **When nobody hears how a deploy ended** (#3178): the connection drops, the wait for it runs out, or Webforge closes, once Netlify may have every file.
  - **Failures:** `mayGoLive` comes just before the last file is sent, or a restore is asked for. A failure after it is `unsure`, unless Netlify says it stopped the deploy or refused that file.
  - **The record:** from then on `unsettled-publishes.json`, in the app's own data, names the deploy and the version, never content or a sign-in. The version is saved then too, with no publish recorded: Version History calls it _Sent, may not be live_, and nothing counts it as published. An older Webforge calls it _Published_.
  - **Finding out:** when the site opens, and after each publish ends, main asks Netlify for the deploy and the site (`deployStanding`), every 5 s for up to 2 minutes. It writes the publish on the version, or takes the version back if Netlify stopped the deploy (one the person renamed or kept becomes their own), and the window says so. It says nothing of one that isn't what the website shows when a publish sent later there has gone live, by the versions in the file: that an older one didn't would send people to publish again. So one found out late is recorded as of when it was sent, not when Netlify finished it. A version sent twice goes only once neither went live. A record is kept 30 days. A file that's only read, or lacks the version, as an older copy does, leaves it alone.
  - **Not known:** none of these four has been tried on a real site; `netlify.live.test.ts` prints them.
    1. Whether Netlify finishes a deploy nobody waits for. If it doesn't, the deploy is found stopped or still at work, and nothing false is said.
    2. When `published_at` is set, and whether a restore changes it. A deploy that's `ready`, not served and without `published_at` is asked about for the 2 minutes, then never said to have been live, so its version stays _Sent, may not be live_ for good.
    3. The state of a deploy whose last file never came, taken to be `uploading`, which counts as stopped 10 minutes after it was sent.
    4. Whether an older deploy that finishes after a newer one takes its place.
- **Rollback:** `POST /sites/:id/deploys/:deploy/restore` (`restoreDeploy`). Netlify keeps every deploy, so there's nothing for us to store.
- **Retries:**
  - **429:** waits for `Retry-After` or `X-RateLimit-Reset` (at most 60 s) and retries up to 3 times. Netlify allows 500 requests per minute, and a first publish of an image-heavy site can pass that.
  - **Network errors and 5xx on GET and PUT:** retried with backoff. Netlify documents retrying an upload as safe.
  - **POST after a 5xx:** not retried, because it may have created a deploy or site.
- **Time limits (#3138):** the calls a person waits for (who the account is, its sites, one site, making a site) end after 30 s, waits for a 429 included, and say Netlify didn't answer. A 429 that asks for a longer wait than is left ends at once, as `rate-limited`. A site that timed out while being made may exist, so the message says to look for it in the list, which is read again.
- **Sites (#3145):** `GET /sites` comes in pages of 100, read until its `Link` header names no next page.
- **Restore:** asks for the one deploy (`GET /deploys/:id`) rather than the site's list, which is paged too. One Netlify no longer has, or that this account may not see (the destination was given another account's site since), is rebuilt instead.
- **Limit:** the deploy is created synchronously, and Netlify ends requests after 30 s. A digest list for a few thousand files is far below that. If very large sites ever hit it, switch to `async: true` and poll for `required`.

### 4. Netlify sign-in: OAuth ticket, not a loopback redirect

**Approved by the product owner on 2026-10-20**, in place of the loopback redirect in the approved Phase 0 plan. Accepted trade-offs: after approving, the user sees Netlify's generic "authorized" page rather than a Webforge page, and the flow uses a documented API that mainly netlify-cli uses.

Research 08 and the plan proposed OAuth with a loopback redirect on a random port. We use **Netlify's OAuth ticket flow** instead, the one netlify-cli uses:

1. `POST /oauth/tickets?client_id=…`;
2. the user approves at `app.netlify.com/authorize?response_type=ticket&ticket=…` in their own browser;
3. Webforge polls `GET /oauth/tickets/:id` and exchanges the approved ticket (`POST …/exchange`) for an access token.

Why:

- **No redirect URI to register.** OAuth providers usually require an exact redirect URI, which conflicts with a random loopback port. A fixed port can be taken by another program.
- **Nothing listening.** No local HTTP server waits for a callback, so there is no port to attack or squat.
- **Same safety otherwise.** No client secret ships in the app; sign-in happens in the user's own browser, not a webview; tokens are scoped to the user.

**Fallback:** a pasted personal access token, checked with `GET /user` before it is saved. `canSignIn()` is false until Webforge's OAuth client ID is set up. The product owner registers the OAuth application at app.netlify.com/applications; the ticket flow uses no redirect URI.

**Wired up (4.2):**

- **The client ID is a build setting:** `MAIN_VITE_NETLIFY_CLIENT_ID` in the environment of a release build. It's public, as an OAuth client ID is, and empty until the application is registered, so only a pasted token works until then.
- **The `netlify:*` IPC calls** sign in and list or create the person's sites (`main/netlify-ipc.ts`).
  - A sign-in's token stays in the main process, under a random handle the renderer holds, for up to 30 minutes, while the person picks the site (`main/netlify-auth.ts`).
  - Saving the destination saves the token through `PublishSecrets`, tied to that site (S32), and drops the handle.

### 5. Credentials: `safeStorage`-encrypted, in user data

- Each secret is encrypted with Electron `safeStorage`, whose key the OS keeps (Windows DPAPI, macOS Keychain). The encrypted bytes (base64) go in one file, `<userData>/credentials.json`, under a namespaced key (#666): `publish/<projectId>/<destinationId>` for a destination (`publishCredentialKey`), `mcp/<appId>` for an AI app (`mcpCredentialKey`).
- The file is written through `createJsonStore` (#666), as the app's other files in userData are: atomically (temp file + rename, tried again while the file is briefly locked; owner-only permissions where supported), and one save at a time.
- `safeStorage`'s asynchronous calls since Electron 45 (#843), which deprecates the synchronous ones; Electron 46 removes them. A secret the OS's key no longer matches (`shouldReEncrypt`) is encrypted again when read, unless it changed meanwhile; a failure leaves it as it was, still readable.
- **Never in plain text:** if `isAsyncEncryptionAvailable()` is false, saving fails (`encryption-unavailable`) instead of falling back. On Linux, Electron may use a weak `basic_text` backend. Linux isn't a release target; if it becomes one, also refuse that backend.
- A damaged file, or a secret that can't be decrypted (another OS user or machine), counts as missing, and the user signs in again. A damaged file is moved aside as `credentials.damaged-<time>.json` before the next save, never written over (#666). Any other read error (file locked, no permission) fails the save instead, because saving over a file we couldn't read would lose every other destination's secrets.
- A destination's record (4.4a) holds its sign-in, its trust (SFTP host key, plain FTP's warning seen) and the S2 fingerprint of where it was typed for, encrypted together, so neither an edited site file nor an edited trust can pair the secret with another host.
- Tokens stay in the main process. The renderer only learns whether a profile is signed in (Phase 4 IPC).

### 6. Netlify Forms on API deploys

Research 08 flagged this as unverified. `listForms` (`GET /sites/:id/forms`) and the live check (`packages/publish/src/netlify.live.test.ts`) deploy a page with a `data-netlify="true"` form and report whether Netlify registered it. **Result (live run, 2026-11-08): detected.** Netlify registered the form from an API deploy, with the site's form detection turned on. So "Netlify Forms" stays a form destination for sites with a Netlify destination (4.2), and it needs form detection on. Without it, Netlify profiles fall back to the Formspree, Web3Forms and FormSubmit presets (B6).

#### The live run (0.2, 2026-11-08)

The product owner ran `netlify.live.test.ts` against a throwaway site on a free Netlify account, with a personal access token:

- **Digest deploy:** the first deploy uploaded all 4 files; the re-deploy, with one page changed, uploaded 1.
- **Restore:** `restoreDeploy` put the first deploy back live.
- **Forms:** detected (above).

It also found two things about Netlify sites:

- **Visitor access can be on.** The first attempt was served Netlify's "Login Redirect" page (`app.netlify.com/edge-access`) in place of every file, because the project had site protection on. The deploy itself succeeded, and decision 8's API check would still report it `live`. A Netlify destination should warn when the site is protected, so the owner doesn't believe visitors can see it (4.4b).
- **Netlify adds a script to served pages:** `<script async src="/.netlify/scripts/hud?variant=public" …>` after the page, on a free account. It comes from the site's own address, not another server, but it isn't in the site Webforge built. Decision 8's check reads the API, not the page, so it isn't misled; `netlify.live.test.ts` now compares only the start of each page.
  - **Found (4.2, 8 Nov 2026):** it's Netlify's **pre-launch toolbar**. It shows only while the project is private, and goes once the project is public ([Netlify's docs](https://docs.netlify.com/deploy/review-deploys/heads-up-display/)). The same private project explains the login page above.
  - New projects start private on Netlify's credit-based plans, for teams created on or after 28 July 2026 ([project visibility](https://docs.netlify.com/manage/security/secure-access-to-sites/project-visibility/)).
  - Netlify has no API, CLI or MCP for a project's visibility, only its dashboard, so Webforge can't turn it off for the sites it creates.
  - The owner makes the project public in Netlify (**Make public**, after its first deploy). 4.4b's warning about a protected site tells them so, and its Help page says how.
- **Form detection is off for new sites** (since 2023). Netlify Forms need it on. Webforge creates its sites with `processing_settings: { ignore_html_forms: false }` (4.2), a field Netlify uses but doesn't list in its published API reference. If Netlify refuses it (400 or 422), the site is created without it, so creating a site never fails on it: form detection is best-effort. The next live run checks that a site Webforge creates finds its forms. For a site made in Netlify itself, the owner turns form detection on there.
- **Not run live:** OAuth sign-in (decision 4). It waits on registering Webforge's OAuth application, before 4.4b; until then the pasted token is the only sign-in.

### 7. FTP, FTPS and SFTP: one publish flow over a remote folder (0.3)

- **One flow, two adapters.** `publishToFolder` does what every file-transfer host needs:
  - read `.webforge-publish.json`, diff it against the build, upload assets → pages → `index.html`, then remove what the site dropped, pages first;
  - write the new manifest;
  - work through a small `RemoteFolder` (read, write, remove).

  `ftpPublisher` (FTPS and FTP, `basic-ftp`) and `sftpPublisher` (`ssh2`) only give it a folder, so the logic is tested once, in memory. `publishOver` runs it over their connection, for what stopping means.
- **No half-written files.** Each file goes to a hidden `.<name>.webforge-upload` beside its place, then replaces it:
  - FTP renames over the file, or removes it first on a server that won't;
  - SFTP uses OpenSSH's `posix-rename`, or removes the file and renames it on a plain SFTP v3 server.
- **Stopping, by Cancel or a lost connection** (#3177). Whatever is published next, an earlier version included, puts right what one stop left, wherever it came.
  - Before a file is sent or removed, the manifest gives it a digest that matches nothing. So the next publish sends it again, or removes it if the site dropped it. That costs one more small write of the manifest than before at most, however many files there are.
  - A host whose rename won't replace a file has no manifest for a moment. If a publish stops just then, the next one reads the manifest left under its upload name. It believes only its site and which files it lists, as it may be left from an older stop. On such a host, two stops in a row, each in one of those moments, can still lose the list. The next publish then counts as a first one: it sends every file, but no longer knows which old ones to remove, or whose site was there.
  - A file cut off mid-transfer is only its upload file, and the home page goes last, so the live site keeps working.
- **Cancelling** (#3177).
  - Until the last file has landed, it closes the connection at once and ends as `cancelled`.
  - After that the new site is live, so it's too late: the rules, the removals and the last manifest are finished, and it ends as `published`. With nothing to send, it's too late from the first change on the host; with nothing to change, it never is.
  - A host that then answers nothing for 10 seconds, Netlify's figure, fails as `timeout`: each answer starts them again. Any other failure keeps its own reason, and is never called cancelled.
  - Closing the connection fails every request on it, those made later included. ssh2 never answers one made after it closed, and its `readFile` makes one as it fails, so `sftp.ts` fails them all itself, those under way too.
  - `partWay` says that a cancel or a failure came once the site's files had begun to change. Main adds it when the worker itself stops while files are being sent.
  - A missing or damaged manifest counts as a first publish: everything is uploaded and nothing removed.
- **Closing part-way** (#3233). Stopped at each of 45 points, a publish left pages of two versions side by side, or a first site with pages missing; publishing again put every one right.
  - **The record:** the first change of any kind on the host (a file sent or removed, or `.htaccess` written) is told to main (`changing`), which writes the publish in `unsettled-publishes.json`, one for each destination, with a hash of where that destination went: one pointed elsewhere since is another website, and nothing is said of it. Its record stays for the 30 days, as nothing in it tells the site's own file from an older copy, which may lack the destination too. It goes once every file is there, or the person is told how the publish ended. So it's left only when the site or the app closed, or the app was ended.
  - **Said:** at each opening of the site, until a publish there goes live. Nobody is asked: the host can't say more than the record does.
  - **Known gap:** a publish whose last file landed just as Webforge closed is live, and has no _Published_ version. Its version is saved only once the publish has ended, and no host could confirm one saved earlier.
- **A file the host refuses to remove** (#3197; product owner, 2027-01-01: finish, and say so). By then the new site is live, so the publish finishes and _Your Site Is Live_ names the page. `RemoteFolder.remove` answers `removed`, `gone` or `refused`:
  - FTP gives a refusal and a missing file the same reply, 550, so after any refusal the host is asked: the file's `SIZE`, then a listing of its folder, or of the first folder above it that the host lists. Each folder is listed once a publish. SFTP says when a file is missing; after any other status, `stat` is asked.
  - The host's words are never read. When it won't say, the file counts as `refused`: taken for gone, it would never be looked for again. An empty listing is an answer, so a host that gives one for a folder it can't open, and refuses `SIZE` too, has the file taken for gone: unsure instead, every folder that's really empty would be reported for ever. A hidden file that's not in a listing settles nothing, as some hosts leave those out.
  - A refused file stays in the manifest under the digest that matches nothing, so the next publish removes it, or sends it if it's back in the site. It isn't counted as removed.
  - A 421 or a lost connection isn't a refusal, and stops the publish as before.
  - Main finds a refused page's title in the site's versions, as it has often left the site: at most 30 of them, for at most 200 ms, those last published there first. One that can't be read is passed over. Documents go by their address, and other files are only counted. None of it is logged.
  - The host's `.htaccess` is never in the manifest. A host that refuses the change to it stops the publish with `rules-refused` while the destination asks for the rules, and is passed over when it doesn't.
  - When nothing on the website changed, the publisher says so (`nothingChanged`), and a cancel isn't called too late. Netlify can't know.
- **The host's `.htaccess`, which has its owner's rules** (#3197, #3249; `host-rules.ts`): never removed to make room, never replaced unread, and never left part-written without a whole copy.
  - **Is it there?** Over FTP, a file that's missing and one the account can't read give the same reply, 550. So with rules to write and nothing read, the host is asked: `SIZE`, then a listing, then `RNFR`, the first half of a rename, which counts only on a host that refuses it for a made-up name. Unless the answer is that there's none, the file is left and the publish stops with `rules-refused`. With no rules to write, it's left and nothing is said. SFTP has an answer of its own for a missing file, so any other counts as there. Tried on pure-ftpd, whose `RNFR` and `SIZE` both tell the two apart; no other host has been tried.
  - **Writing it:** the whole new file goes beside it first, as `.htaccess.webforge-upload`, a name Apache's usual rule hides (up to 0.7.0 it was `..htaccess.webforge-upload`, which that rule doesn't). It's renamed over `.htaccess`, or, where the host won't have that, `.htaccess` is written in place. A host that refuses the copy's name stops with `rules-refused`.
  - **When writing in place fails,** `.htaccess` is read again. As it was: the copy goes, and the host refused. As it should be: the publish goes on. Otherwise the copy stays, and the publish stops with `rules-unfinished`, whether the destination asks for the rules or not. One that can't be read again counts as untouched only if the host refused before its go-ahead (a 5xx to `STOR`, or a refused open over SFTP).
  - **The next publish puts it back.** A file cut short is missing or a strict start of the copy. Only Webforge's own lines in the copy means there were no rules to lose. The copy isn't written over until `.htaccess` is whole, so a second stop loses nothing. Beside a copy of the old name only a missing file is put back: those versions replaced it by a rename or removed it first, so one that's there is whole.
  - **When it can't,** nothing is changed, and the site is never called live with the file perhaps cut short, whatever the destination asks for. The publish stops with `rules-unfinished`, naming the copy that's there, when:
    - the copy is there and can't be read, and `.htaccess` is missing or can be read;
    - a copy of the new name, read and not visibly cut, stands beside an `.htaccess` that can't be read, or that the host won't say is there (#3249's merge review; the plan had left both alone). Webforge only writes that copy when it's about to change the file, so an ordinary host that hides the file never has one. One cut short as it was sent came before any change, and nobody should restore from it. One that can't be read either may not be there: an SFTP host that refuses every name starting with `.ht` says the same of a file that's missing, and is published to as before;
    - the host won't say whether `.htaccess` is there, beside a copy of the old name that can be read, or won't let that one be renamed.
  - **A failure that will pass** (a 4xx, a lost connection) while putting it back stops the publish as itself, redirects on or off. With `rulesSettled` there's nothing to put back, so with redirects off it's passed over. A host that answers 451 every time it's asked for `.htaccess` never gets that far, and can't be published to: that's accepted, as no such host is known. FTP's `read` takes any 5xx, and 450, for "not given", and `isThere` decides.
  - **What it can't tell:** a copy cut short shows only when the cut is in Webforge's own lines. One cut in the owner's own, or with no lines of Webforge's in it, is taken for whole: beside an `.htaccess` that can't be read, the publish stops and names it, though it lacks the last lines. It takes a connection lost as the copy is sent, and the file becoming unreadable before the next publish. Also, after such a stop, an owner who deletes `.htaccess`, or only its last lines, before publishing again gets them back. The person is told whenever a file was put back (`rulesPutBack`). The manifest keeps that until a publish ends and says so; only a stop between the two writes loses it.
  - **When it looks:** the last manifest a publish writes says `rulesSettled` once no copy is left, so only a publish after one that stopped, or after an older version's, looks for copies. Older versions ignore both fields, so the manifest stays version 2. A copy the host won't remove is emptied, and tried again each time.
- **A manifest that's there and can't be read** stops the publish with `list-unreadable` before anything is sent (#3249). Taken for none, the old pages would be forgotten, and another site's folder replaced without the question. When an FTP host won't say whether it's there, it's a first publish, or none would ever get through.
- **One size limit for what's read** (#2850, #2949): 32 MB, over FTP and SFTP alike, counted as the file comes, whatever size the host gives. Past it the publish stops with `too-large`, also for an `.htaccess` that's otherwise passed over.
- **The manifest names its site (version 2, 4.3, architecture review 2 A8).**
  - Version 2 records the project and the destination that published (`site: {projectId, destinationId}`) and when (`publishedAt`).
  - Version 1, which listed only the files, is still read. It names no site, so it could be any site's, and it gets the same question as another project's (below). Only the 0.3 spike wrote it; once the person agrees, the folder's manifest becomes this site's version 2.
  - A folder whose manifest names another project, or none, stops the publish with `other-site` before anything is written: a draft copy or another site pointed at `/public_html` would otherwise replace the live site, which FTP can't roll back. The publish goes ahead only once the person agrees to replace it (`replaceOtherSite`, which 4.5 asks for). Another destination of the same project is the same site.
  - **Its limit:** sites are told apart by `projectId` only. A copied `.wforge` keeps its project's id, so a copy published to the original's folder reads as the same site and replaces it without the question. 4.6's _open as new site_ and 4.7's import give the copy a new id; a file copied by hand doesn't.
  - Netlify keeps no manifest of its own (its deploys say which site they belong to), so it needs nothing.
  - Test connection takes no site: it publishes nothing.
- **FTPS first (B5).** `ftps` is explicit TLS (`AUTH TLS`) against the computer's trusted certificates. A certificate it doesn't trust fails as `untrusted-host` before signing in. Plain `ftp` is allowed; the app warns first (B5).
  - **A host without FTPS (4.3):** one that refuses `AUTH TLS` fails as `no-encryption`, before the password is sent, so Test connection can offer SFTP or plain FTP. `connect` does what `basic-ftp`'s `access` does, step by step, to tell that refusal apart.
  - **Plain FTP's warning (4.3)** shows once per destination, and Save waits for it. That the person accepted it is kept with what this computer trusts about the destination (below), not in the site's file.
  - **Not covered:** many shared hosts present a certificate for the host's own name rather than the customer's domain. For a mismatch the person accepts, the Phase 4 UI can store the certificate's fingerprint, as SFTP does with host keys.
- **SFTP trusts a host key once.** The destination stores the server's key fingerprint as OpenSSH shows it (`SHA256:…`).
  - `readSftpHostKey` reads the key without signing in, for the person to compare and trust the first time.
  - After that, `ssh2`'s `hostVerifier` refuses any other key before the password is sent (`untrusted-host`).
  - **In the destination form (4.3)** the key is read and shown when the person first tests the connection, and trusted only when they say so; a key that changed later is shown as changed, to trust only knowingly. A trusted key belongs to its host and port: another of either is another connection, untrusted.
- **Trust stays on this computer (4.3, security review S2).** The SFTP host key and that plain FTP's warning was seen (`fileTransferTrustSchema`) are never part of the destination's settings in the `.wforge`, whose schema refuses them. Otherwise an edited copy of the site could point at another host and bring that host's key with it, or skip the warning. The destination form takes and returns them apart from the settings and the sign-in, and 4.4 keeps them in userData beside the encrypted secret. There is no FTPS certificate pin yet: a certificate the computer doesn't trust is refused (`untrusted-host`), and a pin, if 4.4 adds one, goes in the same place.
- **SFTP signs in with a password or a private key (4.3).** The key is the text of its file (OpenSSH, PEM or PuTTY) with its passphrase, if it has one.
  - `readPrivateKey` checks the passphrase opens it before connecting, so a wrong one is `bad-key` and the host never sees a failed try.
  - `describePrivateKey` tells the form whether a chosen file is a key and needs a passphrase. It reads encryption from each format's own marker, not from `ssh2`'s error wording, which a version bump could change: the OpenSSH key's cipher name, the PEM key's `Proc-Type: 4,ENCRYPTED` header, the PuTTY key's `Encryption` line. A PKCS#8 key (`BEGIN PRIVATE KEY`, `BEGIN ENCRYPTED PRIVATE KEY`), which `ssh2` can't read, is `unsupported`, and the form asks for it in the OpenSSH format.
  - **The key never reaches the renderer.** The main process reads the file the person picks (at most 16 KB) and holds the key in memory under a random handle (the last 16 chosen). The form gets the file's name, whether it needs a passphrase and the handle, and Test connection takes the handle with the passphrase; a handle main no longer holds is `bad-key`. 4.4 moves a destination's key from there to the keychain, in main.
- **`ssh2` directly, not `ssh2-sftp-client`.**
  - Research 08 named `ssh2-sftp-client`. Its types lag three major versions, and `ssh2` itself has every SFTP call needed, plus the `Server` the tests use.
  - `ssh2` pulls in `tweetnacl` (Unlicense, a public-domain dedication; a reviewed exception in `tools/src/check-licences.ts`) to decrypt passphrase-protected private keys.
  - **No native module ships.** `ssh2` has an optional native crypto binding and an optional `cpu-features` build. pnpm doesn't run their build scripts (they aren't allowed), and electron-builder's `npmRebuild` is off, so `ssh2` runs on its JavaScript fallback in tests and in the app. Nothing can then be built for the wrong ABI.
    - Since 4.3 the main process imports the publishers. `ssh2` is one of the app's own dependencies, so electron-vite leaves it unbundled, as it does `better-sqlite3`: bundling it failed on its optional native requires.
    - The main process is an ES module, and `ssh2` is CommonJS, so `sftp.ts` takes it through its default export: Node's loader gives no named exports for it, which Vitest's transform had hidden.
    - electron-builder ships its JavaScript, `poly1305.js` (the JavaScript it runs instead of the binding) included, and leaves out the binding's sources (`binding.gyp`, `src`), `cpu-features` and `nan`. `ssh2` requires its bindings inside `try`, and runs without them. electron-builder unpacks `ssh2`'s files beside app.asar, as it does a package it takes for native; they are JavaScript all the same.
    - `e2e:packaged` checks the packaged app reads an SFTP host's key and tests a connection with it, against an SFTP server the test starts, and that no `.node` file or binding source of `ssh2`'s, and no `cpu-features`, ships. The full publish run in the app comes with 4.5's flow.
- **Errors by kind, never the reply.**
  - `fileTransferError` maps FTP reply codes, SSH sign-in levels, SFTP status codes, socket and DNS codes, and TLS certificate codes to `PublishError` codes, with `untrusted-host` added for both protocols.
  - The host's reply can echo the user name or a path, so it stays in `cause` only.
- **Tested** against local servers in `packages/publish` (`ftp.test.ts`, `sftp.test.ts`):
  - a small FTP server of the tests' own (`ftp-server.test-helper.ts`, on Node's `net` and `tls`: the commands `basic-ftp` sends, with `AUTH TLS` and `PROT P`) for FTP and FTPS, with a self-signed certificate `openssl` makes when the tests load (the repository keeps no keys; without `openssl` the tests run over plain FTP and the certificate test skips). Not `ftp-srv`: it is unmaintained, and its `ip` dependency has an unpatched high advisory;
  - `ssh2`'s `Server` over a temporary folder for SFTP.

  They cover a second publish sending only the changed file, removals that leave other people's files alone, cancel mid-publish, the earlier version put back after a stop at any file, a cancel after the last file, a file the host refuses to remove or has lost, a file too large to read, a host that stops answering, a wrong password, a missing folder, an unreachable host, and an untrusted certificate or host key.
- **Against real servers (4.3).** CI's _File transfer servers_ job (Linux) starts pure-ftpd over FTPS and OpenSSH's SFTP (`atmoz/sftp`) in containers, pinned by digest, and runs `servers.live.test.ts` against them. It publishes twice, the second time only the changed file, with the server's own certificate trusted, and over SFTP with a password and with a private key and its passphrase. It makes a folder read-only, so a file in it can't be removed, then lets it be. It also checks that an untrusted certificate, a wrong password or passphrase and a changed host key are refused. Without the servers the tests skip. Real cPanel or Plesk hosts are still checked by hand.
- **`safeStorage` round trip:** `e2e/app/credentials.spec.ts` encrypts a test secret in one run and decrypts it in the next, on Windows (DPAPI) and macOS (Keychain), in CI.

### 8. The publish run and the live check (4.1)

`publishSite` (`packages/publish/src/run.ts`) runs any publisher and then checks the new version is the one served, research 08's step 5. The publisher's events pass through unchanged, and after `published` the run adds `verifying` and `verified`.

- **Netlify: through its API** (`Publisher.verify`). The deploy just made, named in `published.version`, is `live` once it is `ready` and the site's `published_deploy`.
  - Nothing is fetched from the site, so Netlify's own rewriting of pages can't mislead the check. It drops `data-netlify` from forms and adds a hidden `form-name` input.
  - A CDN still on the old deploy can't mislead it either.
- **FTP, FTPS and SFTP: the address** (`verifyPublished`). It asks the `https:` address for the home page.
  - **The page as built, byte for byte, is `live` at once.**
  - **A page that names the build's hashed stylesheet** (`assets/css/site.<hash>.css`, in every home page) is this site rewritten by its host, which may add a snippet. It is asked for again until the attempts run out, then counts as `live`.
    - The hash follows the styles, not the words. So an earlier version with the same styles still in a cache reads the same, and the attempts give that cache time to move on.
    - No new build marker goes into the page (X4).
  - **Past caches:** a `webforge-check` query named after the page's digest. Up to 5 attempts, 2 s apart.
  - **Bounds:** each answer has 15 s, or it counts as `unreachable`. It is read up to twice the page's size (1 MB at least), and past that it counts as `different`. Nothing of the page is kept or logged.
- **What it can find:**
  - `live`;
  - `different`: another version, another site, or another deploy published since;
  - `unreachable`, with the HTTP status when there was one;
  - `unchecked`: no `https:` address (an FTP destination without its web address), no home page, or cancelled.

  The check never throws. The publish is done whatever it finds, and 4.5 words each result.
- **Cancelling:** while uploading, it ends the run as the publisher's own cancel does, with the previous site usable and nothing checked. While checking, it ends only the check (`unchecked`). On Netlify, a cancel that came too late still ends in `published`: main records it as any other, and _Your Site Is Live_ says so (`tooLate`, #3144). So does one on any host while the live site is checked, unless nothing on it changed (#3197). On FTP and SFTP it's too late once the last file has landed (decision 7, #3177).
- **Closing during a publish** (#3178, #3233; product owner, 2027-01-01) asks first, whichever way the site or the app closes, in the same box as changes that can't be saved (`unsaved-question.ts`).
  - **When:** on a web host, from its first change until every file is there; on Netlify, from `mayGoLive` until the live site is checked. Not once the person has pressed Cancel.
  - The box goes, as _Wait_, when the publish is over; one that's also about unsaved changes stays.
  - **The system shutting down** is never held up by it: the records say what happened at the next opening. macOS's shutdown has been tested with a stand-in for its event only.
- **Tests:**
  - `run.test.ts` puts the Netlify, FTPS and SFTP publishers through the run on the tests' own servers: Netlify's API check, and the address answered from what the FTP and SFTP servers hold. Each publish is checked as `live`. A publish cancelled at its first upload leaves the old home page, and the stylesheet it names, in place.
  - `verify.test.ts` covers a page rewritten as Netlify and hosts do, an answer that never comes, and one that runs on.
- **Not here:** building with the publish-strict checks, the progress and result UI, and recording a version are 4.5 and 4.6. Destinations and their credentials are 4.4.

### 9 and 10. Where publishing runs, and where destinations live

Recorded in [ADR 0018](0018-publishing-from-a-version.md), with what a publish builds and where its gate runs:

- **Where publishing runs:** `publishSite` runs in the export worker, as a `publish` job, with the secret main passes for that one job (§1).
- **Where destinations live:** in the site file's `meta` table, outside the undoable, versioned site document, in one shape with `url` and a mapper to each publisher (§2).

## Consequences

- `packages/publish` is the shared core for 0.3 (FTP/FTPS/SFTP use `diffManifest`, `uploadOrder` and `manifestSchema` for `.webforge-publish.json`) and for the Phase 4 publish UI.
- **To finish this ADR:**
  1. run the live Netlify check with a throwaway site and token, and record the re-deploy, restore and forms results above;
  2. register Webforge's Netlify OAuth application and try the ticket sign-in once;
  3. ~~add 0.3's FTP/FTPS/SFTP decisions and the `safeStorage` round trip on Windows and macOS~~: done, decision 7.
- The desktop modules have their IPC: the publish destinations' calls (4.4a) and Netlify's (`netlify:*`, 4.2). None returns a token to the renderer.
- Research 08's "OAuth … with a loopback redirect" is superseded by decision 4. Update the research note in the Phase 0 wrap-up (0.6).
