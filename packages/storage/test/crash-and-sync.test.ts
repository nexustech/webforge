import { createHash } from "node:crypto";
import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { TYPESCRIPT_HOOK } from "@webforge/test-utils";
import { scaledTestTimeout, tempDirFactory } from "@webforge/test-utils/vitest";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { ProjectFileError, ProjectStore } from "../src/index.js";
import { startChildWriter } from "./support/child-writer.js";
import { collectGarbageAt } from "./support/collect-garbage.js";

// Timeouts (#1052): these tests start writers in processes of their own and kill them, round after
// round, and write megabytes each time: seconds alone, and far longer on a busy disk.

// Integration tests with a real writer process (support/writer.ts) that commits in a loop and is
// killed abruptly, as a crash or a forced quit would (engineering standards §5, ADR 0003).

const tempDir = tempDirFactory();

function createProject(): string {
  const path = join(tempDir(), "site.wforge");
  ProjectStore.create(path, { name: "Crash test" }).close();
  return path;
}

function seqOf(store: ProjectStore, id: string): unknown {
  const content = store.readDocument(id)?.content;
  return typeof content === "object" && content !== null && "seq" in content
    ? content.seq
    : undefined;
}

describe("crash safety", () => {
  it(
    "opens after the writer is killed mid-write and loses at most the unfinished commit",
    async () => {
      // The first round kills the writer inside a transaction by design (#2331): it stops in its
      // third commit's asset, its blob written and its row not, and says so. A kill timed by a delay
      // alone rarely lands inside one where fsync costs nothing (a tmpfs, as CI's unit tests use).
      // The others kill it at whatever moment a delay gives, between commits or inside one, as a
      // crash would.
      const rounds = [
        { hold: true, delayMs: 0 },
        ...[0, 15, 40, 80, 150].map((delayMs) => ({ hold: false, delayMs })),
      ];
      let killedMidTransaction = 0;
      for (const { hold, delayMs } of rounds) {
        const path = createProject();
        const writer = startChildWriter(path, TYPESCRIPT_HOOK, "commits", hold ? 3 : undefined);
        await writer.waitForCommits(2);
        if (hold) await writer.waitForHold();
        else await new Promise((resolve) => setTimeout(resolve, delayMs));
        await writer.kill();
        // A hot journal means the kill interrupted a transaction that SQLite must roll back.
        if (existsSync(`${path}-journal`)) {
          killedMidTransaction += 1;
        } else {
          expect(
            hold,
            "the hold must land inside putAsset's transaction: see ProjectStore.putAsset's order",
          ).toBe(false);
        }

        const store = ProjectStore.open(path);
        const seq = seqOf(store, "menu");
        // Every commit the writer saw return is on disk; the one in flight may or may not be.
        expect(seq).toBeGreaterThanOrEqual(writer.lastAcknowledged());
        expect(seq).toBeLessThanOrEqual(writer.lastAcknowledged() + 1);
        // Both documents of a commit land together.
        expect(seqOf(store, "page:home")).toBe(seq);
        // An asset never points at a blob that isn't there.
        const asset = store.readAsset("photo");
        expect(asset === undefined ? undefined : store.readBlob(asset.hash)).toBeDefined();
        // A kill before the journal header was finished leaves a journal SQLite ignores (not
        // "hot"); the next write transaction removes it.
        store.commit([{ type: "put", id: "code", kind: "code", content: true }]);
        store.close();
        expect(existsSync(`${path}-journal`)).toBe(false);
      }
      // Proves the rounds above really interrupted a write, not only idle moments.
      expect(killedMidTransaction).toBeGreaterThan(0);
    },
    scaledTestTimeout(120_000),
  );

  it(
    "opens after the storage writer is killed mid-import, keeping every import it finished (R13b)",
    async () => {
      // As support/site-file-writer.ts makes them.
      const blobOf = (seq: number) => new Uint8Array(2 * 1024 * 1024).fill(seq % 251);
      const hash = (seq: number) => createHash("sha256").update(blobOf(seq)).digest("hex");
      // The first round kills the writer inside an import's transaction by design (#1355): the
      // writer stops there, its bytes written and its asset not, and says so. The others kill it at
      // whatever moment a delay gives, between imports or inside one, as a crash would.
      const rounds = [
        { hold: true, delayMs: 0 },
        ...[0, 60].map((delayMs) => ({ hold: false, delayMs })),
      ];
      for (const { hold, delayMs } of rounds) {
        const path = createProject();
        const writer = startChildWriter(path, TYPESCRIPT_HOOK, "imports", hold ? 3 : undefined);
        await writer.waitForCommits(2);
        if (hold) await writer.waitForHold();
        else await new Promise((resolve) => setTimeout(resolve, delayMs));
        await writer.kill();
        // The kill left a transaction for SQLite to roll back.
        if (hold) {
          expect(writer.lastAcknowledged()).toBe(2);
          expect(existsSync(`${path}-journal`)).toBe(true);
        }

        // Opens (the half-written import rolled back, the fingerprint matching), with every import
        // the writer saw return: its bytes and its asset.
        const store = ProjectStore.open(path);
        for (let seq = 1; seq <= writer.lastAcknowledged(); seq += 1) {
          expect(store.readAsset(`photo-${seq}`)?.hash, `import ${seq}`).toBe(hash(seq));
          expect(store.hasBlob(hash(seq)), `import ${seq}`).toBe(true);
        }
        if (hold) {
          // The import killed inside its transaction left nothing: its bytes were rolled back too.
          expect(store.readAsset("photo-3")).toBeUndefined();
          expect(store.hasBlob(hash(3))).toBe(false);
        }
        // No page names them, so garbage collection removes them all, and the file still opens.
        collectGarbageAt(path);
        expect(store.hasBlob(hash(1))).toBe(false);
        store.close();
        ProjectStore.open(path).close();
      }
    },
    scaledTestTimeout(120_000),
  );
});

