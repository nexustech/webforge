// `pnpm scaffold ipc-domain` (#1985): an IPC contract keyed by method, with its API and its
// contract test, main's handlers, registered, and its channel listed as the open site's or the
// app's (#1987). Imported as `@webforge/tools/scaffold/ipc-domain`.

import { existsSync, readFileSync } from "node:fs";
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

/** The calls check's folder (#3100): each domain's rows, which a new call doesn't compile without. */
const CALLS_CHECK = "apps/desktop/src/renderer/testing/calls";

const SESSIONS_TEST = "apps/desktop/src/shared/ipc-sessions.test.ts";

/** The app's features, whose order a domain's feature joins (#2365). */
const APP_FEATURES = "apps/desktop/src/main/app-features.ts";

/**
 * Whether `name` is a feature's already in {@link APP_FEATURES}' `APP_FEATURE_ORDER`: a feature
 * with no contract of its own (`backups`, `preferences`) has a name a domain can't take, as the
 * features are keyed by it.
 */
function featureNamed(root: string, name: string): boolean {
  const text = readFileSync(join(root, APP_FEATURES), "utf8");
  const start = text.indexOf("export const APP_FEATURE_ORDER = [");
  const order = text.slice(start, text.indexOf("] as const;", start));
  return order.includes(`\n  ${JSON.stringify(name)},`);
}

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

