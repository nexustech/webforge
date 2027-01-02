import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createUnsettledPublishes,
  type UnsettledPublish,
  unsettledKey,
} from "./unsettled-publishes.js";

const tempDir = tempDirFactory("webforge-unsettled-");
const SITE = "8f7c2a9e-1b3d-4e5f-9a7b-2c4d6e8f0a1b";
const OTHER = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";
const HERE = "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10";
const START = Date.parse("2027-01-02T10:00:00.000Z");
const DAY = 24 * 60 * 60_000;
const at = (days: number) => new Date(START + days * DAY).toISOString();

const host = (more: Partial<Extract<UnsettledPublish, { to: "web-host" }>> = {}) => ({
  to: "web-host" as const,
  projectId: SITE,
  destinationId: HERE,
  sentAt: at(0),
  website: "a".repeat(64),
  ...more,
});
const deploy = (deployId: string) => ({
  to: "netlify" as const,
  projectId: SITE,
  destinationId: HERE,
  sentAt: at(0),
  siteId: "site-1",
  deployId,
  how: "publish" as const,
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the publishes nobody heard the end of (#3178, #3233)", () => {
  it("keeps each deploy, and the last to each web host, for its site and in the next run", async () => {
    const dir = tempDir();
    const now = () => new Date(START);
    const kept = createUnsettledPublishes({ dir, now });
    expect(await kept.isEmpty()).toBe(true);
    await kept.add(deploy("d-1"));
    await kept.add(deploy("d-2"));
    await kept.add(host());
    await kept.add(host({ sentAt: at(0.5), republished: true }));
    await kept.add(host({ projectId: OTHER }));

    const mine = [deploy("d-1"), deploy("d-2"), host({ sentAt: at(0.5), republished: true })];
    expect(await kept.of(SITE)).toEqual(mine);
    const next = createUnsettledPublishes({ dir, now });
    expect(await next.of(SITE)).toEqual(mine);
    expect(await next.isEmpty()).toBe(false);

    await next.drop(unsettledKey(deploy("d-1")));
    expect(await next.of(SITE)).toEqual(mine.slice(1));
    expect(await next.of(OTHER)).toHaveLength(1);
  });

  it("forgets one after thirty days, and the oldest past a hundred", async () => {
    let time = START;
    const kept = createUnsettledPublishes({ dir: tempDir(), now: () => new Date(time) });
    for (let n = 0; n < 101; n++) await kept.add(deploy(`d-${n}`));
    const all = await kept.of(SITE);
    expect(all).toHaveLength(100);
    expect(all[0]).toEqual(deploy("d-1"));
    time = START + 30 * DAY;
    expect(await kept.of(SITE)).toEqual([]);
  });

  it("reads a damaged file as empty, and starts it again", async () => {
    const dir = tempDir();
    const file = join(dir, "unsettled-publishes.json");
    writeFileSync(file, '{"version":1,"publishes":[{"to":"elsewhere"}]}');
    const kept = createUnsettledPublishes({ dir, now: () => new Date(START) });
    expect(await kept.of(SITE)).toEqual([]);
    await kept.add(host());
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ version: 1, publishes: [host()] });
  });

  it("never stops a publish: a file that can't be read or written is logged by its code", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fails = async () => {
      throw Object.assign(new Error("no"), { code: "EIO" });
    };
    const files = { readFile: fails, writeFile: fails, rename: fails, mkdir: fails };
    const kept = createUnsettledPublishes({ dir: tempDir(), files });
    expect(await kept.of(SITE)).toEqual([]);
    await kept.add(host());
    await kept.idle();
    expect(error).toHaveBeenCalled();
  });
});
