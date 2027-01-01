/** AI apps (`apps/desktop/src/renderer/ai-apps/`, F-AI-1, 4.9): pairing them and seeing them. */
export const aiApps = {
  "aiApps.command": "AI Apps…",
  "aiApps.title": "AI Apps",
  "aiApps.description":
    "Let AI apps on this computer, such as Claude, work on the site you have open. Each change they make is a step in Undo History, named after the app.",
  // Where what an app reads goes (#1747, UR-7, UI rules §9.2), as the assistant says of itself:
  // true of the AI Apps connection alone, which stays on this computer.
  "aiApps.sent":
    "An app you add reads your site's content, and the code of sections and elements made for your site, to work on it, and may send what it reads to the company that makes it. It can't read Custom Code. What it reads goes from {appName} to the app on this computer, not to the makers of {appName}.",
  "aiApps.people":
    "If your site holds other people's details, such as names in testimonials, staff or contact details, an app may read them. Only add an app you trust with your site.",
  "aiApps.enabled": "Let AI apps connect",
  "aiApps.enabledHint":
    "When off, nothing can connect. When on, {appName} listens on this computer only.",
  // What anyone on the computer can do while it's on (AIA-19, UI rules §9.2): no key is asked for.
  "aiApps.anyProgram":
    "While this is on, any program on this computer can read and change the site you have open, without being added here. While one is connected, the title bar shows it as Unlisted AI app, and {appName} asks you before each of its changes.",
  // Under Let AI apps connect while it's on (#1624): where apps reach it, to copy.
  "aiApps.address": "Address for AI apps",
  // What it's still for once each added app's row shows its own address (#2665).
  "aiApps.address.hint":
    "An app set up at this address without being added connects as Unlisted AI app, and {appName} asks you before each of its changes. An app you've added has its own address, in its row below: use that one. Claude Desktop uses its extension instead.",
  // The button beside the address under the switch, apart from an added app's own (#2653).
  "aiApps.address.copy": "Copy the address",
  // The name of the button beside an added app's own address in its row (#2665), which shows
  // aiApps.added.copyAddress: named with its app, as each row has one (UI rules §8.3).
  "aiApps.row.copyAddress": "Copy this app's address: {name}",
  // On, but with no address: the port couldn't be had (#1624).
  "aiApps.notListening":
    "{appName} couldn't start listening for AI apps, so nothing can connect. Turn “Let AI apps connect” off, then on again.",
  "aiApps.moved":
    "{appName}'s address for AI apps has changed, as another program was using the old one: an app set up with the old address needs the new one. Apps other than Claude Desktop were removed: add them again. Remove Claude Desktop and add it again too, then install its new extension.",
  // At start, until AI apps has been opened (S27, #794).
  "aiApps.movedToast":
    "{appName}'s address for AI apps has changed. Open AI apps to connect your apps again.",
  // The list of apps can't be read (#3165), which trying again wouldn't mend: at start, until AI
  // apps has been opened, and there.
  "aiApps.lostToast": "Your AI apps couldn't be read, so they need connecting again.",
  "aiApps.lost":
    "Your AI apps couldn't be read, so they need connecting again. Turn on “Let AI apps connect”, then add each one.",
  "aiApps.none": "No AI apps yet. Add one to let it work on your site.",
  // The same while Let AI apps connect is off, when Add AI App… can't be used: the step that works.
  "aiApps.none.off": "No AI apps yet. Turn on “Let AI apps connect”, then add one.",
  "aiApps.list": "Your AI apps",
  "aiApps.status.connected": "Connected",
  "aiApps.status.idle": "Not connected",
  "aiApps.status.waiting": "Not connected yet",
  // An app added with a key before AIA-19 (#2653): it connects as Unlisted AI app until it's set
  // up with its own address, in its row while AI apps listens (#2665).
  "aiApps.status.addedWithKey":
    "Added before this version: set it up with its own address to see when it connects",
  // Whatever reaches {appName} without a listed app's address or extension (AIA-19).
  "aiApps.unlisted": "Unlisted AI app",
  // What an app Webforge doesn't have is told, which its app may show (#2651).
  "aiApps.notPaired":
    "{appName} doesn't have this app in AI apps: it was removed. In {appName}, open AI apps and add it again.",
  "aiApps.remove": "Remove “{name}”…",
  "aiApps.removeTitle": "Remove “{name}”?",
  "aiApps.removeDescription":
    "{appName} stops answering “{name}” at once. To use it again, add it again.",
  "aiApps.removeConfirm": "Remove",
  "aiApps.add": "Add AI App…",
  // Why Add AI App is off, while it is (#1451).
  "aiApps.add.off": "AI apps can't connect: turn on “Let AI apps connect” first.",
  "aiApps.add.which": "Which app?",
  "aiApps.client.claude.label": "Claude Desktop",
  "aiApps.client.claude.hint":
    "{appName} makes an extension for Claude Desktop to install, which checks it's {appName} it talks to.",
  // Named plainly, with no logos (5.13, AIA-13).
  "aiApps.client.claudeCode.label": "Claude Code",
  "aiApps.client.claudeCode.hint": "{appName} gives you a command that adds it to Claude Code.",
  "aiApps.client.vscode.label": "VS Code (GitHub Copilot)",
  "aiApps.client.vscode.name": "VS Code",
  "aiApps.client.vscode.hint": "{appName} opens VS Code to add it, for GitHub Copilot to use.",
  "aiApps.client.other.label": "Another app",
  "aiApps.client.other.hint":
    "An app that connects to an MCP server at an address, such as Cursor.",
  "aiApps.add.name": "Name",
  "aiApps.add.nameHint":
    "What you call it, such as Claude Desktop. Its changes are named after it.",
  "aiApps.add.shared": "The app will read and change the sites you open in {appName}.",
  "aiApps.add.confirm": "Add",
  // Why Add is off while the app is being added (#3162).
  "aiApps.add.adding": "Adding the app: wait a moment.",
  "aiApps.add.failed.name-empty": "Give the app a name.",
  "aiApps.add.failed.name-taken": "Another AI app has that name. Give this one another.",
  "aiApps.add.failed.off": "AI apps can't connect: turn on “Let AI apps connect” first.",
  "aiApps.add.failed.failed":
    "{appName} couldn't use your system's keyring, so the app wasn't added. Unlock it (Keychain on a Mac; GNOME Keyring or KWallet on Linux), then add the app again.",
  "aiApps.added.title": "“{name}” is added",
  "aiApps.added.address": "Address",
  "aiApps.added.copyAddress": "Copy this app's address",
  "aiApps.added.copied": "Copied",
  "aiApps.added.how":
    "In the app's settings for MCP servers, add one at this address. It's this app's own: {appName} names the app's changes by it.",
  "aiApps.added.risk":
    "While {appName} is closed, another program on this computer could answer at this address and read what the app sends. Turn this server off in the app while {appName} is closed.",
  "aiApps.added.done": "Done",
  // Why an app's Install is off while it's being installed (#3162).
  "aiApps.added.installing": "Opening the app: wait a moment.",
  // While the dialog shows a new app (#1245): waiting for it, then connected.
  // names: the AI app doing it (T7)
  "aiApps.shown.waiting": "Waiting for {name} to connect.",
  // names: the AI app doing it (T7)
  "aiApps.shown.connected": "{name} is connected.",
  // Connected before, not now.
  // names: the AI app doing it (T7)
  "aiApps.shown.claimed": "{name} has connected.",
  "aiApps.client.claude.steps": "To connect Claude Desktop",
  "aiApps.client.claude.step1":
    "Choose Install in Claude Desktop. Claude Desktop opens the extension.",
  "aiApps.client.claude.step2": "In Claude Desktop, install the extension.",
  "aiApps.client.claude.install": "Install in Claude Desktop",
  "aiApps.client.claude.opened": "Claude Desktop is opening the extension. Install it there.",
  "aiApps.client.claude.shown":
    "Nothing opened the extension. If Claude Desktop is installed, open the file shown in its folder with it.",
  "aiApps.client.claude.failed": "{appName} couldn't make the extension. Try again.",
  // The app's removed, so it's in quotes (T7).
  "aiApps.client.claude.unknown":
    "“{name}” isn't in AI apps any more. Add it again, then install its new extension.",
  "aiApps.client.claudeCode.steps": "To connect Claude Code",
  // Two steps, the first with what it copies (#1245).
  "aiApps.client.claudeCode.step1":
    "Add {appName} to Claude Code: run this command in a terminal. It adds {appName} for all your projects.",
  "aiApps.client.claudeCode.step2":
    "Start Claude Code. In Claude Code, /mcp lists webforge once it's connected.",
  "aiApps.client.claudeCode.copyCommand": "Copy the add command",
  "aiApps.client.vscode.steps": "To connect VS Code",
  "aiApps.client.vscode.step1":
    "Choose Install in VS Code. VS Code shows {appName}'s server: install it there.",
  "aiApps.client.vscode.step2": "In VS Code, start the server, for GitHub Copilot to use.",
  "aiApps.client.vscode.install": "Install in VS Code",
  "aiApps.client.vscode.opened": "VS Code is opening {appName}'s server. Install it there.",
  "aiApps.client.vscode.failed":
    "VS Code didn't open. If it isn't installed, install it, then choose Install in VS Code again.",
  // The app's removed, so it's in quotes (T7).
  "aiApps.client.vscode.unknown": "“{name}” isn't in AI apps any more. Add it again.",
  "aiApps.extension.description": "Lets Claude work on the site you have open in {appName}.",
  "aiApps.bridge.unreachable":
    "{appName} isn't answering. Open {appName}, and in AI apps turn on “Let AI apps connect”. If AI apps says its address has changed, add Claude Desktop again there, and install its new extension.",
  "aiApps.bridge.notWebforge":
    "{appName} didn't answer as it should, so nothing was sent. Another program may be answering at {appName}'s address: open {appName}, then try again.",
  "aiApps.bridge.notPaired":
    "{appName} doesn't have this Claude Desktop in AI apps: it was removed. In {appName}'s AI apps, add Claude Desktop again, and install its new extension.",
  "aiApps.bridge.failed": "{appName} couldn't answer. Try again.",
  // What the tools answer an AI app when the window can't, which the app may show (#1004).
  "aiApps.answer.noSite": "No site is open in {appName}.",
  "aiApps.answer.reloaded":
    "{appName} reloaded the site before it answered: ask again once it has.",
  "aiApps.answer.noAnswer": "{appName} didn't answer in time: try again.",
  // A question still waiting when its site closed or the window went (5.34): no refusal.
  "aiApps.answer.siteClosed":
    "The site closed in {appName} before the person answered, so nothing changed.",
  // Said with each progress report while a request waits, which the app may show (5.34).
  "aiApps.answer.stillWaiting": "Still waiting for {appName}: it may be asking the person.",
  "aiApps.answer.tooMany":
    "{appName} is still answering earlier requests: wait for their answers, then ask again.",
  // A change whose question the person hasn't answered yet (#1364): the app asks about it later.
  "aiApps.answer.waiting":
    "The person hasn't answered {appName}'s question about this change yet. Ask changeStatus with this changeId in a while, rather than sending the change again.",
  "aiApps.answer.sentAgain":
    "This change is already waiting for the person's answer in {appName}, so it won't be made twice. Ask changeStatus with this changeId in a while.",
  "aiApps.answer.anotherWaits":
    "Your last change is still waiting for the person's answer in {appName}: ask changeStatus with its changeId, and send this one once they've answered.",
  "aiApps.answer.noChange":
    "{appName} has no change of yours by that changeId: its outcome was given over half an hour ago, or {appName} was closed.",
  "aiApps.cancel": "Cancel",
  "aiApps.indicator": "Connected AI apps: {names}. Open AI apps.",
  // Whether an app works without asking on the open site, until it's unticked (UA-9), in AI apps.
  "aiApps.unasked.label": "Work without asking on this site",
  "aiApps.unasked.for": "Work without asking on this site: {name}",
  "aiApps.unasked.failed":
    "{appName} couldn't save whether “{name}” works without asking, so nothing changed. Try again.",
  // An app working without asking on the open site (5.35, UA-2), in the title bar.
  "aiApps.indicatorUnasked": "Working without asking: {names}. Open AI apps.",
  "aiApps.reading": "Reading your AI apps…",
  // In place of the dialog's switch and list, beside Try Again (#3162).
  "aiApps.unread": "{appName} couldn't read your AI apps.",
  "aiApps.failed": "{appName} couldn't reach AI apps. Try again.",
} as const;
