# 0021. AI apps reach Webforge over loopback HTTP, and Claude Desktop through a bundled extension

- Status: Accepted (2026-11-01; decisions 3 and 5 confirmed by the product owner). **Amended 2026-12-19** ([below](#amendment-2026-12-19-no-key-aia-19), AIA-19): decisions 2 and 3 no longer use a key, and 4, 5 and 6 change with them
- Date: 2026-11-01
- Related: 4.9 (#171), [#2653](https://github.com/nexustech/webforge/issues/2653) (the amendment), [#2654](https://github.com/nexustech/webforge/issues/2654) (safeguards left for later), spec/04 Q9, [spec/01 §9](../../spec/01-architecture.md#9-security--privacy) (AI apps), [security review](../reviews/2026-10-30-security-review.md) (S18–S21 and the 4.9 requirements), F-AI-1, GA5, [ADR 0015](0015-preview-server.md) (the other loopback listener)

## Context

4.9 lets AI apps on this computer use the 4.8 commands through the Model Context Protocol (MCP). Q9 asks how they reach the server in main:

- **Loopback Streamable HTTP with a per-app token.** This was the plan's provisional answer, if the main AI desktop apps can connect to it.
- **A small bundled stdio bridge.** Electron's `RunAsNode` fuse is off (spec/01 §3), so the Webforge binary can't be that bridge.

What the AI apps can connect to, as of 1 Nov 2026:

- **Claude Desktop and ChatGPT's custom connectors (remote MCP) connect from the vendor's cloud,** not from this computer. A server on `127.0.0.1` is out of their reach, and opening Webforge to the internet is out of the question.
- **Claude Desktop starts local servers itself, over stdio.** They are added in its config file or as a _desktop extension_:
  - an `.mcpb` file holding a manifest and the server's code;
  - a `node` server runs on the Node.js that Claude Desktop ships, so the person needn't install it;
  - a setting the manifest marks `sensitive` is masked when entered and stored securely by Claude Desktop, and reaches the server in an environment variable.
- **ChatGPT's desktop app can't start a local server,** except through Codex, which is a developer tool. Its custom connectors are remote only.
- **Developer tools on this computer** (Claude Code, Cursor, VS Code) connect to a Streamable HTTP URL on `127.0.0.1`, with an `Authorization: Bearer` header from their config.

So no single transport reaches both kinds of app. Loopback HTTP reaches only the developer tools, and stdio reaches Claude Desktop only through a bridge that Claude Desktop runs.

**The threat that comes with a remembered port: squatting.** Loopback is shared by every process on the computer, including those in another person's session on it. While Webforge isn't listening, any of them can bind the port. A client that connects then talks to the squatter, which can do two things:

- **take the key**, sent in `Authorization` with the client's first request;
- **answer as Webforge**, with tool descriptions of its own that carry instructions into the person's AI app, whose other tools may reach their files or accounts.

The server's checks (decision 1) protect Webforge from its callers. Nothing in them protects the callers from a server that isn't Webforge.

## Decision

1. **One server: MCP over Streamable HTTP, in main, on loopback.** It uses the official TypeScript SDK (MIT), with its logging off. Each MCP session is one connection: an app's `initialize` starts it.
   - **It binds the literal `127.0.0.1`,** never `localhost` or `0.0.0.0`, whenever _AI apps_ is on in Preferences and Webforge is running, so its port is never left free for the length of a session. While no site is open, every tool answers "no site open" and nothing else. With the preference off, nothing listens.
   - **The port is drawn at random from the ephemeral range** the first time _AI apps_ is turned on, and remembered. The apps' configs hold the address, so a new port each start would cut every app off. Only when that port is taken is a new one drawn: Preferences → _AI apps_ then says each app has to be added again.
   - **Every request is checked before the SDK sees it:**
     - one with an `Origin` header is refused, since a browser page is never a client;
     - `Host` must be exactly `127.0.0.1:<port>`;
     - the key travels only in `Authorization: Bearer`, never in the URL;
     - the body is capped.
2. _Amended 2026-12-19: there is no key ([amendment](#amendment-2026-12-19-no-key-aia-19))._ **Each paired app has its own key, which is the pairing.** Standard MCP clients can only send a header from their config. They can't exchange a short code for a token. So what the person pastes into the app is the app's key itself:
   - **The key** is 256 random bits, shown once by _Add AI app_ with a copy button and never shown again.
   - **Webforge keeps only its SHA-256,** in the OS keychain through 4.4a's credential store, and compares hashes in constant time.
   - **A key not used within 5 minutes is revoked,** so a key left on the clipboard or a screen doesn't stay valid. Its first use completes the pairing, and the dialog shows _Connected_.
   - **The app's name comes from the pairing dialog,** where the person picks or types it, cleaned. Never from the app's own `clientInfo`.
   - **Removing an app deletes its hash,** and its sessions end.
   - **Failed attempts back off,** doubling after the third in a minute. A 256-bit key can't be guessed, but the back-off stops a local process from hammering the server.
3. _Amended 2026-12-19: the extension has no key, and the proof stays ([amendment](#amendment-2026-12-19-no-key-aia-19))._ **Claude Desktop connects through a Webforge desktop extension.** The person pastes the key into its `sensitive` setting rather than installing it in one click with the key written into the file (product owner, 1 Nov 2026). It is a small relay, `webforge-bridge`, bundled with esbuild into one file in the app's resources.
   - It takes MCP over stdio from Claude Desktop and sends each message on to the server, with the key in the header. Nothing else: it holds no state and logs nothing.
   - **It checks that it is talking to Webforge before it sends the key.** Each pairing has a second random value, the _server proof_, which Webforge keeps in the keychain beside the key's hash:
     - the bridge opens each connection with a fresh nonce, sent in a request that carries no key;
     - the server answers with HMAC-SHA256 of the nonce under the proof;
     - the bridge compares that in constant time. If it doesn't match, it sends nothing more and tells Claude that Webforge isn't answering at its address.

     So a squatter gets neither the key nor a chance to describe tools. The proof is no use to a caller of the server, which still needs the key.

     As built (4.9, part 4): the challenge is `POST /mcp/proof` with the app's id and the nonce, and the HMAC covers the address too (`127.0.0.1:<port>`), so a squatter on Webforge's old port can't pass the challenge on to Webforge at a new one. An unknown app's challenge is answered under a decoy proof. The bridge checks each TCP connection it opens, and sends the key only on the connection it checked: if Webforge quits mid-session and another program takes the port, the next message goes nowhere until that check passes.
   - _Add AI app_ → _Claude Desktop_ writes an `.mcpb` for that pairing. It holds the bridge and a manifest with the address, the app's name and the server proof. The proof isn't the key: it lets the bridge recognise the server, and grants nothing on it. The file sits in the person's own profile, with the rest of Claude's extensions, out of another account's reach. Webforge then opens the file, and Claude Desktop shows its install dialog.
   - **The proof is only as secret as the profile folder** (second security review, S29, #794). A program running as the same person could read it from the `.mcpb` (or from Claude Desktop's copy of the extension) and, with the port from `ai-apps.json`, answer the bridge's challenge while Webforge is closed. So Webforge deletes the `.mcpb` ten minutes after writing it, and any left over as it starts. Claude Desktop's installed copy stays, as it must for the bridge to run. Against a program running as the same person, the OS keychain's per-app access on macOS is the real line, and that program could do more harm than this anyway.
   - **When the remembered port is taken** and Webforge moves to another (S27, #794), it can't know whether the program on the old port was sent keys. The apps that connect directly (4, below) may have been, so their keys are revoked and the apps removed. Claude Desktop's bridge sent its key to nothing it hadn't checked, so it stays paired, though its extension needs the new address. The move is kept in `ai-apps.json` and announced as Webforge starts until the person opens AI apps.
   - The key is the extension's one `sensitive` setting. The person pastes it there, and Claude Desktop stores it securely. The key is never written into the file, which would leave it in plain text in Downloads and in Claude's extensions folder.
   - It runs on Claude Desktop's own Node.js, so `RunAsNode` stays off and Webforge ships no Node binary.
4. **The developer tools connect directly.** _Add AI app_ → _Another app_ shows the URL and the header, ready to paste into Claude Code, Cursor or VS Code.
   - **They can't check the server,** so the risk remains, and the dialog and the help page name it: a developer tool sends its key to whatever answers at that address. While Webforge isn't running, another program on the computer could be answering.
   - The help page tells the person to turn that tool's Webforge server off while Webforge is closed. A tool that can run a stdio command can use the bridge instead, which does check.
   - **Claude Code and VS Code get a setup of their own** (5.13, AIA-13, 13 Nov 2026). Each pairs as _Another app_ does, directly, and neither puts the key in what it gives the person:
     - **VS Code:** a `vscode:mcp/install` link, opened by main. Its server entry declares a password input that the `Authorization` header names, so VS Code asks for the key and keeps it in its secret storage.
     - **Claude Code:** a `claude mcp add --scope user` command whose header names `${WEBFORGE_KEY}`. Claude Code expands the variable as it connects.
     - **Neither can run the bridge.** VS Code runs a stdio server's command from the PATH and provides no Node.js. Claude Code's native install is a binary that doesn't run Node.js. And the bridge itself is only in the `.mcpb`, deleted after ten minutes (S29).
5. **ChatGPT isn't supported at first** (product owner, 1 Nov 2026). Its desktop app can't reach a server on this computer, short of a tunnel to OpenAI, which would send the site's content through OpenAI's servers, or Codex. The help page says so. When ChatGPT can start local servers, the bridge in 3 should serve it too.
6. **Each request goes through what the security review asks for:**
   - **Checks:** main validates every request against the `ai` contract (S21);
   - **Limits:**
     - before a key is checked (S28, #794): at most 16 challenges in flight (503 beyond), at most 16 wrong keys' answers held back at once (the rest answered at once, so a right key is never refused), at most 64 connections, and headers and body within 10 s and 30 s; the apps file is read once and kept in memory;
     - one command in flight per app;
     - a rate limit per app;
     - a back-off after the person declines a D7 question, so an app can't wear them down;
   - **A safety version:** an automatic version "Before ‹app›'s changes" at each session's first change (S20);
   - **Untrusted text:** tool descriptions say that site text is untrusted data, and values travel in labelled fields, never in descriptions;
   - **Confirmations:** sensitive fields (S18) and _Add page_ wait for D7 confirmation;
   - **Open Preview** takes no URL, path or host, and never starts the phone preview;
   - **Run Site Check** results and every error use ids and titles only;
   - **No content in logs:** a tool call is logged with its name and the app's id, never its content. A test plants a marker string in a call, and finds it in no log or crash report.

## Consequences

- **What a person can connect:** Claude Desktop, in two steps (open the file, paste the key), and developer tools, by pasting the URL and the header. ChatGPT waits for OpenAI. The help page covers the first two.
- **Two pieces to build in 4.9:** the server in main, and the bridge with the `.mcpb` it goes in. The bridge needs tests of its own, with a stdio client through the bridge to a test server:
  - it sends the header, and a wrong key is refused;
  - against a server that doesn't know the proof, it sends no key and no message after the challenge.

  The `.mcpb` also needs to pass the MCPB CLI's validation.
- **Not reachable from another computer:** it binds `127.0.0.1` only. A test connects through the machine's other addresses and is refused.
- **The remembered port** is a second loopback port beside the preview server's (ADR 0015). The preview server keeps drawing a new one each time.
- **Changes made to #171's acceptance criteria** (agreed 1 Nov 2026):
  - "Binds the literal `127.0.0.1` on an ephemeral port" becomes "on a port from the ephemeral range, drawn once and remembered, listening whenever _AI apps_ is on and Webforge runs (answering 'no site open' while none is), and the bridge checks the server's proof before it sends the key".
  - "Pairing codes are single-use, expire after about 5 minutes and lock after a few failures" becomes "A key is shown once, is revoked unless used within 5 minutes, and failed attempts back off".
  - "Help page: how to connect Claude and ChatGPT desktop apps" becomes "Claude Desktop and developer tools; ChatGPT once it can reach local servers".
  - New: "Claude Desktop connects through a Webforge `.mcpb` desktop extension; the key is its sensitive setting, never in the file".
- **Not chosen:**
  - **A stdio bridge for every app,** started by the app: it needs a Node.js on the computer, or a Node binary shipped and signed with Webforge, since our own binary can't run scripts. Its path would also change with each install or update.
  - **A new port each start:** every app's config would go stale at each restart.
  - **A tunnel or a public endpoint for ChatGPT:** the site's content would go through someone else's servers, against spec/01 §9 ("Webforge itself sends nothing").
- **Revisit** when Claude Desktop or ChatGPT can connect to a loopback HTTP server themselves, or when MCP standardises local pairing.

## Amendment, 2026-12-19: no key (AIA-19)

**Why.** In trial 5.63 (#2177) the product owner couldn't tell whether the pasted key had gone in, and Claude Desktop was refused twice (#2651):

- The key went into a hidden prompt, so an empty or wrong paste couldn't be seen.
- The pairing's unused key was revoked after 5 minutes.
- From then on, the bridge's challenge was answered under the decoy proof, and the bridge blamed another program.

The product owner decided (19 Dec 2026, [#2653](https://github.com/nexustech/webforge/issues/2653)): "allow any LLM to connect without a key as long as its running on the local machine and to reject remote connections to the mcp server for webforge", and then "loopback only we can investigate the other safeguards later".

**What changes:**

- **Decision 2: no key.** A pairing is the name the person gave the app, its kind and, for Claude Desktop, its server proof. No request needs an `Authorization` header; one that sends it is served the same, so an app set up before this change can still connect (see _Upgrade_ for which ones keep working).
  - Gone: the key, its hash in the keychain, the 5-minute revocation of an unused key, and the back-off after wrong keys.
  - **A pairing never lapses.** It counts as connected from its app's first request. One never installed stays in the list until the person removes it.
- **What names an app,** now that no key does:
  - **Claude Desktop's bridge:** by the challenge answered on the same connection. The bridge already checks each TCP connection before it sends anything on it, so the server names that connection's requests by the app it answered for. This names bridges installed before the change too.
  - **An app set up by _Add AI app_ that connects directly:** by the app's id in its address, `http://127.0.0.1:<port>/mcp/<id>`. The id isn't a key: a request that leaves it out is served too, as the next point says.
  - **Anything else:** a request to `/mcp` with no checked challenge is served, as _Unlisted AI app_, with one id of its own. Its changes are named so in Undo History, and the title bar's indicator lists it while it is connected. It shares one set of limits with every other unlisted caller, and it asks where D7 asks: _Work without asking_ is set per listed app, so it can't be given any. A program that uses a listed app's id instead takes that app's standing (see the accepted risk below).
  - An app's own `clientInfo` still names nothing. A name in the list says how the app was added, not that the server checked it.
  - **An id Webforge doesn't have is answered "not paired",** at `/mcp/<id>` and at the challenge, in place of the decoy. An id isn't a secret (it is in the app's config, and in the `.mcpb`), so the decoy, which hid which ids exist, protected nothing. A bridge built with this change then says to add the app again; one installed before it says something else is answering (see _Upgrade_). A squatter could send the same answer, but only to make the bridge send nothing.
  - **Removing an app** ends its sessions. Its address and its bridge's checked connections get "not paired" from then on. This doesn't stop a program that uses `/mcp` alone.
- **Decision 3: the extension has no `sensitive` setting,** and the bridge sends no key. Installing it is one step, with nothing to paste. Everything that protects the bridge from a squatter stays:
  - the server proof in the manifest;
  - the per-connection check;
  - the address in the HMAC;
  - the `.mcpb` deleted after ten minutes (S29).
- **Decision 4: the developer tools get an address,** with no header: Claude Code's command, VS Code's link and _Another app_. They still can't check who answers. A squatter now gets the app's id, which grants that app's name, limits and _Work without asking_ (see the accepted risk below), and the chance to answer the tool while Webforge is closed. The help page still tells the person to turn the server off in the tool while Webforge is closed.
- **When the port moves** (S27), the apps that connect directly are still removed, now because their address is stale: they must be added again either way. No key can have gone to the old port's program.
- **Decision 5: ChatGPT.** Its desktop app can add a local MCP server by command or by address, through its Codex host (learn.chatgpt.com/docs/extend/mcp, read 19 Dec 2026). The page covers this under connecting Codex, and doesn't say ordinary chats can use it. The help page gives _Another app_'s address for it, with that limit. A ChatGPT choice in _Add AI app_ waits for [#2656](https://github.com/nexustech/webforge/issues/2656).
- **Decision 6's limits before a key is checked** (S28) lose their part about wrong keys. These stay:
  - the 16 challenges in flight;
  - the 64 connections;
  - the header and body timeouts;
  - one command in flight per app;
  - the rate limit;
  - the back-off after a declined D7 question.

  These no longer bound a single caller. One program can use several listed apps' ids, and so their limits. Every unlisted caller shares one set, an app paired directly before this change included, so a hostile program can use it up or trip its back-off and hold up the person's own unlisted app. The caps on challenges, connections and time are the only bounds across all callers.
- **What stays as it was:**
  - the literal `127.0.0.1` bind;
  - the refusal of any request with an `Origin` header;
  - `Host` exactly `127.0.0.1:<port>`;
  - the body cap;
  - everything in decision 6 but the key.

**The risk the product owner accepted** (#2653): loopback is shared by every account on the computer. A program in another person's account on the same PC, or a program running as the person without their knowledge, can now read and change their sites through Webforge, with nothing to paste. While it is connected, and only then, the title bar shows it as _Unlisted AI app_: the product owner chose that on 19 Dec 2026 ("Yes, show it", #2653). A same-account check and a first-time Allow prompt would narrow this; they're left for later (#2654).

**A listed app's id grants that app's standing.** A program that learns a listed app's id takes its name, its limits and its _Work without asking_. It can learn the id from that app's config or the `.mcpb` in the same account, or by answering while Webforge is closed, when a developer tool sends it `/mcp/<id>`. Its changes then go through without the D7 question, under that app's name, and the title bar shows that app. The product owner accepted this too (19 Dec 2026, #2653): "Keep it, accept risk", because "We have undo history so this is not that big an issue". Undo History labels every AI change with the app's name, and each can be undone. _Work without asking_ is a checkbox for each app and site, on until the person unticks it, across closing the site and restarting Webforge (UA-9, #2659): no time limit narrows what such a program can do once a listed app's box is ticked. Where visitors' money or details go still asks (S18).

This departs from MCP's guidance by the product owner's choice. The specification's [Security Best Practices](https://modelcontextprotocol.io/specification/2026-07-28/basic/security_best_practices#local-mcp-server-compromise) (2026-07-28), under _Local MCP Server Compromise_, says local servers "SHOULD implement measures to prevent unauthorized usage from malicious processes". For HTTP, it lists requiring an authorization token, or Unix sockets or other IPC with restricted access. Webforge's server, on loopback HTTP with no token, does neither. The security review records the risk as S45 ([2026-12-19](../reviews/2026-12-19-ai-apps-without-a-key.md)).

**Upgrade.** As the server starts, each stored secret that still holds a key's hash is rewritten as the proof alone, for Claude Desktop, or deleted, for an app that connects directly. An entry that can't be read or rewritten is left for the next start, and never stops the server starting.

- An app that connects directly and was paired before the change still sends to `/mcp`, so it's served as _Unlisted AI app_. Its row in AI apps says so, and shows its own address to set it up with (#2665). Once it connects at that address, which only its row and its setup show, it is no longer marked, and its row says whether it's connected.
- A Claude Desktop extension installed before the change keeps working only if its pairing is still listed and its _Key_ setting held a well-formed key. Its bridge sends that key, which the server ignores, and is named by its checked connection.
- Any other old extension has to be installed again from a new pairing. An old bridge whose _Key_ setting was empty or malformed says Webforge didn't take the key, before it sends anything: the trial's case. One whose pairing is no longer listed takes "not paired" for another program answering. Only a bridge built with this change says to add the app again.
- A new pairing's extension, whose version is newer, replaces the old one in Claude Desktop.

**Not chosen, for now:** a same-account check, a first-time Allow, a pipe or Unix socket, and MCP's OAuth. Each is in #2654, for the product owner to choose from later.
