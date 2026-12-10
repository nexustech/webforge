import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/no-hand-built-ipc.grit", import.meta.url));

/** Each probe: the lines of a main test, and whether the plugin reports them (#1981). */
const PROBES: GritProbes = [
  // Fakes of ipcMain, as main's tests built them.
  [
    [
      "const ipc = { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) };",
    ],
    true,
  ],
  [["const ipc = { handle: () => undefined };"], true],
  [["const ipc = { handle: (channel: string) => channels.push(channel) };"], true],
  [["const ipc = { handle: vi.fn() };"], true],
  [["const ipc = { handle: vi.fn((channel: string) => channel) };"], true],
  [["const ipc = { handle: function (channel: string) { return channel; } };"], true],
  [["const ipc = { handle: async (channel: string) => channel };"], true],
  [["const ipc = { handle: vi.fn().mockImplementation((channel: string) => channel) };"], true],
  [["const ipc = { handle: vi.fn<Handler>() };"], true],
  [["const ipc = { handle: vi.fn<Handler>((channel: string) => channel) };"], true],
  [
    ["const ipc = { handle: vi.fn<Handler>().mockImplementation((channel: string) => channel) };"],
    true,
  ],
  [["const ipc = { handle() { return undefined; } };"], true],
  [
    [
      "const ipc = {",
      "  handle(channel: string, handler: Handler) {",
      "    handlers.set(channel, handler);",
      "  },",
      "};",
    ],
    true,
  ],
  // A handle made beforehand, given to a feature's register as `{ handle }`.
  [["const handle = vi.fn();", "feature.register?.({ handle }, () => true);"], true],
  [["const handle = vi.fn();", "feature.register!({ handle }, () => true);"], true],
  [["const handle = vi.fn();", "register({ handle }, () => true);"], true],
  // A handle that's a value: a sign-in's, in test data, or a schema.
  [['const account = { handle: "rosa" };'], false],
  [['const signedIn = { status: "signed-in", handle: { name: "rosa" } };'], false],
  [["const schema = { handle: handleSchema };"], false],
  [['const handle = "rosa";', 'invoke("netlify:check-access", "s", { handle }, "r");'], false],
  [["const handler = vi.fn();", "register({ handler }, () => true);"], false],
  // Fakes of Electron's protocol.handle, which fakeIpc() doesn't replace.
  [["const session = { protocol: { handle: vi.fn() } };"], false],
  [["const deps = { protocol: () => ({ handle: vi.fn() }) };"], false],
  [["const session = { protocol: { handle(scheme: string) { return scheme; } } };"], false],
  [["const handle = vi.fn();", "feature.register?.({ protocol: { handle } }, () => true);"], false],
  // A function's type, not a function.
  [["type Ipc = { handle: (channel: string) => void };"], false],
  [["const take = (ipc: { handle: (channel: string) => void }) => ipc;"], false],
  // What the helper gives.
  [["const { ipc } = fakeIpc();"], false],
];

/** What the probes use, declared. */
const DECLARATIONS = [
  "type Handler = (event: unknown, ...args: unknown[]) => unknown;",
  "declare const handlers: Map<string, Handler>;",
  "declare const channels: string[];",
  "declare const vi: { fn<T>(f?: unknown): { mockImplementation(f: unknown): unknown } };",
  "declare const handleSchema: unknown;",
  "declare function fakeIpc(): { ipc: unknown };",
  "declare const feature: { register?(ipc: unknown, trusted: unknown): void };",
  "declare function register(ipc: unknown, trusted: unknown): void;",
  "declare function invoke(...args: unknown[]): void;",
];

const folder = tempDirForFile("hand-built-ipc-");

describe("the Biome plugin against hand-built fakes of ipcMain (#1981)", () => {
  it("reports a fake's handle function, and leaves a handle that holds a value", () => {
    expect(reportedProbes(plugin, PROBES, DECLARATIONS, folder)).toEqual(refusedProbes(PROBES));
  }, 30_000);
});
