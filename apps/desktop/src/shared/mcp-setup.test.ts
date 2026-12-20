import { describe, expect, it } from "vitest";
import {
  claudeCodeCommand,
  MCP_SERVER_NAME,
  vsCodeInstallLink,
  vsCodeServer,
} from "./mcp-setup.js";

/** An app's own address, which names it (AIA-19). */
const ADDRESS = "http://127.0.0.1:51234/mcp/1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";

describe("VS Code's install link (5.13)", () => {
  it("names the app's own address, and nothing else: no header, and no input asking for a key (AIA-19)", () => {
    expect(vsCodeServer(ADDRESS)).toEqual({ name: MCP_SERVER_NAME, type: "http", url: ADDRESS });
  });

  it("is VS Code's install link, carrying that entry and nothing else", () => {
    const link = vsCodeInstallLink(ADDRESS);
    expect(link.startsWith("vscode:mcp/install?")).toBe(true);
    expect(JSON.parse(decodeURIComponent(link.slice("vscode:mcp/install?".length)))).toEqual(
      vsCodeServer(ADDRESS),
    );
    // Encoded whole: nothing in the entry ends the link early or adds to its query.
    expect(link.slice("vscode:mcp/install?".length)).not.toMatch(/[?&#\s"{}]/);
  });
});

describe("Claude Code's command (5.13)", () => {
  it("adds the server at the app's own address for every project, with no header (AIA-19)", () => {
    expect(claudeCodeCommand(ADDRESS)).toBe(
      `claude mcp add --transport http --scope user webforge ${ADDRESS}`,
    );
  });

  it("has nothing a shell would read differently: no quotes, variables or other commands", () => {
    expect(claudeCodeCommand(ADDRESS)).not.toMatch(/['"$`;&|<>]/);
  });
});
