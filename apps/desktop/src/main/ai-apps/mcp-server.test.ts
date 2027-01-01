import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  AI_APP_INSTRUCTIONS,
  AI_TOOLS,
  DESIGN_GUIDANCE,
  EXAMPLES_RULE,
  toMcpTool,
} from "@webforge/commands";
import { t } from "@webforge/i18n";
import { usablePort } from "@webforge/publish/ports";
import { TEMPLATE_IDS } from "@webforge/templates";
import { CURATED_THEMES, themeContrast } from "@webforge/themes";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAIN_TOOLS, WINDOW_TOOLS } from "../../shared/ai-tools.js";
import {
  type AiResponse,
  ANSWER_WITHIN_MS,
  CODE_TOOLS,
  RESOURCE_QUERY,
} from "../../shared/ipc/ai.js";
import { assistantClient } from "./assistant-client.test-helper.js";
import { MCP_HOST, MCP_PATH } from "./mcp-address.js";
import { type McpListener, startMcpListener } from "./mcp-listener.js";
import { createMcpServer, type McpApp } from "./mcp-server.js";

const INFO = { name: "Webforge", version: "1.0.0" };
const CLAUDE: McpApp = { id: "6f1c1b8e-6a43-4f53-9a0b-4a4f8f3c2d11", name: "Claude" };
/** The tools the in-app assistant has (AIA-9): the command layer's, Site Check, and the guide (#2169). */
const ASSISTANT_TOOL_NAMES = [
  ...AI_TOOLS.map((tool) => tool.name),
  "runSiteCheck",
  "componentGuide",
];

it("counts as writing code just the tools that take a component's source (#2169)", () => {
  const taking = AI_TOOLS.filter((tool) =>
    Object.hasOwn(toMcpTool(tool).inputSchema.properties ?? {}, "source"),
  );
  expect(taking.map((tool) => tool.name)).toEqual(CODE_TOOLS);
});

const ask = vi.fn(
  async (): Promise<AiResponse> => ({ status: "done", data: { name: "Rosa's Bakery" } }),
);

/** A client connected to a server for {@link CLAUDE} through an in-memory pair (AIA-4). */
async function inMemory(): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer(INFO, CLAUDE, ask).connect(serverSide);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(clientSide);
  return client;
}

let listener: McpListener | undefined;
afterEach(async () => {
  await listener?.close();
  listener = undefined;
  ask.mockClear();
});

/** A client connected through the loopback listener, at {@link CLAUDE}'s own address (ADR 0021). */
async function overHttp(): Promise<Client> {
  listener = await startMcpListener({
    // A port the MCP client's fetch reaches: never one it refuses (#1492).
    port: await usablePort(),
    appOf: async (id) => (id === CLAUDE.id ? CLAUDE : undefined),
    unlisted: { id: "unlisted", name: "Unlisted AI app" },
    proofOf: async () => null,
    connected: () => undefined,
    notPaired: "Not paired",
    serverFor: (app) => createMcpServer(INFO, app, ask),
  });
  const url = new URL(`http://${MCP_HOST}:${listener.port}${MCP_PATH}/${CLAUDE.id}`);
  const transport = new StreamableHTTPClientTransport(url);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(transport);
  return client;
}

describe("the MCP server's prompt (4.12b, AIB-8)", () => {
  it("offers Build a site from a description, in the order that builds one", async () => {
    const client = await inMemory();

    expect((await client.listPrompts()).prompts).toEqual([
      expect.objectContaining({
        name: "build-site-from-description",
        title: "Build a site from a description",
        arguments: [expect.objectContaining({ name: "description", required: false })],
      }),
    ]);
    const prompt = await client.getPrompt({
      name: "build-site-from-description",
      arguments: { description: "A site for my garage, Rapidfix Vehicle Repair, in red." },
    });
    const [message] = prompt.messages;
    const text = message?.content.type === "text" ? message.content.text : "";
    expect(message?.role).toBe("user");
    expect(text).toContain(`Build a website in ${t("app.name")} from this description:`);
    expect(text).toContain("Rapidfix Vehicle Repair, in red.");
    // The tools in order: a brief (and its status), the catalogue, one plan, Site Check, the
    // preview, then what stays with the person.
    const order = [
      "createSiteFromBrief",
      "briefStatus",
      "catalogue",
      "one plan",
      "runSiteCheck",
      "requestMedia",
      "openPreview",
      "publishing",
    ].map((word) => text.indexOf(word));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // The rules every AI is given, from the same constants as the in-app assistant's text.
    expect(text).toContain(EXAMPLES_RULE);
    expect(text).toContain(DESIGN_GUIDANCE);
  });

  it("asks for the description when none is given, and has no other prompt", async () => {
    const client = await inMemory();
    const prompt = await client.getPrompt({ name: "build-site-from-description" });
    const [message] = prompt.messages;
    expect(message?.content.type === "text" ? message.content.text : "").toMatch(
      /^Build a website in .+ for my business\. Ask me /,
    );
    await expect(client.getPrompt({ name: "anything-else" })).rejects.toThrow();
  });
});

