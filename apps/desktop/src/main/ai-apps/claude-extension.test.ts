import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { BRIDGE_ENV } from "@webforge/mcp-bridge";
import { buildBridge } from "@webforge/mcp-bridge/build";
import { usablePort } from "@webforge/publish/ports";
import { scaledTestTimeout, tempDirFactory, tempDirForFile } from "@webforge/test-utils/vitest";
import { Ajv } from "ajv";
import { unzipSync } from "fflate";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createCredentialStore } from "../credential-store.js";
import { reversingCipher } from "../credential-store.test-helper.js";
import { createJsonStore } from "../json-store.js";
import { aiAppsFileSchema, createAiApps, NO_AI_APPS } from "./ai-apps.js";
import {
  createClaudeExtensions,
  EXTENSION_KEPT_MS,
  extensionManifest,
  extensionVersion,
} from "./claude-extension.js";
import { MCP_HOST, MCP_PATH } from "./mcp-address.js";
import { type McpListener, startMcpListener } from "./mcp-listener.js";
import { createMcpServer, type McpApp } from "./mcp-server.js";

const CLAUDE: McpApp = { id: "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e", name: "Claude Desktop" };
const PROOF = "p".repeat(43);
/** Another paired app's id. */
const CURSOR_ID = "1c1d9f5f-3b7e-4d2f-8f21-4a7c2c3d5e6f";
/** When the app was paired: 7 Nov 2026, 09:00 UTC. */
const PAIRED_AT = Date.UTC(2026, 10, 7, 9);

const dir = tempDirForFile("webforge-extension-");
const bridgeFile = join(dir, "bridge", "webforge-bridge.mjs");
beforeAll(async () => {
  await buildBridge(bridgeFile);
  // Bundling the bridge takes a few seconds when the run is busy.
}, scaledTestTimeout(60_000));

/** Where a test unpacks an extension; declared first, so it's removed after the cleanups below. */
const installedDir = tempDirFactory("webforge-extension-installed-");
/** Where a test keeps its paired apps. */
const appsDir = tempDirFactory("webforge-extension-apps-");
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

/** The extensions, written under the test's folder, with what opening and showing were asked. */
function extensions(opened: string = "") {
  const open = vi.fn(async () => opened);
  const show = vi.fn();
  return {
    open,
    show,
    extensions: createClaudeExtensions({
      dir: join(dir, "ai-apps"),
      bridgeFile,
      version: "1.2.3",
      open,
      show,
    }),
  };
}

/** An extension's manifest, as far as these tests read it. */
type Manifest = {
  readonly server: {
    readonly mcp_config: {
      readonly command: string;
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string>>;
    };
  };
};

/** Whether `manifest` passes the MCPB manifest schema, version 0.3 (`../mcpb/README.md`). */
function validManifest(manifest: unknown) {
  const schema: unknown = JSON.parse(
    readFileSync(new URL("../mcpb/manifest-v0.3.schema.json", import.meta.url), "utf8"),
  );
  const validate = new Ajv({ allErrors: true, strict: false, validateFormats: false }).compile(
    schema as object,
  );
  return validate(manifest) ? [] : (validate.errors ?? []);
}

/**
 * The command Claude Desktop runs for `manifest` installed at `target`: its `${__dirname}` filled
 * in, as MCPB hosts do. The manifest has no settings for it to fill in (AIA-19).
 */
function commandOf(manifest: Manifest, target: string) {
  const fill = (value: string) =>
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the manifest's placeholder, filled in as Claude Desktop does.
    value.replaceAll("${__dirname}", target);
  const { command, args, env } = manifest.server.mcp_config;
  return {
    command,
    args: args.map(fill),
    env: Object.fromEntries(Object.entries(env).map(([name, value]) => [name, fill(value)])),
  };
}

/** The `.mcpb` at `file`, unpacked into a folder of its own, as Claude Desktop installs it. */
function unpack(file: string) {
  const target = installedDir();
  for (const [name, bytes] of Object.entries(unzipSync(readFileSync(file)))) {
    mkdirSync(dirname(join(target, name)), { recursive: true });
    writeFileSync(join(target, name), bytes);
  }
  const manifest = JSON.parse(readFileSync(join(target, "manifest.json"), "utf8")) as Manifest;
  return { target, manifest };
}

