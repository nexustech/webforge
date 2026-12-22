# 0029. The storage writer builds a new site's file, documents included

- Status: Accepted
- Date: 2026-12-22
- Related: [#2614](https://github.com/nexustech/webforge/issues/2614), [#2605](https://github.com/nexustech/webforge/issues/2605) (the investigation), [#1852](https://github.com/nexustech/webforge/issues/1852), [#1870](https://github.com/nexustech/webforge/issues/1870), [#1625](https://github.com/nexustech/webforge/issues/1625), R13b, [ADR 0003](0003-wforge-sqlite-storage.md), [ADR 0013](0013-store-gate.md)

## Context

Making a site from New Site held main's thread three times on the disk. All three were writes:

- **"make the file"** built the empty file, with no journal (ADR 0003's one exception);
- **"flush the new file"** flushed it;
- **"save the site"** committed the template's pages, Header, Footer and settings through `ProjectStore.saveSite`, with a rollback journal and full flushes.

Only the template's images went in through the storage writer, off main (ADR 0013's addendum for #1852).

On a disk that stalls on writes (an antivirus scan, a network or USB drive, a failing disk), that hold turns the window into Windows' "Not Responding" ghost. #2605 measured it: one CI run's "save the site" held main for 7.1 s, after 3.6 s in the other two. A local probe showed Windows calling the window hung from about 5 s in.

Main can't do these writes without waiting on them: better-sqlite3's calls are synchronous. And until now, only main wrote a site's documents (R13b, ADR 0013): the writer's `SiteFileWriter` writes blobs and assets only.

## Decision

1. **The storage writer builds a New Site file whole.** A job `build-site` takes:
   - the site, checked again in the thread with the model's `siteDocSchema`;
   - the template's images, prepared and hash-checked as before.

   `buildSiteFile` (`packages/storage/src/create-project.ts`) writes the tables, the metadata, the images' blobs and assets, the site's documents and the content fingerprint, all in one transaction. It writes under a temporary name beside the site's path, with no journal and no flush. Then it closes the file, flushes it once, renames it into place, and on macOS and Linux flushes the folder.
2. **The one exception to "only main writes documents."** The writer writes a site's documents only while it builds a new file under its temporary name, which no connection but its own has open. The open site's documents are still written only by main's `ProjectStore`, behind the store gate (ADR 0013). `SiteFileWriter` keeps its rule: blobs and assets only.
3. **ADR 0003's one exception widens** from "a new, empty file while it's built" to "a new file, filled whole in its one transaction". Nothing else about it changes: no journal and no flush on that connection only, one flush before the rename, the file deleted on any failure.
4. **Main waits on a promise, never on the thread.**
   - **What main still does:** it reads the template and prepares its images through the writer, as before. It builds the site with `siteFromTemplate`, which touches no disk. Then it awaits `build-site`.
   - **No gate:** the file isn't the open site, as for `store-all` before.
   - **What main opens:** once the file is in place, main opens it as any Open does ("check the new file").
   - **Failures:** a failure answers with the error's code only, which main logs as it logged the error before. The start screen says what it said before.
5. **The open's read stays on main.** Opening the new file runs SQLite's quick check on main, as every Open does. The file has just been written, so its pages are in the system's cache. #2605 found only writes stalling. If a probe ever shows a read stalling, that gets its own issue.
6. **New Site only.** Opening a site's ZIP and opening a version as a new site also make a new file. Their fills write more than documents, blobs and assets: the ZIP's versions, and the version's project choices. They still run on main through `ProjectStore.stage`. Whether the writer may write those parts of a new file as well is the product owner's call, in [#2751](https://github.com/nexustech/webforge/issues/2751).

## Consequences

- **What makes a site from a template:** making one runs no write on main's thread. While the writer works, the start screen shows "Opening your site…" and the window stays responsive.
- **The made file is the same as before,** row for row and in the same order: the images' blobs come before the documents', and the fingerprint matches. `ProjectStore.#commit` and `buildSiteFile` write a document's row and blob through one shared statement (`UPSERT_DOCUMENT`, `documentRow`), so the two can't drift apart.
- **The step names stay; their meaning shifts.** The steps of making a site keep their names: "make the file", "store the images", "save the site", "flush the new file", "move into place" and "check the new file". The writer times its steps and answers with them, and main records them, for the E2E tests and `pnpm ci-openings`. But "store the images" and "save the site" now time inserts inside the one transaction, and every flush shows as "flush the new file". Comparisons across #2614 should be read that way.
- **A new part of the site file goes in two places:** in `saveSite` (`siteDocuments`) and in `buildSiteFile`. The custom components' `components` part (#2159) is the first. A test compares the two row for row.
- **The `store-all` job goes** (ADR 0013's #1852 addendum). New Site was its only user, and `build-site` stores the images now. `store` keeps its all-or-none store, for one file.
- **A test thread can hold a step.** `serveWriter` runs the thread's message loop, so a test thread can serve the same jobs with one step held (`stalled-storage-writer.test-helper.ts`), as a stalled disk would. A test then makes the Café with its flush held 3 s, and checks that main's timers keep running and that nothing on main writes the file.
- **The writer is one thread.** A build queues behind an import or a clean-up of the open site, as `store-all` did. If the thread is stopped mid-build (a quit, or a close's 5 s limit), New Site fails. The temporary file is then deleted by the next create of the same site.
