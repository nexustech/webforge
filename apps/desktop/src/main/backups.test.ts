import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { createSite } from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBackups, KeepCopyError, NotPutBackError } from "./backups.js";

// A write-protected file can't be replaced or deleted, as in the app on Windows (#2468): Linux and
// macOS allow both, and the Node the tests run in deletes one where Electron's refuses.
const disk = vi.hoisted(() => ({
  full: false,
  /** Whether another program holds a file, so this rename fails (#3164). */
  held: (_from: string, _to: string): boolean => false,
  /** A network drive that doesn't say which file is which. */
  nameless: false,
}));
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  const refuseProtected = (path: string) => {
    const mode = fs.statSync(path, { throwIfNoEntry: false })?.mode ?? 0o200;
    if ((mode & 0o200) === 0) throw Object.assign(new Error("EPERM"), { code: "EPERM" });
  };
  return {
    ...fs,
    // A disk that fills part-way through a copy.
    writeSync: (fd: number, bytes: Buffer, offset: number, length: number) => {
      if (!disk.full) return fs.writeSync(fd, bytes, offset, length);
      fs.writeSync(fd, bytes, offset, 1);
      throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
    },
    statSync: (path: string, options?: Parameters<typeof fs.statSync>[1]) => {
      const info = fs.statSync(path, options);
      return disk.nameless && options?.bigint === true
        ? Object.assign(info ?? {}, { ino: 0n })
        : info;
    },
    renameSync: (from: string, to: string) => {
      refuseProtected(to);
      if (disk.held(from, to)) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
      fs.renameSync(from, to);
    },
    rmSync: (path: string, options?: Parameters<typeof fs.rmSync>[1]) => {
      refuseProtected(path);
      fs.rmSync(path, options);
    },
  };
});

const tempDir = tempDirFactory("webforge-backups-");
let dir: string;
let sitePath: string;
let store: ProjectStore;
let clock: Date;

const site = createSite({
  name: "Bakery",
  language: "en",
  homeTitle: "Home",
  notFoundTitle: "404",
});

beforeEach(() => {
  dir = tempDir();
  sitePath = join(dir, "sites", "Bakery.wforge");
  mkdirSync(join(dir, "sites"));
  store = ProjectStore.create(sitePath, { name: "Bakery" });
  store.saveSite(site);
  clock = new Date("2026-10-20T15:30:00.000Z");
});

afterEach(() => {
  store.close();
});

function backups(keep?: number) {
  return createBackups({
    root: join(dir, "backups"),
    now: () => clock,
    ...(keep === undefined ? {} : { keep }),
  });
}

/** Every file below the backups folder, as paths relative to it. */
function backupTree(): string[] {
  return readdirSync(join(dir, "backups"), { recursive: true, encoding: "utf8" });
}

