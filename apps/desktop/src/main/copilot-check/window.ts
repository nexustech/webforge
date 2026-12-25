// THE CHECK (#2865): never merges. The check's one plain window: no preload, no permissions, its
// buttons read by where they'd go.
import { BrowserWindow } from "electron";

export type View = {
  readonly title: string;
  readonly text: readonly string[];
  readonly code?: string;
  readonly record?: string;
  readonly buttons?: readonly { readonly id: string; readonly label: string }[];
};

const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Webforge Copilot check</title>
<style>body{font:16px/1.5 system-ui;margin:32px;color:#1b1b1f;background:#fff}h1{font-size:22px}
#code{font:700 34px/1.4 Consolas,monospace;letter-spacing:3px}#code:empty,#record:empty{display:none}
#record{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.45 Consolas,monospace;border:1px solid #888;padding:12px;height:46vh;overflow:auto}
a{display:inline-block;margin:0 12px 12px 0;padding:8px 18px;border-radius:6px;background:#1f4fd1;color:#fff;text-decoration:none}</style>
<h1 id="title"></h1><div id="text"></div><p id="code"></p><div id="buttons"></div><div id="record" tabindex="0"></div></html>`;

const BUTTONS = "https://check.invalid/";

export async function openWindow(pressed: (id: string) => void) {
  const window = new BrowserWindow({
    width: 860,
    height: 760,
    title: "Webforge Copilot check",
    autoHideMenuBar: true,
    webPreferences: {
      partition: "check",
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      devTools: false,
    },
  });
  window.removeMenu();
  const { webContents } = window;
  webContents.session.setPermissionRequestHandler((_contents, _permission, answer) =>
    answer(false),
  );
  webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  webContents.on("will-navigate", (event) => {
    event.preventDefault();
    if (event.url.startsWith(BUTTONS)) pressed(event.url.slice(BUTTONS.length));
  });
  await window.loadURL(`data:text/html;base64,${Buffer.from(PAGE).toString("base64")}`);
  return {
    window,
    show: (view: View) => {
      if (window.isDestroyed()) return;
      void webContents
        .executeJavaScript(`(() => {
          const view = ${JSON.stringify(view)};
          const at = (id) => document.getElementById(id);
          at("title").textContent = view.title;
          at("text").replaceChildren(...view.text.map((line) => Object.assign(document.createElement("p"), { textContent: line })));
          at("code").textContent = view.code ?? "";
          at("record").textContent = view.record ?? "";
          at("buttons").replaceChildren(...(view.buttons ?? []).map(({ id, label }) => Object.assign(document.createElement("a"), { id, href: "${BUTTONS}" + id, textContent: label })));
        })()`)
        .catch(() => undefined);
    },
  };
}
