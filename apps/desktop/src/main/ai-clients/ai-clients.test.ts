import { join } from "node:path";
import { isTestOrStory, sourcesMatching } from "@webforge/test-utils/sources";
import { describe, expect, it, vi } from "vitest";
import { claudeCode } from "../../shared/ai-clients/claude-code.js";
import {
  AI_CLIENT_IDS,
  AI_CLIENTS,
  clientOf,
  DEFAULT_CLIENT,
} from "../../shared/ai-clients/index.js";
import { claudeCodeCommand } from "../../shared/mcp-setup.js";
import { clientInstalls } from "./index.js";

const SOURCE = join(import.meta.dirname, "../..");
const APP_ID = "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";
/** An app's own address, which names it (AIA-19). */
const OWN_ADDRESS = `http://127.0.0.1:51234/mcp/${APP_ID}`;

/** The installs, with what each was asked to open or write kept. */
function installsKept() {
  const openExternal = vi.fn(async (_url: string) => undefined);
  const install = vi.fn(async () => ({ file: "", outcome: "opened" as const }));
  const installs = clientInstalls({
    extensions: { install, remove: async () => undefined },
    openExternal,
  });
  return { installs, openExternal, install };
}

describe("the AI client registry (#980)", () => {
  it("lists each kind once, each with its words, and the default among them", () => {
    expect(new Set(AI_CLIENT_IDS).size).toBe(AI_CLIENTS.length);
    expect(AI_CLIENTS.map((client) => client.id)).toEqual([...AI_CLIENT_IDS]);
    expect(AI_CLIENT_IDS).toContain(DEFAULT_CLIENT);
    for (const client of AI_CLIENTS) {
      expect(client.label(), client.id).not.toBe("");
      expect(client.hint(), client.id).not.toBe("");
      for (const step of client.steps?.items() ?? []) expect(step, client.id).not.toBe("");
    }
  });

  it("checks the server only through Claude Desktop's extension; an app with no kind is generic", () => {
    expect(AI_CLIENTS.filter((client) => client.verifiesServer).map((client) => client.id)).toEqual(
      ["claude"],
    );
    expect(clientOf(undefined).verifiesServer).toBe(false);
    expect(clientOf(undefined).copy?.value("http://127.0.0.1:1/mcp")).toBe(
      "http://127.0.0.1:1/mcp",
    );
  });

  it("installs in main exactly the kinds whose dialog offers an install", () => {
    const installs = clientInstalls({
      extensions: {
        install: async () => ({ file: "", outcome: "opened" }),
        remove: async () => undefined,
      },
      openExternal: async () => undefined,
    });
    expect(Object.keys(installs).sort()).toEqual(
      AI_CLIENTS.filter((client) => client.install !== undefined)
        .map((client) => client.id)
        .sort(),
    );
  });

  it('names Claude Desktop\'s kind in its own module only: no "claude" in code anywhere else', () => {
    // The desktop app's own code that says it, found by git in one search (#1566).
    const named = sourcesMatching(SOURCE, '"claude"', ["*.ts", "*.tsx"], { fixed: true })
      .filter((file) => !isTestOrStory(file.path))
      .map((file) => file.path);
    expect(named).toEqual(["shared/ai-clients/claude-desktop.ts"]);
  });

  it("opens VS Code's link to the app's own address, with no input that asks for a key (AIA-19)", async () => {
    const { installs, openExternal } = installsKept();

    await installs.vscode?.install({
      appId: APP_ID,
      address: OWN_ADDRESS,
      proof: null,
      pairedAt: 1,
    });

    const link = openExternal.mock.calls[0]?.[0] ?? "";
    expect(JSON.parse(decodeURIComponent(link.slice("vscode:mcp/install?".length)))).toEqual({
      name: "webforge",
      type: "http",
      url: OWN_ADDRESS,
    });
  });

  it("writes Claude Desktop's extension only with a proof for its bridge to check the server by", async () => {
    const { installs, install } = installsKept();
    const request = { appId: APP_ID, address: "http://127.0.0.1:51234/mcp", pairedAt: 1 };

    await expect(installs.claude?.install({ ...request, proof: null })).rejects.toThrow();
    expect(install).not.toHaveBeenCalled();
    await installs.claude?.install({ ...request, proof: "p".repeat(43) });
    expect(install).toHaveBeenCalledExactlyOnceWith({ ...request, proof: "p".repeat(43) });
  });

  it("sets Claude Code up in two steps: the command that adds it at the app's own address, and starting it (AIA-19)", () => {
    const steps = claudeCode.setup.steps(OWN_ADDRESS);

    expect(steps).toHaveLength(2);
    expect(steps[0]?.command?.value).toBe(claudeCodeCommand(OWN_ADDRESS));
    expect(steps[1]).not.toHaveProperty("command");
    expect(claudeCode).not.toHaveProperty("note");
  });
});
