// `pnpm scaffold ipc-domain` (#1985): an IPC contract, its preload API and main's handler,
// registered, and its channel listed as the open site's or the app's. Imported as
// `@webforge/tools/scaffold/ipc-domain`.

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Names } from "@webforge/tools/lib/names";
import { addEntry, addImport, insertBefore } from "@webforge/tools/lib/text-edits";
import type { Plan } from "@webforge/tools/scaffold/plan";

/**
 * Whether an IPC domain's calls read or change the open site (R6, #663): the site's name the
 * opening first, and main refuses one for a site a hand-off has replaced; the app's say why they
 * needn't, as `ipc-sessions.test.ts` lists every channel.
 */
export type IpcReach = { readonly site: true } | { readonly site: false; readonly reason: string };

const SESSIONS_TEST = "apps/desktop/src/shared/ipc-sessions.test.ts";

/** The sessions test with `channel` listed as the open site's, or as the app's for `reason`. */
function listChannel(text: string, channel: string, reach: IpcReach): string {
  return reach.site
    ? addEntry(text, "const SITE_CHANNELS = [", "] as const;", `${JSON.stringify(channel)},`)
    : addEntry(
        text,
        "const OTHER_CHANNELS: Readonly<Record<string, string>> = {",
        "\n};",
        `${JSON.stringify(channel)}: ${JSON.stringify(reach.reason)},`,
      );
}