/**
 * `pnpm scaffold ipc-domain`: a contract keyed by method, its test and main's handler,
 * registered.
 */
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
  // Its handlers go in a folder of main's of their own (#2005), never one that holds something else.
  const handlers = `apps/desktop/src/main/${domain}`;
  if (existsSync(join(root, handlers)))
    throw new Error(`${handlers} exists already: pick another name`);
  if (featureNamed(root, domain))
    throw new Error(`APP_FEATURE_ORDER has ${domain} already: pick another name`);
  const channel = `${domain}:status`;
  const feature = `${domain}Feature`;
  const { site } = reach;
  const rows = `${CALLS_CHECK}/rows/${domain}.test-helper.ts`;
  return {
    files: {
      [contract]: [
        'import { z } from "zod";',
        'import type { ApiOf } from "../ipc-api.js";',
        ...(site ? ['import { sessionIdSchema } from "./project.js";'] : []),
        "",
        `/** Whether the ${domain} domain is ready: say what the renderer asks the main process for. */`,
        "const statusSchema = z.strictObject({ ready: z.boolean() });",
        "",
        "/**",
        ` * IPC channels of the \`${domain}\` domain (\`${domain}:*\`), keyed by the method name its API gives`,
        " * each (#1987). Each one's arguments are checked.",
        " */",
        `export const ${domain}Channels = {`,
        site
          ? "  /** Whether it is ready, for the opening of the site the window was loaded for. */"
          : "  /** Whether it is ready. */",
        "  status: {",
        `    channel: "${channel}",`,
        `    request: z.tuple([${site ? "sessionIdSchema" : ""}]),`,
        "    response: statusSchema,",
        "  },",
        "} as const;",
        "",
        `/** \`window.webforge.${domain}\`: one method for each of its calls (#1987). */`,
        `export type ${pascal}Api = ApiOf<typeof ${domain}Channels>;`,
        "",
      ].join("\n"),
      // Every record of calls gets the contract kit's checks (anti-pattern 32).
      [`${shared}/ipc/${domain}.test.ts`]: [
        'import { describeChannels } from "./contract-kit.test-helper.js";',
        `import { ${domain}Channels } from "./${domain}.js";`,
        "",
        `describeChannels("${domain}", ${domain}Channels);`,
        "",
      ].join("\n"),
      // Its calls' rows in the calls check (#3100).
      [rows]: [
        'import type { ipcDomains } from "../../../../shared/ipc-contract.js";',
        'import type { RowsOf } from "../call-row.test-helper.js";',
        "",
        `/** The rows of \`${domain}\`'s calls (#3100): see \`call-row.test-helper.ts\`. */`,
        `export const ${domain}Rows: RowsOf<typeof ipcDomains.${domain}> = {`,
        '  status: { notUsed: "Written by the scaffold: nothing makes it yet" },',
        "};",
        "",
      ].join("\n"),
      [`apps/desktop/src/main/${domain}/${domain}-ipc.ts`]: [
        `import { ${domain}Channels } from "../../shared/ipc/${domain}.js";`,
        'import type { AppFeature } from "../app-feature.js";',
        'import { registerDomain } from "../ipc.js";',
        "",
        ...(site
          ? [
              `/** What the \`${domain}\` calls work with (#2003): say what main needs for them. */`,
              `export type ${pascal}Deps = {`,
              "  /** Whether `session` is the opening of the site open in the window. */",
              "  readonly isOpen: (session: string) => boolean;",
              "};",
              "",
            ]
          : []),
        `/** The \`${domain}\` calls as one of the app's features (A12, #2003): say what main does. */`,
        site
          ? `export function ${feature}(deps: ${pascal}Deps): AppFeature {`
          : `export function ${feature}(): AppFeature {`,
        "  return {",
        "    register(ipc, isTrustedSender) {",
        ...(site
          ? [
              `      registerDomain(ipc, isTrustedSender, ${domain}Channels, {`,
              "        status: (session) => {",
              "          // A call for a site a hand-off has replaced is refused (R6, #663).",
              '          if (!deps.isOpen(session)) throw new Error("Not the site open in the window");',
              "          return { ready: true };",
              "        },",
              "      });",
            ]
          : [
              `      registerDomain(ipc, isTrustedSender, ${domain}Channels, {`,
              "        status: () => ({ ready: true }),",
              "      });",
            ]),
        "    },",
        "  };",
        "}",
        "",
      ].join("\n"),
      [`apps/desktop/src/main/${domain}/${domain}-ipc.test.ts`]: [
        'import { describe, expect, it } from "vitest";',
        `import { ${domain}Channels } from "../../shared/ipc/${domain}.js";`,
        'import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";',
        'import { IPC_FAILED } from "../ipc.js";',
        `import { ${feature} } from "./${domain}-ipc.js";`,
        ...(site ? ["", 'const SESSION = "00000000-0000-4000-8000-000000000001";'] : []),
        "",
        site
          ? "/** The calls, registered as the app registers them, with the site `open` or replaced. */"
          : "/** The calls, registered as the app registers them. */",
        `function setUp(${site ? "open = true" : ""}) {`,
        "  const fake = fakeIpc();",
        `  ${feature}(${site ? "{ isOpen: () => open }" : ""}).register?.(fake.ipc, trustedSender);`,
        "  return fake;",
        "}",
        "",
        `describe("${feature}", () => {`,
        '  it("says it is ready", async () => {',
        `    expect(await setUp().invoke(${domain}Channels.status${site ? ", SESSION" : ""})).toEqual({ ready: true });`,
        "  });",
        "",
        '  it("refuses a renderer it does not trust", async () => {',
        "    await expect(",
        `      setUp().invokeFrom("https://elsewhere.example/", ${domain}Channels.status${site ? ", SESSION" : ""}),`,
        "    ).rejects.toThrow(IPC_FAILED);",
        "  });",
        ...(site
          ? [
              "",
              '  it("refuses a site a hand-off has replaced", async () => {',
              `    await expect(setUp(false).invoke(${domain}Channels.status, SESSION)).rejects.toThrow(IPC_FAILED);`,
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
          addEntry(
            text,
            "export const ipcDomains = {",
            "} as const;",
            `${domain}: ${domain}Channels,`,
          ),
      ],
      [SESSIONS_TEST]: [(text) => listChannel(text, channel, reach)],
      // Nothing in the editor makes the call yet: once it does, the calls check asks for an entry.
      [`${CALLS_CHECK}/call-table.test-helper.ts`]: [
        (text) => addImport(text, `./rows/${domain}.test-helper.js`, `${domain}Rows`),
        (text) =>
          addEntry(
            text,
            "export const CALLS: TableOf<typeof ipcDomains> = {",
            "\n};",
            `${domain}: ${domain}Rows,`,
          ),
      ],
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
        (text) => addImport(text, `../shared/ipc/${domain}.js`, `${domain}Channels`),
        (text) =>
          insertBefore(
            text,
            "  };\n}",
            `    ${domain}: callsOf(callEntry, ${domain}Channels),\n`,
            text.indexOf("export function createWebforgeApi"),
          ),
      ],
      // Last in the app's features, whose calls `startApp` registers once Electron is ready (#985,
      // #2365): its name last in their order, and the feature by that name.
      "apps/desktop/src/main/app-features.ts": [
        (text) => addImport(text, `./${domain}/${domain}-ipc.js`, `${domain}Feature`),
        (text) =>
          addEntry(
            text,
            "export const APP_FEATURE_ORDER = [",
            "\n] as const;",
            `${JSON.stringify(domain)},`,
          ),
        (text) =>
          addEntry(
            text,
            "const byName: { readonly [Name in AppFeatureName]: AppFeature } = {",
            "\n  };",
            site
              ? `  ${domain}: ${domain}Feature({ isOpen: (session) => projectSession.staleReason(session) === undefined }),`
              : `  ${domain}: ${domain}Feature(),`,
          ),
      ],
    },
    next: [
      `Fill in ${contract} (the calls, keyed by method, and their zod schemas), then main's handlers.`,
      `The renderer calls it as window.webforge.${domain}; an event or a reshaped argument makes the`,
      `preload's own builder (preload/api/${domain}.ts), as docs/extending.md shows.`,
      `Give each call its row in ${rows}: an entry, when somebody waits for it.`,
      site
        ? `Each new call that reads or changes the open site takes the opening first: list it in ${SESSIONS_TEST}'s SITE_CHANNELS.`
        : `List each new call in ${SESSIONS_TEST}, with why it needn't name the opening, or as the site's.`,
    ],
  };
}
