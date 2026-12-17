import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ipcEvents } from "../shared/ipc-contract.js";

// The events registry (#2314), checked against the domains' modules on disk: `shared/` can't
// read the disk, so the check lives here.

/** Every domain's module, by file: `shared/ipc/app.ts`'s exports under `app`. */
async function domainModules(): Promise<Record<string, Record<string, unknown>>> {
  const files = readdirSync(new URL("../shared/ipc/", import.meta.url)).filter(
    (file) => file.endsWith(".ts") && !file.endsWith(".test.ts"),
  );
  return Object.fromEntries(
    await Promise.all(
      files.map(
        async (file): Promise<[string, Record<string, unknown>]> => [
          file.replace(/\.ts$/, ""),
          await import(`../shared/ipc/${file.replace(/\.ts$/, ".js")}`),
        ],
      ),
    ),
  );
}

/** Each `<domain>Events` record a domain's module exports, by its domain. */
function eventsExported(modules: Record<string, Record<string, unknown>>) {
  return Object.entries(modules).flatMap(([domain, exports]) =>
    Object.entries(exports)
      .filter(([name]) => name.endsWith("Events"))
      .map(([name, events]) => ({ domain, name, events })),
  );
}

/** What's wrong with `registry` against the domains' modules: none when it lists them all. */
function registryFaults(
  registry: Record<string, unknown>,
  modules: Record<string, Record<string, unknown>>,
): string[] {
  const listed = new Set(Object.values(registry));
  const missing = eventsExported(modules)
    .filter(({ events }) => !listed.has(events))
    .map(({ domain, name }) => `${domain}: ${name} isn't in ipcEvents`);
  const wrong = Object.entries(registry)
    .filter(([domain, events]) => modules[domain]?.[`${domain}Events`] !== events)
    .map(([domain]) => `${domain}: ipcEvents.${domain} isn't ./ipc/${domain}.ts's ${domain}Events`);
  return [...missing, ...wrong];
}

describe("the events registry (#2314)", () => {
  it("lists every domain's events, each under its own domain", async () => {
    expect(registryFaults(ipcEvents, await domainModules())).toEqual([]);
  });

  it("names a domain's events left out, and an entry with no events behind it", async () => {
    const modules = await domainModules();
    const { app: _left, ...withoutApp } = ipcEvents;
    expect(registryFaults(withoutApp, modules)).toEqual(["app: appEvents isn't in ipcEvents"]);
    expect(registryFaults({ ...ipcEvents, fonts: ipcEvents.app }, modules)).toEqual([
      "fonts: ipcEvents.fonts isn't ./ipc/fonts.ts's fontsEvents",
    ]);
  });

  it("gives every event a channel of its own", () => {
    const channels = Object.values(ipcEvents).flatMap((events) =>
      Object.values(events).map(({ channel }) => channel),
    );
    expect(new Set(channels).size).toBe(channels.length);
  });
});