describe("the MCP server's instructions (DG-1, 5.49)", () => {
  it("are the rule on examples and the design guidance, through either transport, for an app that skips the prompt", async () => {
    // As the prompt and the assistant's system text carry both (the tests above and in
    // assistant-loop.test.ts), from the same constants.
    for (const instructions of [
      (await inMemory()).getInstructions(),
      (await overHttp()).getInstructions(),
    ]) {
      expect(instructions).toBe(AI_APP_INSTRUCTIONS);
      expect(instructions).toContain(EXAMPLES_RULE);
      expect(instructions).toContain(DESIGN_GUIDANCE);
      // Claude Code cuts a server's instructions here, so an app would miss the rest.
      expect(instructions?.length).toBeLessThan(4096);
    }
  });

  it("aren't given to the in-app assistant, which reads the guidance in its system text", async () => {
    expect((await assistantClient(ask)).client.getInstructions()).toBeUndefined();
  });

  it("name only tools an AI app has, and the assistant all but one", async () => {
    const listed = (await (await inMemory()).listTools()).tools;
    const tools = listed.map((tool) => tool.name);
    // Every name in it that reads as a tool's (siteChoices, setThemeTokens, checkThemeTokens), but
    // outline's field styleBrief (AS-1, 5.54), which outline says it gives.
    expect(listed.find((tool) => tool.name === "outline")?.description).toContain("styleBrief");
    const named = (AI_APP_INSTRUCTIONS.match(/\b[a-z]+[A-Z]\w*\b/g) ?? []).filter(
      (name) => name !== "styleBrief",
    );
    expect(named.filter((name) => !tools.includes(name))).toEqual([]);
    // The assistant has them all but siteChoices, which only the line on making a new site names:
    // it works on a site that has its theme already.
    expect(named.filter((name) => !ASSISTANT_TOOL_NAMES.includes(name))).toEqual(["siteChoices"]);
    const newSite = AI_APP_INSTRUCTIONS.split("\n").find((line) => line.includes("siteChoices"));
    expect(newSite).toMatch(/^- A new site:/);
  });
});