describe("cloud-synced folders", () => {
  it(
    "never yields a copy that opens with inconsistent content, even mid-write",
    async () => {
      // A sync client (OneDrive, Dropbox) copies the .wforge while Webforge is writing. With the
      // rollback journal a copy taken during a commit can be torn; it must then fail the integrity
      // check on open instead of opening with half a commit.
      const path = createProject();
      const writer = startChildWriter(path, TYPESCRIPT_HOOK);
      await writer.waitForCommits(2);
      const copyDir = tempDir();
      const copies: string[] = [];
      // 30 copies: the writer grows the file with every commit, so each later copy is larger to copy
      // and to integrity-check. Locally a third to a half of them are torn and refused (#392).
      while (copies.length < 30) {
        const copy = join(copyDir, `copy-${copies.length}.wforge`);
        copyFileSync(path, copy);
        copies.push(copy);
        await new Promise((resolve) => setTimeout(resolve, copies.length % 7));
      }
      await writer.kill();

      let opened = 0;
      for (const copy of copies) {
        let store: ProjectStore;
        try {
          store = ProjectStore.open(copy);
        } catch (error) {
          expect(error).toBeInstanceOf(ProjectFileError);
          continue;
        }
        expect(seqOf(store, "page:home")).toBe(seqOf(store, "menu"));
        store.close();
        opened += 1;
      }
      expect(opened).toBeGreaterThan(0);
      // The project itself is unharmed.
      const store = ProjectStore.open(path);
      expect(seqOf(store, "menu")).toBeGreaterThanOrEqual(writer.lastAcknowledged());
      store.close();
      // 60 copies took 80–132 s on CI's macOS runners (#392); with 30 the file took 12 s there.
    },
    scaledTestTimeout(120_000),
  );

  it("keeps every commit in the .wforge itself, unlike WAL (why we use the rollback journal)", () => {
    // Copying only the .wforge while it is open (what a sync client, e-mail or a USB stick sees)
    // must include all committed work. In WAL mode recent commits live in the -wal side file.
    const rowsInCopy = (journalMode: "DELETE" | "WAL"): number => {
      const dir = tempDir();
      const path = join(dir, "db.sqlite");
      const db = new Database(path);
      db.pragma(`journal_mode = ${journalMode}`);
      db.exec("CREATE TABLE edits (n INTEGER)");
      const insert = db.prepare("INSERT INTO edits VALUES (?)");
      for (let n = 0; n < 10; n += 1) {
        insert.run(n);
      }
      copyFileSync(path, join(dir, "copy.sqlite"));
      db.close();

      const copy = new Database(join(dir, "copy.sqlite"), { readonly: true });
      try {
        const tables = copy.prepare("SELECT count(*) FROM sqlite_schema").pluck().get();
        return tables === 0 ? 0 : Number(copy.prepare("SELECT count(*) FROM edits").pluck().get());
      } finally {
        copy.close();
      }
    };

    expect(rowsInCopy("DELETE")).toBe(10);
    expect(rowsInCopy("WAL")).toBe(0);
  });
});