describe("createBackups", () => {
  it("copies the open site into its own folder, named by the time it was taken", async () => {
    const backup = await backups().take(store, sitePath);

    expect(dirname(dirname(backup.path))).toBe(join(dir, "backups", store.info.projectId));
    expect(backup.path.endsWith("20261020-153000-000.wforge")).toBe(true);
    expect(backup.takenAt).toEqual(clock);
    const copy = ProjectStore.open(backup.path, { readOnly: true });
    expect(copy.readSite()).toEqual(site);
    copy.close();
  });

  it("keeps the newest backups only", async () => {
    const rolling = backups(3);
    for (let minute = 0; minute < 5; minute += 1) {
      clock = new Date(Date.UTC(2026, 9, 20, 15, minute));
      await rolling.take(store, sitePath);
    }

    expect(rolling.list(sitePath).map((backup) => backup.takenAt.getUTCMinutes())).toEqual([
      4, 3, 2,
    ]);
  });

  it("names two backups in the same millisecond apart", async () => {
    const twice = backups();
    const first = await twice.take(store, sitePath);
    const second = await twice.take(store, sitePath);

    expect(second.path).not.toBe(first.path);
  });

  it("lists a damaged site's backups newest first, without opening it", async () => {
    const all = backups();
    await all.take(store, sitePath);
    clock = new Date("2026-10-20T16:00:00.000Z");
    await all.take(store, sitePath);
    store.close();
    writeFileSync(sitePath, "damaged");

    expect(all.list(sitePath).map((backup) => backup.takenAt.toISOString())).toEqual([
      "2026-10-20T16:00:00.000Z",
      "2026-10-20T15:30:00.000Z",
    ]);
    store = ProjectStore.create(join(dir, "other.wforge"), { name: "Other" });
  });

  it("keeps the backups of two copies of one site apart (they share a project id)", async () => {
    const all = backups();
    await all.take(store, sitePath);
    store.close();
    const copyPath = join(dir, "sites", "Bakery v2.wforge");
    copyFileSync(sitePath, copyPath);
    store = ProjectStore.open(copyPath);
    clock = new Date("2026-10-20T17:00:00.000Z");
    await all.take(store, copyPath);

    expect(all.list(sitePath).map((backup) => backup.takenAt.getUTCHours())).toEqual([15]);
    expect(all.list(copyPath).map((backup) => backup.takenAt.getUTCHours())).toEqual([17]);
  });

  it("lists nothing for another site or a missing backups folder, and skips other files", async () => {
    const all = backups();
    expect(all.list(sitePath)).toEqual([]);

    await all.take(store, sitePath);
    writeFileSync(join(dir, "backups", "notes.txt"), "");
    const folder = dirname((all.list(sitePath)[0] ?? { path: "" }).path);
    writeFileSync(join(folder, "notes.txt"), "");

    expect(all.list(join(dir, "sites", "Other.wforge"))).toEqual([]);
    expect(all.list(sitePath)).toHaveLength(1);
  });

  it("stores no path or site name, only a hash of the path", async () => {
    await backups().take(store, sitePath);

    for (const entry of backupTree()) {
      expect(entry).not.toContain("Bakery");
      expect(entry).not.toContain("sites");
    }
  });

  it("removes backups that were left unfinished an hour ago, not running ones", async () => {
    const all = backups();
    const first = await all.take(store, sitePath);
    const folder = dirname(first.path);
    const stale = join(folder, ".old.wforge.a.tmp");
    const fresh = join(folder, ".new.wforge.b.tmp");
    writeFileSync(stale, "half");
    writeFileSync(fresh, "half");
    const twoHoursAgo = new Date(clock.getTime() - 2 * 60 * 60 * 1_000);
    utimesSync(stale, twoHoursAgo, twoHoursAgo);
    utimesSync(fresh, clock, clock);

    await all.take(store, sitePath);

    expect(existsSync(stale)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  });

  it("restores a backup in place and keeps the damaged file next to it", async () => {
    const all = backups();
    const backup = await all.take(store, sitePath);
    store.close();
    writeFileSync(sitePath, "damaged");
    clock = new Date("2026-10-21T09:00:00.000Z");

    const { aside: damaged } = all.restore(backup.path, sitePath);

    expect(damaged).toBe(join(dir, "sites", "Bakery (damaged 20261021-090000-000).wforge"));
    expect(existsSync(damaged ?? "")).toBe(true);
    store = ProjectStore.open(sitePath);
    expect(store.readSite()).toEqual(site);
  });

  it("leaves the damaged file where it was when the backup can't be copied", () => {
    store.close();
    writeFileSync(sitePath, "damaged");

    expect(() => backups().restore(join(dir, "missing.wforge"), sitePath)).toThrow();

    expect(readdirSync(join(dir, "sites"))).toEqual(["Bakery.wforge"]);
    store = ProjectStore.create(join(dir, "other.wforge"), { name: "Other" });
  });

  describe("a restore that doesn't work out (#3164)", () => {
    const sites = () => readdirSync(join(dir, "sites")).sort();
    const ASIDE = "Bakery (before restoring 20261021-090000-000).wforge";
    let backup: string;
    let whole: Buffer;

    beforeEach(async () => {
      backup = (await backups().take(store, sitePath)).path;
      whole = readFileSync(backup);
      store.close();
      writeFileSync(sitePath, "the site's own file");
      clock = new Date("2026-10-21T09:00:00.000Z");
    });
    afterEach(() => {
      disk.held = () => false;
      disk.nameless = false;
      // Whatever became of the restore, the backup is still in its folder.
      expect(readFileSync(backup).equals(whole)).toBe(true);
      store = ProjectStore.create(join(dir, "other.wforge"), { name: "Other" });
    });

    it("names the file set aside for what it is, and puts it back when undone", () => {
      const restored = backups().restore(backup, sitePath, "refused");
      expect(sites()).toEqual([ASIDE, "Bakery.wforge"]);
      expect(basename(restored.aside ?? "")).toBe(ASIDE);

      restored.undo();

      expect(sites()).toEqual(["Bakery.wforge"]);
      expect(readFileSync(sitePath, "utf8")).toBe("the site's own file");
    });

    it("leaves the site's file in its place when a backup can't take it", () => {
      for (const step of ["aside", "in place"]) {
        disk.held = (from, to) =>
          step === "aside"
            ? from === sitePath
            : to === sitePath && /restoring/.test(from) && /tmp$/.test(from);
        expect(() => backups().restore(backup, sitePath, "refused")).toThrow("EBUSY");
        expect(sites()).toEqual(["Bakery.wforge"]);
        expect(readFileSync(sitePath, "utf8")).toBe("the site's own file");
      }
    });

    it("says where the site's file is when it can't go back, as a backup couldn't take its place", () => {
      disk.held = (_from, to) => to === sitePath;
      expect(() => backups().restore(backup, sitePath, "refused")).toThrow(NotPutBackError);
      expect(readFileSync(join(dir, "sites", ASIDE), "utf8")).toBe("the site's own file");
      // And leaves no hidden copy of the backup.
      expect(sites()).toEqual([ASIDE]);
    });

    it("restores a backup when the site's file has gone by then, and undoes only that", () => {
      rmSync(sitePath);
      const restored = backups().restore(backup, sitePath, "damaged");
      expect(restored.aside).toBeUndefined();
      expect(sites()).toEqual(["Bakery.wforge"]);
      expect(readFileSync(sitePath).equals(whole)).toBe(true);

      restored.undo();
      expect(sites()).toEqual([]);
    });

    it("deletes nothing it can't tell is its own copy, on a drive that doesn't say", () => {
      disk.nameless = true;
      const kept = backups().restore(backup, sitePath);
      kept.undo();
      expect(readFileSync(sitePath, "utf8")).toBe("the site's own file");

      rmSync(sitePath);
      backups().restore(backup, sitePath).undo();
      expect(sites()).toEqual(["Bakery.wforge"]);
    });

    it("leaves nothing behind when a backup can't take the place of a file that has gone", () => {
      rmSync(sitePath);
      disk.held = (_from, to) => to === sitePath;
      expect(() => backups().restore(backup, sitePath)).toThrow("EBUSY");
      expect(sites()).toEqual([]);
    });

    it("puts the site's file back when the restored copy has gone by then", () => {
      const restored = backups().restore(backup, sitePath, "refused");
      rmSync(sitePath);

      restored.undo();
      expect(sites()).toEqual(["Bakery.wforge"]);
      expect(readFileSync(sitePath, "utf8")).toBe("the site's own file");
    });

    it.each([true, false])(
      "never moves or deletes a file another program put there since (the site's own kept: %s)",
      (own) => {
        if (!own) rmSync(sitePath);
        const restored = backups().restore(backup, sitePath, "refused");
        rmSync(sitePath);
        writeFileSync(sitePath, "another program's file");

        if (own) expect(() => restored.undo()).toThrow(NotPutBackError);
        else restored.undo();

        expect(readFileSync(sitePath, "utf8")).toBe("another program's file");
        expect(sites()).toEqual(own ? [ASIDE, "Bakery.wforge"] : ["Bakery.wforge"]);
      },
    );

    it.each([
      [
        "the restored copy can't be moved",
        (from: string, _to: string) => from === sitePath,
        "Bakery.wforge",
      ],
      [
        "the site's file can't be moved",
        (from: string, _to: string) => from.endsWith(ASIDE),
        "Bakery.wforge",
      ],
      [
        "neither can take its place",
        (_from: string, to: string) => to === sitePath,
        ".Bakery.wforge.restored.tmp",
      ],
    ])("deletes nothing when undoing fails: %s", (_how, held, copy) => {
      const restored = backups().restore(backup, sitePath, "refused");
      disk.held = held;

      let error: unknown;
      try {
        restored.undo();
      } catch (thrown) {
        error = thrown;
      }

      expect(error).toBeInstanceOf(NotPutBackError);
      expect((error as NotPutBackError).path).toBe(join(dir, "sites", ASIDE));
      expect(readFileSync(join(dir, "sites", ASIDE), "utf8")).toBe("the site's own file");
      // The restored copy too: back in its place if it can be, or under its temporary name.
      expect(sites().filter((name) => name !== ASIDE)).toEqual([copy]);
      expect(readFileSync(join(dir, "sites", copy)).equals(whole)).toBe(true);
    });
  });
});

describe("the copy kept from before an update (#1525)", () => {
  const OLD = { fileFormat: 1, siteFormat: 11 };
  const NEWER = { fileFormat: 2, siteFormat: 22 };

  it("keeps the file byte for byte by the site's id, apart from the rolling backups", async () => {
    const backed = backups(2);
    const original = readFileSync(sitePath);

    const kept = backed.keepBeforeUpdate(sitePath, store.info.projectId, OLD);

    expect(readFileSync(kept.path).equals(original)).toBe(true);
    expect(dirname(kept.path)).toBe(join(dir, "backups", store.info.projectId));
    expect(basename(kept.path)).toMatch(/^before-update-[0-9a-f]{12}-format-1-site-11\.wforge$/);
    expect(kept).toMatchObject({ fileFormat: 1, siteFormat: 11, size: original.length });
    // Never counted, pruned or restored with the rolling backups.
    for (let index = 0; index < 4; index++) {
      clock = new Date(clock.getTime() + 60_000);
      await backed.take(store, sitePath);
    }
    expect(backed.list(sitePath)).toHaveLength(2);
    expect(backed.list(sitePath).some((backup) => backup.path === kept.path)).toBe(false);
    expect(existsSync(kept.path)).toBe(true);
  });

  it("keeps one copy for each file of a site, which a later format change replaces", () => {
    const backed = backups();
    const id = store.info.projectId;
    expect(backed.keptBeforeUpdate(id, sitePath)).toBeUndefined();

    backed.keepBeforeUpdate(sitePath, id, OLD);
    // A later format change replaces this file's copy.
    const later = backed.keepBeforeUpdate(sitePath, id, NEWER);
    // A copy of the file made in Explorer or Finder has the same site id, and a copy of its own.
    clock = new Date(clock.getTime() + 60_000);
    const copied = join(dir, "sites", "Bakery copy.wforge");
    copyFileSync(sitePath, copied);
    const ofCopy = backed.keepBeforeUpdate(copied, id, OLD);

    expect(backed.keptBeforeUpdate(id, sitePath)).toEqual(later);
    expect(backed.keptBeforeUpdate(id, copied)).toEqual(ofCopy);
    expect(
      readdirSync(join(dir, "backups", id)).filter((name) => name.startsWith("before-update")),
    ).toHaveLength(2);
    // A file moved or renamed since: the site's newest copy, by when it was kept.
    expect(backed.keptBeforeUpdate(id, join(dir, "Moved.wforge"))).toEqual(ofCopy);
    expect(ofCopy.keptAt).toEqual(clock);
  });

  it("keeps a write-protected file's copy writable, so a later one can replace it (#2468)", () => {
    const backed = backups();
    const id = store.info.projectId;
    chmodSync(sitePath, 0o444);
    try {
      const kept = backed.keepBeforeUpdate(sitePath, id, OLD);
      expect(statSync(kept.path).mode & 0o200).toBe(0o200);
      expect(backed.keepBeforeUpdate(sitePath, id, OLD).path).toBe(kept.path);
    } finally {
      chmodSync(sitePath, 0o644);
    }
  });

  it("replaces a copy, or one cut short, that an earlier version kept protected (#2468)", () => {
    const backed = backups();
    const id = store.info.projectId;
    const { path } = backed.keepBeforeUpdate(sitePath, id, OLD);
    writeFileSync(path, "earlier");
    writeFileSync(`${path}.tmp`, "cut short");
    chmodSync(path, 0o444);
    chmodSync(`${path}.tmp`, 0o444);

    backed.keepBeforeUpdate(sitePath, id, OLD);

    expect(readFileSync(path).equals(readFileSync(sitePath))).toBe(true);
    expect(statSync(path).mode & 0o200).toBe(0o200);
    expect(existsSync(`${path}.tmp`)).toBe(false);
  });

  it("removes a protected copy in an earlier format (#2468)", () => {
    const backed = backups();
    const id = store.info.projectId;
    const earlier = backed.keepBeforeUpdate(sitePath, id, OLD);
    chmodSync(earlier.path, 0o444);

    backed.keepBeforeUpdate(sitePath, id, NEWER);

    expect(existsSync(earlier.path)).toBe(false);
  });

  it("says it couldn't keep the copy, and leaves the earlier one, when the copy fails", () => {
    const backed = backups();
    const earlier = backed.keepBeforeUpdate(sitePath, store.info.projectId, OLD);

    expect(() =>
      backed.keepBeforeUpdate(join(dir, "missing.wforge"), store.info.projectId, NEWER),
    ).toThrow(KeepCopyError);
    expect(existsSync(earlier.path)).toBe(true);
  });

  it("leaves the earlier copy whole, and no part of the new one, when the disk fills (#2468)", () => {
    const backed = backups();
    const id = store.info.projectId;
    const { path } = backed.keepBeforeUpdate(sitePath, id, OLD);
    const earlier = readFileSync(path);
    disk.full = true;
    try {
      expect(() => backed.keepBeforeUpdate(sitePath, id, OLD)).toThrow(KeepCopyError);
    } finally {
      disk.full = false;
    }

    expect(readFileSync(path).equals(earlier)).toBe(true);
    expect(existsSync(`${path}.tmp`)).toBe(false);
  });

  it("leaves no part-copied file behind when the copy can't be put in place", () => {
    const backed = backups();
    const folder = join(dir, "backups", store.info.projectId);
    // Something in the way of the copy's name, so the copy is made but can't be renamed into it.
    const inTheWay = backed.keepBeforeUpdate(sitePath, store.info.projectId, NEWER).path;
    rmSync(inTheWay);
    mkdirSync(inTheWay);

    expect(() => backed.keepBeforeUpdate(sitePath, store.info.projectId, NEWER)).toThrow(
      KeepCopyError,
    );
    expect(readdirSync(folder).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });
});