describe("the MCP server (4.9)", () => {
  it("lists every AI tool, the same through either transport (AIA-4)", async () => {
    const memory = await (await inMemory()).listTools();
    const http = await (await overHttp()).listTools();

    expect(memory.tools.map((tool) => tool.name)).toEqual([
      ...AI_TOOLS.map((tool) => tool.name),
      ...WINDOW_TOOLS.map((tool) => tool.name),
      ...MAIN_TOOLS.map((tool) => tool.name),
    ]);
    // requestMedia takes the app's reason: never a path or an address (4.12b).
    expect(memory.tools.find((tool) => tool.name === "requestMedia")?.inputSchema).toEqual({
      type: "object",
      properties: { reason: { type: "string", minLength: 1, maxLength: 200 } },
      required: ["reason"],
      additionalProperties: false,
    });
    // Run Site Check and Open Preview take nothing: no address, path or host.
    expect(memory.tools.find((tool) => tool.name === "openPreview")?.inputSchema).toEqual({
      type: "object",
      properties: {},
      additionalProperties: false,
    });
    expect(http.tools).toEqual(memory.tools);
    expect(memory.tools[0]?.inputSchema).toEqual(AI_TOOLS.map(toMcpTool)[0]?.inputSchema);
  });

  it("names how long each tool that answers waiting waits, as it does (#1384)", async () => {
    const tools = (await (await inMemory()).listTools()).tools;
    const waits = `about ${ANSWER_WITHIN_MS / 1000} seconds`;
    // `plan`'s words are written in the commands package, which can't read the time.
    for (const name of ["plan", "requestMedia", "createSiteFromBrief", "changeStatus"]) {
      expect(tools.find((tool) => tool.name === name)?.description).toContain(waits);
    }
    // Well within the 60 s an MCP client waits by default, so it learns the id before it gives up.
    expect(ANSWER_WITHIN_MS).toBeLessThanOrEqual(30_000);
  });

  it("lists the same tools, word for word, as before they were one definition (#981)", async () => {
    const tools = (await (await inMemory()).listTools()).tools;
    // The templates a brief chooses from are the folders' (`pnpm new-template` adds one, #983):
    // checked here, and kept out of the snapshot, so a new template doesn't change it.
    const shown = structuredClone(tools);
    const brief = shown.find((tool) => tool.name === "createSiteFromBrief")?.inputSchema;
    const template = (brief?.properties as Record<string, { enum?: unknown }> | undefined)
      ?.template;
    expect(template?.enum).toEqual([...TEMPLATE_IDS]);
    if (template !== undefined) template.enum = "TEMPLATE_IDS";
    await expect(`${JSON.stringify(shown, null, 2)}\n`).toMatchFileSnapshot(
      "./__snapshots__/mcp-tools.json.snap",
    );
    const assistant = (await assistantClient(ask)).client;
    // The assistant's are a few of the same (AIA-9), in the same order.
    expect((await assistant.listTools()).tools).toEqual(
      tools.filter((tool) => ASSISTANT_TOOL_NAMES.includes(tool.name)),
    );
  });

  it("asks the open site for a query, and runs a command on the paired app's behalf", async () => {
    const client = await inMemory();

    const outline = await client.callTool({ name: "outline", arguments: {} });
    await client.callTool({ name: "addPage", arguments: { title: "Menu" } });

    // Each with its tool's definition, which main routes it by (#981), and the request's signal:
    // a brief stops waiting when the app gives up (4.12a).
    const signal = expect.any(AbortSignal);
    const route = (name: string, answeredBy: string, savesVersionFirst: boolean) =>
      expect.objectContaining({ name, answeredBy, savesVersionFirst });
    expect(ask).toHaveBeenNthCalledWith(
      1,
      { kind: "query", name: "outline", input: {} },
      route("outline", "window", false),
      signal,
    );
    expect(ask).toHaveBeenNthCalledWith(
      2,
      {
        kind: "command",
        name: "addPage",
        input: { title: "Menu" },
        app: "Claude",
      },
      route("addPage", "window", true),
      signal,
    );
    await client.callTool({ name: "runSiteCheck", arguments: {} });
    expect(ask).toHaveBeenNthCalledWith(
      3,
      { kind: "query", name: "runSiteCheck", input: {} },
      route("runSiteCheck", "window", false),
      signal,
    );
    // A plan's Allow saves its version (S26); a brief is main's, and changes no open site.
    await client.callTool({ name: "plan", arguments: {} });
    await client.callTool({ name: "createSiteFromBrief", arguments: {} });
    expect(ask).toHaveBeenNthCalledWith(
      4,
      expect.anything(),
      route("plan", "window", false),
      signal,
    );
    expect(ask).toHaveBeenNthCalledWith(
      5,
      expect.anything(),
      route("createSiteFromBrief", "main", false),
      signal,
    );
    expect(outline).toEqual({
      content: [
        { type: "text", text: JSON.stringify({ status: "done", data: { name: "Rosa's Bakery" } }) },
      ],
    });
  });

  it("tells an AI app and the assistant what a theme change leaves hard to read (AS-6)", async () => {
    const [before] = CURATED_THEMES;
    if (before === undefined) throw new Error("no curated theme");
    const pale = { ...before, colors: { ...before.colors, primary: { l: 0.85, c: 0.12, h: 150 } } };
    const contrast = themeContrast(before, pale);
    expect(contrast).toBeDefined();
    const changed: AiResponse = {
      status: "done",
      label: "AI (Claude): Changed the theme",
      entryId: "entry-1",
      ...(contrast === undefined ? {} : { contrast }),
    };
    const shown = async (client: Client) => {
      ask.mockResolvedValueOnce(changed);
      const answer = await client.callTool({ name: "setThemeTokens", arguments: { tokens: {} } });
      const [content] = answer.content as { text: string }[];
      return JSON.parse(content?.text ?? "null") as unknown;
    };

    // An AI app: what it should put right, without the assistant's undo step (6.9b).
    const { entryId: _entry, ...forApps } = changed;
    expect(await shown(await inMemory())).toEqual(forApps);
    const assistant = (await assistantClient(ask)).client;
    expect(await shown(assistant)).toEqual(changed);

    // Checking a change is a query the window answers, with no version saved first.
    await (await inMemory()).callTool({ name: "checkThemeTokens", arguments: { tokens: {} } });
    expect(ask).toHaveBeenLastCalledWith(
      { kind: "query", name: "checkThemeTokens", input: { tokens: {} } },
      expect.objectContaining({ answeredBy: "window", savesVersionFirst: false }),
      expect.any(AbortSignal),
    );
  });

  it("tells an AI app which version of a component's code it wrote, for its next change (#3203)", async () => {
    const changed: AiResponse = {
      status: "done",
      label: "AI (Claude): Changed “Prices”",
      id: "custom:prices",
      codeVersion: "1x2y3z",
      entryId: "entry-1",
    };
    ask.mockResolvedValueOnce(changed);
    const answer = await (await inMemory()).callTool({ name: "changeComponent", arguments: {} });
    const [content] = answer.content as { text: string }[];
    const { entryId: _entry, ...forApps } = changed;
    expect(JSON.parse(content?.text ?? "null")).toEqual(forApps);
  });

  it("reports progress while a call waits, when the app asks to be told (4.12a)", async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    // The call waits until two progress notices have reached the app, however slow the timers
    // run on a busy machine (#823), not for a fixed time.
    let finish: () => void = () => undefined;
    const slow = vi.fn(
      () =>
        new Promise<AiResponse>((resolve) => {
          finish = () => resolve({ status: "declined", message: "closed" });
        }),
    );
    await createMcpServer(INFO, CLAUDE, slow, 20).connect(serverSide);
    const client = new Client({ name: "test", version: "1" });
    await client.connect(clientSide);
    let notices = 0;
    const onprogress = vi.fn(() => {
      notices += 1;
      if (notices === 2) finish();
    });

    await client.callTool({ name: "createSiteFromBrief", arguments: {} }, undefined, {
      onprogress,
      resetTimeoutOnProgress: true,
    });

    expect(onprogress.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(onprogress).toHaveBeenCalledWith(expect.objectContaining({ progress: 1 }));
    // Saying it may be the person it waits on, which has no time limit (5.34).
    expect(onprogress).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringMatching(/may be asking the person/) }),
    );
  });

  it("offers the catalogue as a resource, Webforge's own with no site open (AIB-1)", async () => {
    const client = await inMemory();
    ask.mockClear();
    ask.mockResolvedValueOnce({ status: "not-found", message: "No site is open." });

    expect((await client.listResources()).resources).toEqual([
      expect.objectContaining({ uri: "webforge://catalogue", mimeType: "application/json" }),
    ]);
    const [content] = (await client.readResource({ uri: "webforge://catalogue" })).contents;
    const resource = JSON.parse((content as { text: string }).text) as {
      styleFields: Record<string, { kind: string }>;
      valueSchemas: Record<string, unknown>;
      components: Record<
        string,
        { place: string; fields: Record<string, { kind: string; schema?: unknown }> }
      >;
    };
    const catalogue = resource.components;
    expect(catalogue.Hero).toMatchObject({ place: "section" });
    // The styling fields types share, once (#1250).
    expect(resource.styleFields.lookFont).toMatchObject({ kind: expect.any(String) });
    // A link's value schema, once, where its fields' $ref points (#1480).
    expect(resource.valueSchemas.link).toMatchObject({ oneOf: expect.any(Array) });
    expect(catalogue.Hero?.fields.buttonLink?.schema).toMatchObject({
      $ref: "webforge://catalogue#/valueSchemas/link",
    });
    // Not what AI apps can't add: the Header, the Footer and Custom Code.
    expect(catalogue.Header).toBeUndefined();
    expect(
      Object.values(catalogue).some((type) =>
        Object.values(type.fields).some(({ kind }) => kind === "code"),
      ),
    ).toBe(false);
    await expect(client.readResource({ uri: "webforge://site" })).rejects.toThrow(
      "There is no such resource.",
    );
    // The open site was asked for its list, and the other address asked of no one.
    expect(ask.mock.calls.map((call: unknown[]) => call[0])).toEqual([
      { kind: "query", name: RESOURCE_QUERY, input: { uri: "webforge://catalogue" } },
    ]);
  });

  it("reads the catalogue from the open site, its own components included (#2158)", async () => {
    const client = await inMemory();
    ask.mockResolvedValueOnce({ status: "done", data: '{"components":{"Extra":{}}}' });

    const [content] = (await client.readResource({ uri: "webforge://catalogue" })).contents;

    expect((content as { text: string }).text).toBe('{"components":{"Extra":{}}}');
    expect(ask).toHaveBeenCalledWith(
      { kind: "query", name: RESOURCE_QUERY, input: { uri: "webforge://catalogue" } },
      { answeredBy: "window", savesVersionFirst: false },
      expect.anything(),
    );
  });

  it("fails a read of the catalogue while the window can't answer, to be tried again (C1)", async () => {
    const client = await inMemory();
    // Webforge's own list would leave out the site's own components, so it isn't the answer.
    ask.mockResolvedValueOnce({ status: "busy", message: "The editor is busy. Try again." });

    await expect(client.readResource({ uri: "webforge://catalogue" })).rejects.toThrow(
      "The editor is busy. Try again.",
    );
  });

  it("answers what didn't happen as an error, and a tool it doesn't have without asking", async () => {
    const client = await inMemory();
    ask.mockResolvedValueOnce({ status: "declined", message: "The person said no." });

    const declined = await client.callTool({ name: "setThemeTokens", arguments: { tokens: {} } });
    const unknown = await client.callTool({ name: "publish", arguments: {} });

    expect(declined.isError).toBe(true);
    expect(unknown).toMatchObject({ isError: true });
    expect(ask).toHaveBeenCalledOnce();
  });
});
