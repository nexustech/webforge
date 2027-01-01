import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  createSite,
  type MediaId,
  pageDocumentId,
  SITE_FORMAT_VERSION,
  type SiteDoc,
  siteDocuments,
} from "@webforge/model";
import { ProjectStore } from "@webforge/storage";
import { sha256 } from "@webforge/storage/hash";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBackupCheck } from "./backup-check.js";
import { createBackupSchedule } from "./backup-schedule.js";
import { type BackupInfo, createBackups } from "./backups.js";
import type { ProjectSession } from "./project-session.js";
import { sessionForTest } from "./project-session.test-helper.js";
import {
  openOrRecover,
  type Recovery,
  type RecoveryChoice,
  type RecoveryQuestion,
} from "./recovery.js";
import { inlineSiteReaders } from "./site/site-readers.test-helper.js";

// Sites that won't open, or open with something damaged, through the real session, backups and
// recovery (#3164): a site's good backups outlive every try at opening it.

const tempDir = tempDirFactory("webforge-unreadable-");
const PHOTO = new Uint8Array(200_000).fill(0x5a);
const PHOTO_ID = "photo00000000000" as MediaId;
const site: SiteDoc = {
  ...createSite({ name: "Bakery", language: "en", homeTitle: "Home", notFoundTitle: "Oops" }),
  media: {
    [PHOTO_ID]: {
      id: PHOTO_ID,
      hash: sha256(PHOTO),
      name: "bread",
      fileName: "bread.png",
      kind: "image",
      mimeType: "image/png",
      width: 1,
      height: 1,
      alt: "",
    },
  },
};

let sitePath: string;
let session: ProjectSession;
let backups: ReturnType<typeof createBackups>;
/** The backups being taken, which an opening doesn't wait for. */
let taking: Promise<unknown>[];
let clock: number;