describe("each pairing's extension version", () => {
  it("is Webforge's, with the pairing's time: a newer version of the same extension each time", () => {
    expect(extensionVersion("1.2.3", PAIRED_AT)).toBe(`1.2.3-pairing.${PAIRED_AT / 1000}`);
    // A pre-release of Webforge's own, or no version, still gives a valid one.
    expect(extensionVersion("2.0.0-beta.1", 1_500)).toBe("2.0.0-pairing.1");
    expect(extensionVersion("", 0)).toBe("0.0.0-pairing.0");
  });
});

describe("Claude Desktop's extension (ADR 0021)", () => {
  it("is a valid MCPB extension, with the address, app and proof, and no settings: no key (AIA-19)", async () => {
    const { extensions: written, open, show } = extensions();
    const pairing = {
      appId: CLAUDE.id,
      address: "http://127.0.0.1:51234/mcp",
      proof: PROOF,
      pairedAt: PAIRED_AT,
    };

    const { file, outcome } = await written.install(pairing);

    expect(outcome).toBe("opened");
    expect(open).toHaveBeenCalledWith(file);
    expect(show).not.toHaveBeenCalled();
    expect(file.startsWith(join(dir, "ai-apps", CLAUDE.id) + sep)).toBe(true);
    const { target, manifest } = unpack(file);
    expect(validManifest(manifest)).toEqual([]);
    // The schema does check: a manifest of another version, or without its server, fails it.
    expect(validManifest({ ...manifest, manifest_version: "9.9" })).not.toEqual([]);
    expect(validManifest({ ...manifest, server: undefined })).not.toEqual([]);
    expect(manifest).toEqual(extensionManifest(pairing, "1.2.3"));
    expect((manifest as unknown as { version: string }).version).toBe(
      `1.2.3-pairing.${PAIRED_AT / 1000}`,
    );
    // Only the person can read it: the proof is in it. Windows has no such modes to check.
    if (process.platform !== "win32") {
      expect(statSync(file).mode & 0o777).toBe(0o600);
      expect(statSync(dirname(file)).mode & 0o777).toBe(0o700);
    }
    const { env } = manifest.server.mcp_config;
    expect(Object.keys(env).sort()).toEqual(
      [BRIDGE_ENV.address, BRIDGE_ENV.app, BRIDGE_ENV.proof, BRIDGE_ENV.messages].sort(),
    );
    expect(env).toMatchObject({
      [BRIDGE_ENV.address]: pairing.address,
      [BRIDGE_ENV.app]: CLAUDE.id,
      [BRIDGE_ENV.proof]: PROOF,
    });
    expect(JSON.parse(env[BRIDGE_ENV.messages] ?? "")).toEqual({
      unreachable: expect.any(String),
      notWebforge: expect.any(String),
      notPaired: expect.any(String),
      failed: expect.any(String),
    });
    // Nothing for Claude Desktop to ask the person for, nor any setting of it filled in.
    expect(manifest).not.toHaveProperty("user_config");
    expect(JSON.stringify(manifest)).not.toContain("user_config");
    // The bridge in it is the bundled one, as it is.
    expect(readFileSync(join(target, "server", "index.mjs"))).toEqual(readFileSync(bridgeFile));
  });

  it("shows the file in its folder when nothing opens it, and is deleted with its app", async () => {
    const { extensions: written, show } = extensions("No application is associated");
    const pairing = {
      appId: CLAUDE.id,
      address: "http://127.0.0.1:51234/mcp",
      proof: PROOF,
      pairedAt: PAIRED_AT,
    };

    const { file, outcome } = await written.install(pairing);

    expect(outcome).toBe("shown");
    expect(show).toHaveBeenCalledWith(file);
    await written.remove(CLAUDE.id);
    expect(() => readFileSync(file)).toThrow();
  });

  it("deletes the file, with its proof, a while after it's written, and any left as Webforge starts (S29)", async () => {
    const timers: { readonly then: () => void; readonly ms: number }[] = [];
    const written = createClaudeExtensions({
      dir: join(dir, "ai-apps"),
      bridgeFile,
      version: "1.2.3",
      open: async () => "",
      show: () => undefined,
      later: (then, ms) => {
        timers.push({ then, ms });
      },
    });
    const pairing = {
      appId: CLAUDE.id,
      address: "http://127.0.0.1:51234/mcp",
      proof: PROOF,
      pairedAt: PAIRED_AT,
    };

    const first = await written.install(pairing);
    const second = await written.install({ ...pairing, pairedAt: PAIRED_AT + 1_000 });
    expect(timers.map(({ ms }) => ms)).toEqual([EXTENSION_KEPT_MS, EXTENSION_KEPT_MS]);

    // The first's timer leaves the newer file alone; the newer's deletes it.
    timers[0]?.then();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(existsSync(second.file)).toBe(true);
    timers[1]?.then();
    await vi.waitFor(() => expect(existsSync(first.file)).toBe(false));

    // Left from before: gone as Webforge starts.
    await written.install({ ...pairing, appId: CURSOR_ID });
    await written.sweep();
    expect(existsSync(join(dir, "ai-apps"))).toBe(false);
  });

  it(
    "connects Claude to Webforge once installed, with no key, however long after it was added (AIA-19)",
    async () => {
      // AI apps as main keeps them, at a time the test moves on.
      const folder = appsDir();
      let time = PAIRED_AT;
      const store = createJsonStore(join(folder, "ai-apps.json"), aiAppsFileSchema, {
        empty: NO_AI_APPS,
        onDamaged: "move-aside",
      });
      const apps = createAiApps(
        store,
        createCredentialStore(join(folder, "credentials.json"), reversingCipher()),
        () => time,
      );
      const pairing = await apps.add("Claude Desktop", "claude");
      if (pairing.status !== "paired" || pairing.proof === null) throw new Error("not paired");
      const listener: McpListener = await startMcpListener({
        // A port the MCP client's fetch reaches: never one it refuses (#1492).
        port: await usablePort(),
        appOf: (id) => apps.find(id),
        unlisted: { id: "unlisted", name: "Unlisted AI app" },
        proofOf: (id) => apps.proofOf(id),
        connected: (app) => {
          void apps.connected(app.id);
        },
        notPaired: "Not paired",
        serverFor: (app) =>
          createMcpServer({ name: "Webforge", version: "1" }, app, async () => ({
            status: "done",
            data: {},
          })),
      });
      // Nothing waits for the write a connection starts, and the apps list has it before the file
      // does: its folder isn't removed under it (#2767). Runs once the client and listener close.
      cleanups.push(() => store.idle());
      cleanups.push(() => listener.close());

      // Installed 6 minutes after it was added: once past the time a key waited (#2651).
      time += 6 * 60_000;
      const { extensions: written } = extensions();
      const { file } = await written.install({
        appId: pairing.app.id,
        address: `http://${MCP_HOST}:${listener.port}${MCP_PATH}`,
        proof: pairing.proof,
        pairedAt: pairing.app.pairedAt,
      });
      const { target, manifest } = unpack(file);

      // What Claude Desktop runs: the manifest's command, its variables filled in.
      const config = commandOf(manifest, target);
      expect(config.command).toBe("node");
      expect(config.args).toEqual([`${target}/server/index.mjs`]);
      const client = new Client({ name: "Claude", version: "1" });
      await client.connect(
        new StdioClientTransport({
          // Claude Desktop's own Node.js; here, the one running the tests.
          command: process.execPath,
          args: config.args,
          env: config.env,
        }),
      );
      cleanups.push(() => client.close());

      expect((await client.listTools()).tools.length).toBeGreaterThan(0);
      // Named by the challenge its bridge answered, not as an unlisted app.
      expect(listener.connectedApps()).toEqual([pairing.app.id]);
      await vi.waitFor(async () =>
        expect((await apps.list())[0]?.claimedAt).toBe(PAIRED_AT + 6 * 60_000),
      );
      // Starting Node takes a few seconds when the run is busy.
    },
    scaledTestTimeout(30_000),
  );
});
