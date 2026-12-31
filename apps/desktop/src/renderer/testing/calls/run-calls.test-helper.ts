import { describe, expect, it } from "vitest";
import type { IpcEntry } from "../../../shared/ipc-api.js";
import { judge } from "./call-judge.test-helper.js";
import type { CallRow } from "./call-row.test-helper.js";

/**
 * Tries each covered call of `rows` from each place its row names (#3100): `channels` are the
 * calls' contracts. A domain's `<domain>.test.tsx` runs it, so its entries are tried apart from the
 * other domains'; `call-table.test.ts` fails for a domain with entries that no file tries.
 */
export function describeCalls<Calls extends Readonly<Record<string, IpcEntry>>>(
  domain: string,
  channels: Calls,
  rows: { readonly [Method in keyof Calls]: CallRow },
): void {
  describe(`${domain}: every call somebody waits for says when it goes wrong (#3100)`, () => {
    for (const [method, contract] of Object.entries(channels)) {
      const row: CallRow | undefined = rows[method];
      if (typeof row !== "object" || !("covered" in row)) continue;
      for (const entry of row.covered) {
        it(`${domain}.${method}: ${entry.name}`, async () => {
          expect(await judge(entry, method, contract)).toEqual([]);
        });
      }
    }
  });
}
