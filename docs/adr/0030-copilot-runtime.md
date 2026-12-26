# 0030. The assistant's Copilot provider: GitHub's runtime as a child process, given only our tools

- Status: Accepted
- Date: 2026-12-25
- Related: 6.37 ([#2193](https://github.com/nexustech/webforge/issues/2193)) and its parts 6.37a–e ([#2864](https://github.com/nexustech/webforge/issues/2864)–[#2868](https://github.com/nexustech/webforge/issues/2868)), AIA-18 ([product/14 §11](../../research/product/14-in-app-ai-assistant.md#11-addendum-claude-or-copilot-directly)), [ADR 0026](0026-assistant.md) (the assistant, whose §1 and §2 this adds to), S18–S21

## Context

ADR 0026 has one client: an OpenAI-compatible one in main, which makes each model call itself. A GitHub Copilot subscription has no such address for other apps to call. GitHub offers its SDK (`@microsoft/copilot-sdk`), which drives a program of GitHub's, the runtime. The runtime makes the model calls and has a loop, tools and instructions of its own, made for changing code on a computer.

Two trials looked at it: 5.61 ([product/14 §11.5](../../research/product/14-in-app-ai-assistant.md#115-what-the-trial-found)), and 6.37's on 25 Dec 2026, in a packaged app on Windows and macOS against a stand-in for the model ([its results](https://github.com/nexustech/webforge/issues/2193#issuecomment-8053503292)). No one signed in for the second, so what it says of GitHub's own service is what the runtime sends to a stand-in.

## Decision

### 1. A reply's rules are in one place, for every engine

- **`reply-rules.ts` holds the rules of a reply:** what the model is told and offered, each tool call's answer, both caps, the question to the person, the suggestions, the held changes and the check before "done".
- **An engine only makes model calls.** It tells the rules which tool calls came together, in order, then asks for each one's answer in turn. An answer is a text for the model, or the reply's end.
- **`assistant-engine.ts` chooses the engine** for where the reply goes. The four providers of ADR 0026 use the HTTP one (`assistant-loop.ts`). Copilot's is the second (6.37c).

So a guard can't be in one engine and missing from the other.

### 2. The runtime is a child process, started when needed

- It runs as a program of its own, spoken to over its input and output. The SDK's default loads it into the app's own process; it isn't used, as a crash or a hang there would be main's.
- It starts with the first need (a reply, a draft, the model list), never with the app, and stops five minutes after the last one, at sign-out, at a change of provider and at quit.
- It gets a short environment that we write, so a person's own GitHub or Copilot settings on the computer are never read, and a folder of its own for the run. Its conversation is kept in memory, never on the disk.
- It writes the person's GitHub account name, plan and list of organisations into that folder (`copilot-user-cache.json`), and no token. So the folder is deleted as the runtime stops, before the app ends. One that a crash left is deleted at the app's next start, whether or not Copilot is used again, and at once when the person signs out or turns the assistant off.
- It ships with the app for everyone, unmodified, outside the asar (the product owner, 24 Dec 2026).

### 3. Four layers keep the model to our tools and our text

1. **Set up so:** the runtime is given an exact list of our tools, and our system text in place of its own.
2. **Refused at the call:** a permission is given only to a tool of ours, by name, and the person's message is put back to ours if the runtime adds to it.
3. **Checked on every reply:** the tools and the system text the runtime reports must equal ours. Anything else ends the reply with an error the person can read, and with a code of its own in the log.
4. **Tested against the real runtime:** a test in CI reads the whole request it sends to a stand-in, and fails if any of it isn't ours. The SDK and the runtime are pinned exactly, together, and never updated automatically.

Below all four, the commands themselves still refuse what an AI may not do (S19).

### 4. The sign-in

- GitHub's device flow, in main: the app shows a code, and the person types it on GitHub's page. There's no client secret in the app, and no scope is asked for.
- The GitHub app that people sign in to is registered under the personal account `nexustech` for now, and can be transferred to an organisation later (the product owner, 25 Dec 2026). GitHub's page on transfers doesn't say whether the Client ID, which the app holds, stays the same: check that before any transfer.
- The access token and the refresh token are one entry in the encrypted credential store. The access token goes to the runtime through the SDK's token call only: never in its arguments or environment, a file or a log.
- Its Client ID is a build setting, `MAIN_VITE_GITHUB_CLIENT_ID`, as Netlify's is (ADR 0006). It's public, and empty until the app is registered: signing in then fails without asking GitHub anything. The app needs expiring user tokens turned on, or GitHub gives no refresh token and signing in fails.
- GitHub ends both tokens of a pair as it gives the next. So one refresh serves everyone who asks at once, and the new pair is kept before it's used. A refresh GitHub refuses deletes the entry.
- _Turn off_ deletes every entry of the assistant's (`assistant/…`), one that only a newer version knows included. Versions released before 6.37b delete only the entries they know.
- Signing out deletes the entry. The permission itself is removed on GitHub's site, which the app links to, as doing it from the app would need a client secret.

### 5. What the runtime is trusted with, and what it isn't

**It's trusted with:**

- what a reply sends: the person's message, the last ten turns, and what our tools return about the site;
- the access token, while it runs;
- running as the person, as any program they start does. It isn't in a sandbox: the operating system doesn't keep it from files or the network. The layers above keep the **model** from them, not the program. We rely on GitHub for the program, whose files on macOS carry GitHub's own signature.

**It isn't trusted with:**

- changing the site: only our tools do, through the same commands, checks, undo and review as any other provider's;
- the refresh token, keys for other providers, or the site's file, none of which it's given;
- keeping to our tools and text, which is checked on every reply.

**What we can't rule out:**

- Once signed in, the runtime can change what it writes on GitHub's word, without a new version of the app. Layer 3 stops the reply when it does.
- Nothing here can see what GitHub adds on its own servers after the request has left the computer.

## Consequences

- **The signed-in check comes before anyone sees it.** Which addresses the runtime contacts once signed in, and whether its request to GitHub's own service is ours alone, need a sign-in to answer. The product owner does that check at the end of 6.37b. If text or tools that aren't ours are in it, Copilot isn't turned on.
- **The app grows,** as measured on 25 Dec 2026: the Windows installer from 139 to 210 MB, the Mac's ZIP from 136 to 238 MB, and by 245 MB (Windows) or 272 MB (Mac) once installed.
- **Its licence isn't MIT,** though npm says so: the runtime is under the GitHub Copilot CLI License. It needs a reviewed exception, its text in the notices, and to be shipped unmodified (6.37e).
- **A change to a reply's rules is made once,** in `reply-rules.ts`, and tested there without a model.
- **A settings file from a newer version keeps its choices.** An older version that meets a provider it doesn't know turns the assistant off and asks for another, and leaves the rest of the file as it was, rather than starting it again.