/** `pnpm scaffold ipc-domain`: a contract, its preload API and main's handler, registered. */
export function ipcDomainPlanFor(root: string, names: Names, reach: IpcReach | undefined): Plan {
  const { pascal, camel: domain } = names;
  if (domain !== names.file)
    throw new Error(`An IPC domain's name is one word (Calendar), not ${pascal}`);
  if (reach === undefined || (!reach.site && reach.reason.trim() === "")) {
    throw new Error(
      'Say whether its calls read or change the open site: --site, or --app "<why they needn\'t>"',
    );
  }
  const shared = "apps/desktop/src/shared";
  const contract = `${shared}/ipc/${domain}.ts`;
  if (existsSync(join(root, contract)))
    throw new Error(`${contract} exists already: pick another name`);
  const call = `${domain}Status`;
  const channel = `${domain}:status`;
  const handlers = `register${pascal}Handlers`;
  const { site } = reach;
  return {
    files: {
      [contract]: [
        'import { z } from "zod";',
        ...(site ? ['import { sessionIdSchema } from "./project.js";'] : []),
        "",
        `/** Whether the ${domain} domain is ready: say what the renderer asks the main process for. */`,
        "const statusSchema = z.strictObject({ ready: z.boolean() });",
        "",
        `/** See {@link ${domain}Channels}' \`${call}\`. */`,
        `type ${pascal}Status = z.infer<typeof statusSchema>;`,
        "",
        `/** IPC channels of the \`${domain}\` domain (\`${domain}:*\`). Each one's arguments are checked. */`,
        `export const ${domain}Channels = {`,
        site
          ? "  /** Whether it is ready, for the opening of the site the window was loaded for. */"
          : "  /** Whether it is ready. */",
        `  ${call}: {`,
        `    channel: "${channel}",`,
        `    request: z.tuple([${site ? "sessionIdSchema" : ""}]),`,
        "    response: statusSchema,",
        "  },",
        "} as const;",
        "",
        `/** \`window.webforge.${domain}\`. */`,
        `export interface ${pascal}Api {`,
        "  /** Whether it is ready. */",
        `  status(${site ? "session: string" : ""}): Promise<${pascal}Status>;`,
        "}",
        "",
      ].join("\n"),
      [`apps/desktop/src/preload/api/${domain}.ts`]: [
        `import type { ${pascal}Api } from "../../shared/ipc/${domain}.js";`,
        'import type { Call } from "./call.js";',
        "",
        `/** \`window.webforge.${domain}\`. */`,
        `export const ${domain}Api = (call: Call): ${pascal}Api => ({`,
        site
          ? `  status: (session) => call("${call}", session),`
          : `  status: () => call("${call}"),`,
        "});",
        "",
      ].join("\n"),
      [`apps/desktop/src/main/${domain}-ipc.ts`]: [
        'import type { IpcMain } from "electron";',
        'import type { AppFeature } from "./app-feature.js";',
        'import { registerIpcHandler } from "./ipc.js";',
        "",
        `/** Registers the \`${domain}\` IPC calls: say what the main process does for them. */`,
        `export function ${handlers}(`,
        '  ipc: Pick<IpcMain, "handle">,',
        "  isTrustedSender: (senderUrl: string) => boolean,",
        ...(site
          ? [
              "  /** Whether `session` is the opening of the site open in the window. */",
              "  isOpen: (session: string) => boolean,",
              "): void {",
              `  registerIpcHandler(ipc, "${call}", isTrustedSender, (session) => {`,
              "    // A call for a site a hand-off has replaced is refused (R6, #663).",
              '    if (!isOpen(session)) throw new Error("Not the site open in the window");',
              "    return { ready: true };",
              "  });",
            ]
          : [
              "): void {",
              `  registerIpcHandler(ipc, "${call}", isTrustedSender, () => ({ ready: true }));`,
            ]),
        "}",
        "",
        `/** The \`${domain}\` calls as one of the app's features (A12): \`startApp\` lists it. */`,
        site
          ? `export function ${domain}Feature(isOpen: (session: string) => boolean): AppFeature {`
          : `export function ${domain}Feature(): AppFeature {`,
        `  return { register: (ipc, isTrustedSender) => ${handlers}(ipc, isTrustedSender${site ? ", isOpen" : ""}) };`,
        "}",
        "",
      ].join("\n"),
      [`apps/desktop/src/main/${domain}-ipc.test.ts`]: [
        'import type { IpcMain, IpcMainInvokeEvent } from "electron";',
        'import { describe, expect, it } from "vitest";',
        `import { ${handlers} } from "./${domain}-ipc.js";`,
        "",
        "type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>;",
        ...(site ? ["", 'const SESSION = "00000000-0000-4000-8000-000000000001";'] : []),
        "",
        "/** The handler of `channel`, called as from a renderer that `trusted` says it trusts or not. */",
        `function invoker(channel: string, trusted = true${site ? ", open = true" : ""}) {`,
        "  const registered = new Map<string, Handler>();",
        "  const ipc = {",
        "    handle: (name: string, handler: Handler) => registered.set(name, handler),",
        '  } as unknown as Pick<IpcMain, "handle">;',
        `  ${handlers}(ipc, () => trusted${site ? ", () => open" : ""});`,
        "  return (...args: unknown[]) =>",
        '    registered.get(channel)?.({ senderFrame: { url: "app" } } as IpcMainInvokeEvent, ...args);',
        "}",
        "",
        `describe("${handlers}", () => {`,
        '  it("says it is ready", async () => {',
        `    expect(await invoker("${channel}")(${site ? "SESSION" : ""})).toEqual({ ready: true });`,
        "  });",
        "",
        '  it("refuses a renderer it does not trust", async () => {',
        `    await expect(invoker("${channel}", false)(${site ? "SESSION" : ""})).rejects.toThrow();`,
        "  });",
        ...(site
          ? [
              "",
              '  it("refuses a site a hand-off has replaced", async () => {',
              `    await expect(invoker("${channel}", true, false)(SESSION)).rejects.toThrow();`,
              "  });",
            ]
          : []),
        "});",
        "",
      ].join("\n"),
    },
    edits: {
      [`${shared}/ipc-contract.ts`]: [
        (text) => addImport(text, `./ipc/${domain}.js`, `${domain}Channels`),
        (text) =>
          addEntry(text, "export const ipcContract = {", "} as const;", `...${domain}Channels,`),
        (text) =>
          addEntry(
            text,
            "export const ipcDomains = {",
            "} as const;",
            `${domain}: ${domain}Channels,`,
          ),
      ],
      [SESSIONS_TEST]: [(text) => listChannel(text, channel, reach)],
      [`${shared}/webforge-api.ts`]: [
        (text) => addImport(text, `./ipc/${domain}.js`, `${pascal}Api`, true),
        (text) =>
          addEntry(
            text,
            "export interface WebforgeApi {",
            "\n}",
            `readonly ${domain}: ${pascal}Api;`,
          ),
      ],
      "apps/desktop/src/preload/api.ts": [
        (text) => addImport(text, `./api/${domain}.js`, `${domain}Api`),
        (text) =>
          insertBefore(
            text,
            "  };\n}",
            `    ${domain}: ${domain}Api(call),\n`,
            text.indexOf("export function createWebforgeApi"),
          ),
      ],
      // Last in `startApp`'s features, whose calls it registers once Electron is ready (#985).
      "apps/desktop/src/main/app.ts": [
        (text) => addImport(text, `./${domain}-ipc.js`, `${domain}Feature`),
        (text) =>
          addEntry(
            text,
            "const features: readonly AppFeature[] = [",
            "\n  ];",
            site
              ? `  ${domain}Feature((session) => projectSession.staleReason(session) === undefined),`
              : `  ${domain}Feature(),`,
          ),
      ],
    },
    next: [
      `Fill in ${contract} (the calls and their zod schemas), then main's handler and the preload's`,
      `${domain}Api. The renderer calls it as window.webforge.${domain}.`,
      site
        ? `Each new call that reads or changes the open site takes the opening first: list it in ${SESSIONS_TEST}'s SITE_CHANNELS.`
        : `List each new call in ${SESSIONS_TEST}, with why it needn't name the opening, or as the site's.`,
    ],
  };
}
