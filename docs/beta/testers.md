# Adding, removing and emailing testers

For the product owner (#2915). Testers get Webforge from a page of its own, which lets in only the addresses you've added and emails each a code to sign in with. Setting the page up, and everything about the host, is in the site's own private repository (its `docs/setup.md`).

**Testers' addresses and answers stay with you.** They never go into this repository, an issue, a pull request or a message to an AI assistant: this repository can be read by anyone.

The steps in Cloudflare come from its documentation of 2 January 2027, and nobody has followed them in the account yet. If a screen says something else, stop and ask, and then put this page right.

**Invite nobody until the site's set-up steps are finished,** its checks before inviting included.

## Ask before you add someone

By email, together with the [five questions about who they are](../../research/product/28-who-the-owner-is.md) (WO-3). These two settle whether the beta can run on their computer.

**Everyone on Windows.** Webforge needs Windows 10 or 11.

> Does your computer have Windows 10 or Windows 11? If you aren't sure, open **Settings**, choose **System**, then **About**.
>
> If it's Windows 11, there's one more thing to look at. Some computers with Windows 11 have Smart App Control on. It stops apps that are too new for Windows to know, and Webforge is one of them for now. Could you see whether yours has it on?
>
> 1. Open **Windows Security** from the Start menu.
> 2. Choose **App & browser control**, then **Smart App Control settings**. If you can't find it, your computer doesn't use it.
> 3. Tell us which one is chosen: **On**, **Off** or **Evaluation**.
>
> Please leave the setting as it is, whichever it says.

| Their answer                      | What to do                                                                                                                                                                       |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows 10                        | Add them                                                                                                                                                                         |
| Windows 11: Off, or can't find it | Add them                                                                                                                                                                         |
| Windows 11: Evaluation            | Add them. Windows may switch it on by itself later: if Webforge stops opening one day, they write to us                                                                          |
| Windows 11: On                    | Don't add them yet. Thank them, and say we'll write when there's a version they can use: once the builds are signed (#850). **Never suggest turning it off**, even if they offer |
| Anything older                    | Don't add them, as Webforge doesn't run on it. Thank them, and ask whether they have another computer they could use                                                             |

**Everyone on a Mac:**

> Open the Apple menu and choose **About This Mac**. Does it have a line that says **Chip**, such as Apple M1, or **Processor**, such as Intel Core i5? And which version of macOS does it show?

- **Chip, and macOS 13 or later:** add them.
- **Chip, and an older macOS:** they can join once their Mac is updated to macOS 13 or later, if they'd like to update it.
- **Processor:** don't add them, as Webforge doesn't run on a Mac with an Intel processor. Thank them, and ask whether they have a Windows computer they could use.

## Add a tester

1. **See that there's room.** The page and the team's list of reports take 50 people between them, the team included. In Cloudflare's **Zero Trust**, the overview page shows how many places are taken. Count those you've added who haven't signed in yet too.
2. In **Zero Trust › Access controls › Policies**, open the policy for `testers` (not `team`). If it isn't there, open the `testers` application, under **Access controls › Applications**, and find its policy from there.
3. **Before you change anything, see which applications use it.** It must be `testers` and nothing else. If `team` is there too, stop and ask: whoever you add would be let into the list of everyone's reports.
4. Under **Include › Emails**, add their address, exactly as they gave it, and save. Add nothing else, and never choose **Emails ending in**: it lets in everyone with an address there.
5. **Send the invitation,** from the beta's own address, to them alone. Fill in the three addresses, which are in the site's repository and never here.

> **Subject:** Try Webforge
>
> Thank you for offering to try Webforge. It's ready for you.
>
> 1. On the computer you'll use it on, open [the page's address].
> 2. Type the address this email came to, and we'll email you a code. If none comes, look in your spam folder, then reply to this email.
> 3. The page says what to do from there, step by step.
>
> Your computer will warn you when you install it, as Webforge is new. The page shows what to press. If you see something it doesn't mention, stop there and reply to this email.
>
> When something goes wrong, or you have an idea, tell us here: [the form's address]. How we look after what you send: [the privacy notice's address].

### If a code never comes, or doesn't work

The sign-in page won't tell them why, as it says the same to everyone. Go through these in order:

1. Ask which address they typed, and check it letter by letter against the one in the policy.
2. Ask them to look in their spam folder again.
3. Ask them to get a new code and use it within 10 minutes. Only the newest one works: asking for another cancels the one before.
4. If it's a work address, their company's mail filter may be stopping the code, or using it up first. Offer to add another address of theirs in its place.
5. If it still fails, stop and ask a session, without giving it the address.

## Remove a tester

When they ask, or stop testing. Do all of it: a sign-in they already have can last up to a month.

1. Take their address out of the policy.
2. In **Zero Trust › Team & Resources › Users**, tick them, then choose **Action › Revoke**, which ends the sign-in they have.
3. Tick them again and choose **Action › Remove users**, then **Remove**, which frees their place among the 50.
4. Delete your notes of their address and answers, and take them off your list of who wants no emails.
5. Tell them it's done. Webforge stays on their computer, and so do their sites: they can remove it or keep it.

**Some things are still kept, so don't tell them everything has gone:** the reports they sent, their emails with us (for 12 months after the last one) and the host's record of sign-ins (for up to six months). If they ask for their reports to be deleted too, the site's `docs/setup.md` has the steps, under _Looking after it_.

**When the beta ends, do this for everyone.**

## Email everyone

For each new version ([Releasing](../releasing.md), step 7), and for the [survey](sessions-and-survey.md).

1. Take the addresses from the policy, so nobody who has left gets it and nobody new is missed. **Leave out everyone on your list of who wants no emails** (below).
2. Write from the beta's own address, **to** that address, with every tester in **Bcc**. In To or Cc, each would see everyone else's address.
3. Look at the Bcc line once more, then send.

For a new version, once it's on the page:

> **Subject:** A new version of Webforge: [version]
>
> There's a new version of Webforge. What's new:
>
> - [the same lines as on the page]
>
> **On Windows,** there's nothing to do: Webforge updates itself when you close it.
>
> **On a Mac,** close Webforge, then download the new version from [the page's address] and drag it onto Applications as before. Choose **Replace**. Your Mac will warn you again, so follow the same steps on the page.
>
> Your sites stay as they are. If you'd rather not get these emails, reply and say so.

**When someone asks for no more emails,** put them on a private list of your own, kept with their answers, and leave them out from then on, the survey and its reminder included. They can go on using Webforge. Tell them so, and on a Mac, that they'll need to look at the page for new versions themselves.

No email says anything about a price, a trial or a refund.