beforeEach(() => {
  const dir = tempDir();
  sitePath = join(dir, "Bakery.wforge");
  clock = Date.UTC(2026, 9, 20, 15);
  backups = createBackups({
    root: join(dir, "backups"),
    now: () => {
      clock += 60_000;
      return new Date(clock);
    },
  });
  taking = [];
  const take = vi.fn((...args: Parameters<typeof backups.take>) => {
    const taken = backups.take(...args);
    taking.push(taken);
    return taken;
  });
  session = sessionForTest();
  session.listen(createBackupSchedule({ take }));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(async () => {
  await session.close();
  vi.restoreAllMocks();
});

/** Opens the site's file as the app does, answering its boxes with `answers`, then Cancel. */
async function open(
  answers: RecoveryChoice[] = [],
  given: Partial<Recovery> = {},
  path = sitePath,
) {
  const asked: RecoveryQuestion[] = [];
  const result = await openOrRecover(session, path, {
    backups,
    check: createBackupCheck(inlineSiteReaders()),
    dialogs: {
      ask: async (question) => {
        asked.push(question);
        return answers.shift() ?? "cancel";
      },
      chooseBackup: async () => undefined,
      notPutBack: async () => undefined,
    },
    saveAgain: async () => "go",
    ...given,
  });
  await Promise.all(taking);
  return { result, asked };
}

/** Changes the site's file with `change`, outside the app. */
function changeFile(change: (store: ProjectStore) => void, path = sitePath): void {
  const store = ProjectStore.open(path);
  try {
    change(store);
  } finally {
    store.close();
  }
}

/** A whole file with a home page that isn't one, which this version refuses. */
const refuseContents = (store: ProjectStore) =>
  store.commit([{ type: "put", id: pageDocumentId(site.homePageId), kind: "page", content: {} }]);

/** Saved in the site format after this version's, in the same file format. */
const fromNewer = (store: ProjectStore) => {
  const stored = store.readDocument("site");
  store.commit([
    {
      type: "put",
      id: "site",
      kind: "site",
      content: { ...(stored?.content as object), formatVersion: SITE_FORMAT_VERSION + 1 },
    },
  ]);
};

/** Changes bytes in the middle of the photo, as a failing disk would: the file's pages stay whole. */
function damagePhoto(path: string): void {
  const bytes = readFileSync(path);
  const at = bytes.indexOf(Buffer.from(PHOTO.subarray(0, 2_000)));
  expect(at).toBeGreaterThan(0);
  bytes.fill(0, at + 500, at + 600);
  writeFileSync(path, bytes);
}

/** A site with one good backup, closed. */
async function siteWithBackup(): Promise<BackupInfo> {
  const store = ProjectStore.create(sitePath, { name: "Bakery" });
  store.saveSite(site);
  store.putAsset({
    mediaId: PHOTO_ID,
    data: PHOTO,
    mime: "image/png",
    width: 1,
    height: 1,
    originalName: "bread.png",
  });
  store.close();
  expect((await open()).result.status).toBe("opened");
  await session.close();
  const [good] = backups.list(sitePath);
  if (good === undefined) throw new Error("No backup was taken");
  return good;
}

const paths = () => backups.list(sitePath).map(({ path }) => path);

describe("a site opened five times over (#3164)", () => {
  it.each([
    ["contents this version refuses", refuseContents, "unreadable"],
    ["a newer site format", fromNewer, "newer-format"],
    [
      "a newer site format, with contents this version refuses too",
      (store: ProjectStore) => {
        refuseContents(store);
        fromNewer(store);
      },
      "newer-format",
    ],
  ] as const)(
    "keeps its good backup, and its file as it was: %s",
    async (_what, change, reason) => {
      const good = await siteWithBackup();
      changeFile(change);
      const before = readFileSync(sitePath);

      for (let time = 0; time < 5; time += 1) {
        const { result, asked } = await open();
        // Offered, and left alone, for contents it refuses; never for a site an update opens.
        if (reason === "unreadable") {
          expect(result).toEqual({ status: "canceled" });
          expect(asked).toEqual([
            { why: "refused", backup: good, newest: true, newestNeedsUpdate: false, again: false },
          ]);
        } else {
          expect(result).toEqual({ status: "failed", reason });
          expect(asked).toEqual([]);
        }
        expect(session.current()).toBeNull();
      }

      expect(paths()).toEqual([good.path]);
      expect(readFileSync(sitePath).equals(before)).toBe(true);
    },
  );

  it("is backed up once for each opening when it can be read", async () => {
    await siteWithBackup();
    for (let time = 2; time <= 4; time += 1) {
      await open();
      expect(paths()).toHaveLength(time);
      await session.close();
    }
  });

  it("still loses its good backup to a damaged photo, which opening doesn't look at (#3166)", async () => {
    const good = await siteWithBackup();
    damagePhoto(sitePath);
    for (let time = 0; time < 5; time += 1) {
      expect((await open()).result.status).toBe("opened");
      await session.close();
    }
    expect(paths()).toHaveLength(5);
    expect(paths()).not.toContain(good.path);
  });
});

describe("restoring a backup of a site this version can't read (#3164)", () => {
  it("offers the newest it can read, opens it, and keeps the site's file beside it", async () => {
    const good = await siteWithBackup();
    changeFile(refuseContents);
    const refused = readFileSync(sitePath);
    // One an earlier version took of the site it couldn't read either.
    const store = ProjectStore.open(sitePath);
    const unreadable = await backups.take(store, sitePath);
    store.close();
    expect(paths()).toEqual([unreadable.path, good.path]);

    const { result, asked } = await open(["restore"]);

    expect(result.status).toBe("opened");
    expect(asked).toEqual([
      { why: "refused", backup: good, newest: false, newestNeedsUpdate: false, again: false },
    ]);
    expect(await session.readSite()).toEqual({ status: "ok", site });
    const aside = readdirSync(join(sitePath, "..")).filter((name) =>
      /\(before restoring /.test(name),
    );
    expect(aside).toHaveLength(1);
    expect(readFileSync(join(sitePath, "..", aside[0] ?? "")).equals(refused)).toBe(true);
  });

  it("says it has none it can open when every backup is as unreadable", async () => {
    await siteWithBackup();
    for (const { path } of backups.list(sitePath)) changeFile(refuseContents, path);
    changeFile(refuseContents);

    expect(await open()).toEqual({ result: { status: "failed", reason: "unreadable" }, asked: [] });
  });

  it("undoes a restore whose file turns out damaged, and offers the next", async () => {
    const good = await siteWithBackup();
    await open();
    await session.close();
    const [newest] = backups.list(sitePath);
    if (newest === undefined || newest.path === good.path) throw new Error("No second backup");
    // Damaged only where the check before the restore doesn't look.
    breakUnread(newest.path);
    changeFile(refuseContents);
    const refused = readFileSync(sitePath);
    const damaged = readFileSync(newest.path);

    const first = await open(["restore", "cancel"]);

    expect(first.asked.map(({ backup, again }) => [backup.path, again])).toEqual([
      [newest.path, false],
      [good.path, true],
    ]);
    expect(readdirSync(join(sitePath, "..")).sort()).toEqual(["Bakery.wforge", "backups"]);
    expect(readFileSync(sitePath).equals(refused)).toBe(true);
    expect(readFileSync(newest.path).equals(damaged)).toBe(true);

    expect((await open(["restore", "restore"])).result.status).toBe("opened");
  });
});

/** Damages a page of the photo, which only SQLite's check of the whole file reads. */
function breakUnread(path: string): void {
  const bytes = readFileSync(path);
  const pageSize = bytes.readUInt16BE(16) === 1 ? 65_536 : bytes.readUInt16BE(16);
  // The photo's own pages are a chain, each starting with the next one's number: one that leads out
  // of the file is damage.
  const photo = Buffer.from(PHOTO.subarray(0, pageSize - 4));
  let page = 1;
  while (!bytes.subarray(page * pageSize + 4, (page + 1) * pageSize).equals(photo)) {
    page += 1;
    if (page * pageSize >= bytes.length) throw new Error("The photo isn't in the file");
  }
  bytes.writeUInt32BE(0xffff_fff0, page * pageSize);
  writeFileSync(path, bytes);
  expect(() => ProjectStore.open(path)).toThrow();
  expect(() => ProjectStore.open(path, { readOnly: true })).toThrow();
  ProjectStore.openWithoutQuickCheck(path).close();
}

describe("the open site while another is restored (#3164)", () => {
  const typed = (title: string) => {
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("No home page");
    return [
      {
        type: "put" as const,
        id: pageDocumentId(home.id),
        kind: "page" as const,
        content: { ...home, title },
      },
    ];
  };
  const homeTitle = (doc: SiteDoc) => doc.pages[doc.homePageId]?.title;
  let other: string;

  beforeEach(async () => {
    await siteWithBackup();
    changeFile(refuseContents);
    other = join(tempDir(), "Florist.wforge");
    const store = ProjectStore.create(other, { name: "Florist" });
    store.saveSite({ ...site });
    store.close();
    expect((await open([], {}, other)).result.status).toBe("opened");
  });

  it("has what was typed during the check in its file, saved once the person has chosen", async () => {
    let unsaved = false;
    const check = createBackupCheck(inlineSiteReaders());
    const { result } = await open(["restore"], {
      check: (...args) => {
        unsaved = true;
        return check(...args);
      },
      saveAgain: async () => {
        expect(unsaved).toBe(true);
        // Its question, if it came to one, names the open site, never the one that won't open.
        expect(session.current()?.fileName).toBe("Florist.wforge");
        expect(await session.commit(typed("Typed meanwhile"))).toEqual({ status: "saved" });
        return "go";
      },
    });

    expect(result).toMatchObject({ status: "opened", project: { fileName: "Bakery.wforge" } });
    changeFile((store) => expect(homeTitle(store.readSite())).toBe("Typed meanwhile"), other);
  });

  it("stays open, and the other's files as they were, when the person keeps working", async () => {
    const before = readFileSync(sitePath);
    const { result } = await open(["restore"], { saveAgain: async () => "stay" });

    expect(result).toEqual({ status: "canceled" });
    expect(session.current()?.fileName).toBe("Florist.wforge");
    expect(readdirSync(join(sitePath, "..")).sort()).toEqual(["Bakery.wforge", "backups"]);
    expect(readFileSync(sitePath).equals(before)).toBe(true);
  });

  it("goes on saving after another was refused, each change checked against its own pages", async () => {
    // Valid only with the open site's home page: nothing of the refused site is left behind.
    expect((await open()).result).toEqual({ status: "canceled" });
    expect(await session.commit(typed("Still open"))).toEqual({ status: "saved" });
    const read = await session.readSite();
    expect(read.status === "ok" && homeTitle(read.site)).toBe("Still open");
  });
});

describe("the check of a backup (#3164)", () => {
  const check = (path: string) =>
    createBackupCheck(inlineSiteReaders())([{ path, takenAt: new Date(0) }]).then(({ states }) =>
      states.get(path),
    );

  it("leaves no trace of itself", async () => {
    const { path } = await siteWithBackup();
    const folder = join(path, "..");
    const trace = () => ({
      bytes: readFileSync(path).toString("base64"),
      date: statSync(path).mtimeMs,
      files: readdirSync(folder),
    });
    const before = trace();

    expect(await check(path)).toBe("readable");
    expect(trace()).toEqual(before);
  });

  it("refuses what opening a site refuses: newer, older, contents, and a file that isn't one", async () => {
    const { path } = await siteWithBackup();
    const good = readFileSync(path);
    const stored = siteDocuments(site).find(({ id }) => id === "site");
    for (const change of [
      fromNewer,
      refuseContents,
      (store: ProjectStore) =>
        store.commit([
          {
            type: "put",
            id: "site",
            kind: "site",
            content: { ...(stored?.content as object), formatVersion: 23 },
          },
        ]),
    ]) {
      writeFileSync(path, good);
      changeFile(change, path);
      expect(await check(path)).toBe(change === fromNewer ? "newer" : "unreadable");
    }
    writeFileSync(path, good);
    vi.spyOn(ProjectStore, "openWithoutQuickCheck").mockImplementationOnce((at) => {
      const store = ProjectStore.open(at, { readOnly: true });
      vi.spyOn(store, "info", "get").mockReturnValue({ ...store.info, newerFormat: true });
      return store;
    });
    expect(await check(path)).toBe("newer");
    // A disk that can't be read says nothing of the backup.
    vi.spyOn(ProjectStore, "openWithoutQuickCheck").mockImplementationOnce(() => {
      throw Object.assign(new Error("no"), { code: "EIO" });
    });
    expect(await check(path)).toBe("unknown");
    expect(await check(path)).toBe("readable");
    writeFileSync(path, "not a site");
    expect(await check(path)).toBe("unreadable");
    expect(existsSync(path)).toBe(true);
  });
});
