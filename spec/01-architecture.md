# Webforge Architecture

**Version:** 1.0 (consolidated from research, 2026-10-19)
**Status:** Baseline, with the prototype spikes' results folded in (ADRs 0003–0007; 0.6, 9 Nov 2026). §6's interfaces are the code's.
**Sources of truth:** decisions are referenced by ID (e.g. **C5**, **X1**) and link back to the research notes in [`../research/`](../research/README.md). The full register is at the end of this document.

## 1. What Webforge is

A **paid, closed-source desktop app** (Windows 10/11 x64 + macOS 13+ on Apple Silicon) that lets **DIY small-business owners** build responsive websites visually:

- **Building:** drag-and-drop sections and elements, click-to-edit text, themes.
- **Output:** a **self-contained static site** (flat HTML/CSS/JS, no server, no CDN) that can be uploaded anywhere or opened from disk.
- **Publishing:** to a folder/ZIP, FTP/FTPS/SFTP or Netlify.

## 2. Technology stack

| Layer                    | Choice                                                                                                                                                                                   | Decision                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Desktop shell            | **Electron 45** (45.2.3: Chromium 156, Node 24), secure-by-default configuration                                                                                                         | [01](../research/stack/01-electron-vs-tauri.md)                                                             |
| Language                 | **TypeScript 7** (strict), ESM                                                                                                                                                           | [03-engineering-standards](03-engineering-standards.md)                                                     |
| Editor UI                | **React 19** (+ React Compiler) + **shadcn/ui** on **Tailwind v4**; Bootstrap Studio-like layout and dark theme (UI1)                                                                    | [02](../research/stack/02-react-vs-svelte.md), [product/04](../research/product/04-editor-look-and-feel.md) |
| Editor state             | **Zustand** stores + **Immer** patches; custom History Manager                                                                                                                           | [03 undo](../research/stack/03-undo-redo.md)                                                                |
| Canvas / editor engine   | **Puck** (MIT) behind a `CanvasEngine` adapter (C6) ✅ go, runs under our history ([ADR 0004](../docs/adr/0004-puck-with-webforge-history.md)); fallback: own canvas on dnd-kit + Tiptap | [04](../research/stack/04-canvas-engine.md)                                                                 |
| Rich text                | **Tiptap** (MIT packages only) via Puck `richtext` fields                                                                                                                                | 04, C1                                                                                                      |
| Site components          | React components rendering static HTML + Tailwind + **daisyUI 5**; small vanilla `webforge.js` for behaviour                                                                             | [05](../research/stack/05-site-components.md)                                                               |
| Project file             | Single **`.wforge`** = **SQLite** DB via **better-sqlite3** ✅, content-addressed blobs, versions                                                                                        | [06](../research/stack/06-project-file-format.md)                                                           |
| Build / preview pipeline | In-app: Puck render → Tailwind v4 (programmatic) + daisyUI → the site's own code checked by Terser (ADR 0017) → jSquash images; runs in an Electron `utilityProcess`                     | [07](../research/stack/07-export-pipeline.md)                                                               |
| Publishing               | Folder/ZIP · `basic-ftp` · `ssh2` ([ADR 0006](../docs/adr/0006-publishing.md) §7) · Netlify REST API                                                                                     | [08](../research/stack/08-publishing.md)                                                                    |
| Packaging & updates      | **electron-vite** (dev/build) + **electron-builder** (NSIS / DMG) + **electron-updater** ✅ (decided 2026-10-19, no Forge comparison needed)                                             | 01                                                                                                          |

Licensing rule for every dependency: **permissive only** (MIT, BSD, Apache-2.0, ISC); MPL-2.0 OK unmodified; **no GPL/AGPL**, no paid add-ons, and never GSAP or libraries built on it, whose terms exclude competing builders (C1, PG-6). Enforced in CI.

## 3. Process model

```mermaid
flowchart TB
  subgraph Main["Main process (Node)"]
    APP[App lifecycle · menus · single instance · file association .wforge]
    STORE[ProjectStore: SQLite .wforge]
    PREV[Preview server: HTTP + SSE live reload]
    PUB[Publish: destinations · Test connection · Site Check publish gate]
    KEY[Credentials: safeStorage / OS keychain]
    UPD[Auto-updater]
    MCP[AI apps: local MCP server, off by default]
    AST[Assistant: its loop and model calls, off by default]
  end
  subgraph Worker["utilityProcess: Build worker"]
    PIPE[Pipeline: render → classes → Tailwind/daisyUI → site code (Terser) → images → site files → checks]
    PUBW[Publishers: FTP/FTPS/SFTP · Netlify, on the build in memory]
  end
  subgraph Compiler["utilityProcess: Component compiler"]
    COMP[One thread, 256 MB at most: a custom component's TSX → sucrase → module]
  end
  subgraph Renderer["Renderer: Editor UI (sandboxed, contextIsolation)"]
    UI[React + shadcn/ui panels]
    DOC[Document store · History Manager · UI store]
    ENG[CanvasEngine adapter → Puck]
  end
  subgraph Canvas["Canvas iframe (same origin, site styles only, no scripts)"]
    SITE[User's page: site components + site Tailwind CSS]
  end
  subgraph Hidden["Hidden view: never shown, own partition and scheme, no preload, no network"]
    DRAW[A custom component's render → HTML]
  end
  UI <--> DOC
  DOC <--> ENG
  ENG <--> SITE
  Renderer <-- "typed IPC via preload/contextBridge" --> Main
  Main <-- "MessagePort" --> Worker
  Main <-- "MessagePort: one source at a time" --> Compiler
  Main <-- "webforge-component:// only: a job out, HTML back (2 MB at most)" --> Hidden
  PREV -- "HTML/CSS from worker cache" --> Browser[(Browsers / phones on LAN)]
  AIAPP[(AI apps on this computer)] -- "MCP, local only, no key (AIA-19)" --> MCP
  MCP -- "commands via typed IPC" --> DOC
  AST -- "AI apps' tools, in memory" --> MCP
  AST -- "net.fetch, the person's own account" --> LLM[(Model provider: OpenRouter, a local or a named server)]
```

| Process                             | Responsibilities                                                                                                                                                                                                                                                                                                                                                                                                                 | Must never                                                                                                                                       |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Main**                            | Window/menus, open/save `.wforge`, autosave transactions, versions, preview HTTP/SSE server, publish destinations, Test connection and the Site Check publish gate, credentials, updates, the local MCP server for AI apps (F-AI-1), which forwards commands to the renderer, and the assistant's loop and model calls (6.9a–d, ADR 0026)                                                                                        | Render UI; hold editor state of truth                                                                                                            |
| **Preload**                         | Exposes a **typed, minimal API** via `contextBridge` (`window.webforge.*`)                                                                                                                                                                                                                                                                                                                                                       | Expose `ipcRenderer`, Node or Electron objects directly                                                                                          |
| **Renderer (editor)**               | UI, the in-memory document, history, selection, canvas engine, Site Check ([ADR 0016](../docs/adr/0016-site-check-in-the-renderer.md))                                                                                                                                                                                                                                                                                           | Access Node/fs directly (`nodeIntegration: false`, `sandbox: true`)                                                                              |
| **Canvas iframe**                   | Shows the page being edited with the **site's** CSS only (C8, `syncHostStyles: false`). Puck's same-origin `srcdoc` frame, which the engine reaches into, so not sandboxed ([ADR 0023](../docs/adr/0023-app-scheme-and-canvas-boundary.md))                                                                                                                                                                                      | Load editor styles; run any script: custom code that must run while editing goes in a separate view with no preload (ADR 0023)                   |
| **Hidden view** (custom components) | Draws custom components to HTML: a `BrowserWindow` never shown, on its own partition and `webforge-component://` scheme, with no preload; one for trusted components and one for an AI's code not yet kept in this session, chosen on this computer, never from the site file, and other untrusted code not drawn until confirmed; a 3 s timeout and a memory limit per view ([ADR 0028](../docs/adr/0028-custom-components.md)) | Reach the network, the editor's page or Node; count as one of the app's windows; hold up start-up, the opening of a site, an export or a preview |
| **Build worker** (`utilityProcess`) | Export/preview builds, image conversion, publishing: it builds a version and uploads it, with the secret main passes for that one job ([ADR 0018](../docs/adr/0018-publishing-from-a-version.md))                                                                                                                                                                                                                                | Block the UI; touch the network except during publish; keep a secret past its job                                                                |
| **Component compiler** (process)    | Compiles custom components, one source at a time, in one thread limited to 256 MB: 15 s to start, 5 s for a compile, and stopped once idle for two minutes ([ADR 0028's amendment](../docs/adr/0028-custom-components.md#amendment-24-dec-2026-622-2160-a-process-of-its-own-for-compiling))                                                                                                                                     | Run what it compiles; do any other work, as a hostile source can hang it or end it                                                               |

**Electron hardening:** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, no `@electron/remote`, strict CSP, `will-navigate`/`window.open` handlers, Electron Fuses (disable `RunAsNode`, enable ASAR integrity, cookie encryption, turn off `file://`'s extra privileges). The packaged editor and Help load from the app's own scheme, `webforge-app://editor/`, never `file://`, so no page of the app's can read the computer's files ([ADR 0023](../docs/adr/0023-app-scheme-and-canvas-boundary.md), #652).

**File paths:** the renderer never names a file. The main process reads only paths it got itself: from native dialogs, the clipboard's file list, the command line, and dropped files' paths that the preload finds with `webUtils.getPathForFile` (`media:import-paths`, R13b).

- **The preload is the trust boundary for dropped files' paths.** The main process takes any absolute path on that channel.
- So the preload sends nothing but `getPathForFile`'s output for the `File` objects it was given. A `File` a page made has no path, so a page can't name a file.
- A preload test keeps it that way ([ADR 0013](../docs/adr/0013-store-gate.md)).

## 4. Package / module structure (pnpm monorepo)

```
wforge/
├── apps/
│   └── desktop/                 Electron app (main, preload, renderer) via electron-vite
├── packages/
│   ├── model/                   Document schema (zod), IDs, migrations, glossary-driven labels
│   ├── history/                 History Manager: transactions, coalescing, labels, selection restore
│   ├── storage/                 .wforge SQLite store: blobs, documents, versions, GC, backup
│   ├── engine/                  CanvasEngine interface + Puck implementation (only place Puck is imported)
│   ├── commands/                Typed queries and commands for AI apps (F-AI-1) and the built-in assistant (6.9a–e), over model + history
│   ├── errors/                  WebforgeError (a code, never shown) and errorCode, what a log may say about an error
│   ├── mcp-bridge/              Small stdio bridge to the local MCP server, for AI apps that speak only stdio (ADR 0021)
│   ├── component/               What a site's own components import: defineCustomComponent, RichText and their types (ADR 0028)
│   ├── site-components/         Section & element components, fields, daisyUI markup, webforge.js behaviours
│   ├── templates/               Starting templates and their pictures, page recipes, the quick start's business details
│   ├── themes/                  Curated themes, fonts catalogue, theme → Tailwind @theme generation
│   ├── site-check/              Site Check rules (F-CHK-1, X5) over the site document, run in the renderer (ADR 0016)
│   ├── pipeline/                Render, Tailwind compile, Terser, images, site files
│   ├── publish/                 Folder/ZIP, FTP/FTPS/SFTP, Netlify publishers + manifest diffing
│   ├── editor-ui/               shadcn/ui-based editor components, panels, dialogs
│   ├── help/                    The help pages in docs/help: read, checked (pnpm help-check) and searched for the Help window
│   ├── i18n/                    UI strings (English for MVP), glossary terms
│   ├── test-run/                What a Vitest run gives its tests (scaled timeouts), below every package (#2467)
│   └── test-utils/              Fixtures (sample sites, .wforge files per format version), helpers
├── e2e/                         Playwright Electron tests
├── spec/  research/             Documentation
└── tools/                       Scripts (licence check, release, fixture generation)
```

**Dependency rules** (enforced with dependency-cruiser):

- `model`, `history`, `storage`, `pipeline`, `publish` are **framework-free** (no React), except `pipeline` rendering through `site-components`.
- **Only `engine` imports Puck.** Only `editor-ui` and `apps/desktop/src/renderer` import shadcn/ui.
- Renderer code never imports Node built-ins; main-process code never imports React.
- `component` imports nothing but React, and only the hidden view that draws a site's own components loads it.
- `site-components` must not import editor code. Its output must render to static HTML.
- `commands` is framework-free: no React and no Puck. It reads field schemas from a React-free catalogue entry point that `site-components` exports as plain zod data.

## 5. Core data model

```
Site (.wforge)
├── settings          Site Settings (X3): name, description, language, URL, social, contact, analytics (B4),
│                     search engines, allowed external URLs (C8)
├── theme             Theme preset + brand colours, fonts, radius, spacing (05), stored as CSS-variable tokens
├── layout            Header, Footer (C5): Puck data, stored once, rendered on every page
├── sharedSections[]  Shared sections (F-ED-23): named section data stored once; pages hold linked copies by ID
├── collections[]     Collections (6.10a, ADR 0025): the Blog, its fields and its design drawn around each post
├── components[]      The site's own components (C1, ADR 0028): each one's source, its fields and defaults, its
│                     contract version and whether it's kept; whether its code runs is decided on this computer
├── pages[]           Page: slug → about.html (X1), Page Settings, Puck data (sections → elements); a Blog's
│                     post is a page with its collection and field values
├── media[]           Originals (images, fonts, files: F-ED-24) as content-addressed blobs
├── code              custom.css, custom.js, head/body snippets (C7, Advanced mode)
├── versions[]        Named + automatic versions (P3: last 20 automatic, configurable)
├── destinations[]    Publish destinations, no secrets: beside the site, not undoable, not versioned (ADR 0018)
└── history           Optional persisted Undo History (D6)
```

- **Element tree:** Puck data (sections and elements with typed props). Every node has a stable `id` and a friendly display label (D2).
- **Styling props** map to Tailwind/daisyUI classes through **design-token fields** (e.g. Padding: Medium → `py-12`), per breakpoint (Desktop · Tablet · Mobile).
- **Format versioning:** `format_version` integer with a migration chain; old versions are migrated lazily (06). Any change to a stored shape bumps the format ([ADR 0012](../docs/adr/0012-site-format-migrations.md)).

## 6. Key interfaces

The contracts other areas build on, as each package exports them. Each block names its file; members not listed (the canvas's display setters and events, the store's media and metadata reads) are in that file, with their TSDoc.

```ts
// packages/engine: canvas-engine.ts (abridged: also outline, markDrop, showSelected, setZoom,
// onCanvasSize, setSiteCss, setImages, setLinkPicker, setSettings, setNavigation, setViewOptions,
// setPreviews, setLooks, perform, onElementRequest, onTextSplit, onContextMenu, onAddRequest,
// addDragSource, onFrameWindow)
interface CanvasEngine {
  mount(el: HTMLElement, opts: MountOptions): void; // { library, theme, … }
  loadPage(page: PageDoc, layout: LayoutDoc, shared?: SharedSectionsDoc): void; // shared: F-ED-23
  applyChange(change: DocChange): void;
  onUserEdit(cb: (edit: EngineEdit) => void): Unsubscribe;
  select(nodeId: string | null): void;
  onSelectionChange(cb: (nodeId: string | null, adding: boolean) => void): Unsubscribe; // adding: Ctrl/Shift-click (1.31)
  onFieldDrag(cb: (drag: FieldDrag) => void): Unsubscribe; // canvas handles: one step from start to commit, Esc cancels (1.32)
  onHistoryCommand(cb: HistoryCommandHandler): Unsubscribe; // 'undo' | 'redo' | 'cancel' pressed inside the canvas iframe (ADR 0004)
  setViewport(v: Viewport): void; // 'desktop' | 'tablet' | 'mobile' | number
  onViewportChange(cb: (viewport: Viewport) => void): Unsubscribe;
  setMode(mode: EditorMode): void; // 'design' | 'content' (M3)
  destroy(): void;
}

// packages/history: history-manager.ts. D is the document (SiteDoc), S the selection.
interface HistoryManager<D, S> {
  readonly document: ReadonlyStore<D>; // read-only; changes go through run/begin
  readonly state: ReadonlyStore<HistoryState<S>>; // can undo/redo, the open transaction
  run(label: string, recipe: Recipe<D>, options?: RunOptions<S>): void; // { coalesceKey, coalesceWindowMs, selectionAfter }
  begin(label: string): Transaction<D, S>; // gestures: drag, slider (commit / cancel)
  undo(): boolean;
  redo(): boolean;
  jumpTo(entryId: string | null): boolean; // null = before the first step
  entries(): readonly HistoryEntry<S>[]; // Undo History panel (D3)
  breakCoalescing(): void;
  endSession(coalesceKey: string): void; // text session ends: merge its chunks into one step (D1)
  mergeSince(entryId: string | null, label: string): boolean;
  clear(): void;
  isChanging(): boolean;
}

// packages/commands (F-AI-1): api.ts. Main forwards tool calls over typed IPC; the renderer runs them.
type CommandApi = {
  query(name: string, input: unknown): QueryResult; // outline, page tree, fields, settings, theme
  run(name: string, input: unknown, actor: Actor): Promise<CommandResult>; // Actor = { app: string }
  // zod-validated against COMMANDS; one HistoryManager step labelled "AI (‹app›): …"; refused with
  // 'busy' while a transaction or text session is open; site-wide commands await the D7
  // confirmation for as long as it takes (UA-1, 5.34): 'declined' only by the person, and closed
  // unanswered, as no decline, when the app gives up or the site closes. After 25 s, main's bridge
  // answers a paired app's change 'waiting' with a changeId and keeps the question; the main tool
  // changeStatus tells its outcome for 30 min, and the same change sent meanwhile is not made twice
  // (#1364, #1384)
};

// packages/storage: project-store.ts. Synchronous (better-sqlite3), used only in the main process.
// (abridged: also readDocuments, readDocument, isEmpty, hasBlob, readManifest, readVersionManifest,
// blobsReachedBy, readAsset, and the site's own settings outside its document: editor mode, export
// choices, Site Check's ignored findings, publish destinations, when it was last published)
class ProjectStore {
  static create(path: string, options: CreateProjectOptions): ProjectStore;
  static open(path: string, options?: OpenProjectOptions): ProjectStore; // checks the file; migrates an older format; a newer one opens read-only
  readSite(): SiteDoc; // migrated in memory; the next commit writes it
  saveSite(site: SiteDoc): void;
  commit(changes: readonly DocumentChange[]): void; // autosave transaction (P2)
  saveVersion(name: string, reason: VersionReason, options?: SaveVersionOptions): VersionInfo;
  // reason: 'manual' | 'daily' | 'before-restore' | 'before-site-wide' | 'on-publish' (ADR 0020);
  // options: { documents, thumbnailHash, publishedTo }
  addVersion(
    version: NewVersion,
    documents: readonly { id: string; kind: string; content: unknown }[],
  ): void; // a version from a site's ZIP (4.7)
  recordPublish(id: string, publishedTo: VersionPublish): boolean; // where a version went live (ADR 0018)
  deleteVersion(id: string): boolean;
  pruneAutoVersions(keep: number): number; // automatic ones only, never the live site's (P3)
  versionSpace(): VersionSpace;
  listVersions(): VersionInfo[];
  readVersion(id: string): StoredDocument[] | undefined; // as stored, not migrated
  readVersionSite(id: string): SiteDoc | undefined; // migrated in memory (A4)
  putBlob(data: Uint8Array, mime: string): string;
  readBlob(hash: string): StoredBlob | undefined;
  putAsset(asset: NewAsset): AssetInfo;
  listAssets(): AssetInfo[];
  readMeta<K extends MetaName>(name: K): MetaRead<K>; // the site's settings outside its document (META, #1992)
  writeMeta<K extends MetaName>(name: K, value: MetaValue<K>): void;
  backupTo(path: string): Promise<void>;
  close(): void;
}
// Site zips are separate functions (packages/storage/src/site-zip.ts: writeSiteZip, readSiteZip,
// fillFromSiteZip).

// apps/desktop/src/main/site/site-store.ts. Main reaches the open site's store only through the store
// gate (ADR 0013), on its shared or exclusive side, checked against the opening it was given for.
type SiteStore = {
  withStore<T>(
    kind: GateKind,
    work: (store: ProjectStore) => T | Promise<T>,
    none: (reason: StaleReason) => T,
  ): Promise<T>; // 'shared' | 'exclusive'; 'no-site' | 'stale-session'
  writerTurn<T>(
    work: (path: string, writer: Pick<StorageWriter, "ask">) => Promise<T>,
    none: (reason: StaleReason | "read-only") => T,
  ): Promise<T>; // the storage writer's exclusive turn (R13b); 'read-only': a file it can't write
  // writer.ask("store", request): each job by its kind, as shared/storage-writer-protocol.ts's
  // WRITER_JOBS pairs it with its request and outcome (#1989)
  staleReason(): StaleReason | undefined;
  openPath(): string | undefined;
  readonly writer: { readonly ask: WriterAsk<"prepare"> } & Pick<StorageWriter, "discard">; // prepare needs no gate
};

// packages/pipeline: pipeline.ts and site-build/ (run.ts runs its stages, one module each)
type Pipeline = {
  // createPipeline(options?): keeps caches between builds (3.1, R15)
  build(
    snapshot: SiteSnapshot,
    library: ComponentLibrary, // the site's components, per build (#2158): part of the page cache's key
    resources: PipelineResources,
    options: PipelineBuildOptions,
  ): AsyncIterable<PipelineEvent>;
  // options: { mode: 'preview' | 'export' | 'publish', signal, output, year ({year}, F-CM-8),
  // runsCode (which of the site's own code goes in, ADR 0019), host: 'netlify' (Netlify Forms) }
};
function buildSite(
  snapshot: SiteSnapshot,
  library: ComponentLibrary,
  resources: PipelineResources,
  options?: BuildOptions,
): Promise<BuiltSite>; // one export build, no caches kept

// packages/publish: publisher.ts. D holds a destination's settings; credentials are given when
// the publisher is created, never through D.
interface Publisher<D> {
  test(dest: Omit<D, "site" | "replaceOtherSite">, signal?: AbortSignal): Promise<TestResult>;
  publish(
    build: BuildOutput,
    dest: D,
    signal: AbortSignal,
    movedOn?: () => void,
  ): AsyncIterable<PublishEvent>;
  verify?(published: PublishedEvent, dest: D, signal: AbortSignal): Promise<Verification>;
  restore?(version: string, dest: D, signal: AbortSignal): Promise<PublishedEvent | undefined>;
  // restore: puts a deploy the host still keeps back live, nothing sent (Netlify only, 4.2);
  // undefined when it no longer keeps it, and the version is built and published instead
}
```

## 7. Key flows

**Edit:**

1. A user action produces `history.run(label, recipe)`, which applies an Immer patch to the document store.
2. The engine updates the canvas.
3. The autosave debounce (~2 s, max 30 s) commits the patches to SQLite (P2).
4. The preview cache is invalidated, and the worker rebuilds the affected page and CSS. SSE pushes a CSS hot-swap or a page reload.

**Undo:**

1. Apply inverse patches.
2. Restore selection, page and viewport (D1–D7).
3. Autosave.

**Export:**

1. Snapshot.
2. Site Check (export rules, X5), in the renderer before the build starts ([ADR 0016](../docs/adr/0016-site-check-in-the-renderer.md)).
3. Render.
4. Collect classes.
5. CSS (readable, X4).
6. JS (classic scripts, X1).
7. Images (WebP + JPEG/PNG fallback, X2).
8. Site files.
9. Format.
10. Write to a temp folder, then atomically swap it in.

**Publish** ([ADR 0018](../docs/adr/0018-publishing-from-a-version.md)):

1. The renderer runs Site Check with the stricter publish rules (X5, ADR 0016), ends the text session and flushes autosave, then asks main to publish.
2. Main reads the site from the store and runs the publish gate on it; a _Must fix_ stops here, with nothing saved. It holds the manifest of the documents it read.
3. Main reads the destination's secret after checking its fingerprint (S2), and sends the site, the destination and the secret to the build worker as one job.
4. The worker builds, diffs against the destination's manifest, and uploads assets → pages → `index.html`, streaming progress; cancel stops it.
5. Verify. Once the publish has finished, main saves the automatic version "Published …" (08) from the held manifest, with where it went and what the check found. A publish that failed or was cancelled saves no version.

Republishing a version (4.6) is the same flow from step 2, starting from that version: nothing new is saved, and a publish that finishes is recorded on it.

## 8. Exported site contract

- Flat pages (`index.html`, `about.html`, `services/web-design.html`), relative URLs, opens from disk (X1).
- `assets/css/site.<hash>.css` (readable), `assets/js/webforge.<hash>.js` (classic `defer`, only if needed), `assets/fonts/*.woff2` (Fontsource, OFL), `assets/img/*` (WebP + fallback), favicons, `site.webmanifest`, `sitemap.xml` + canonical links if the URL is set, `robots.txt`, `404.html`, `files/*` (linked files, F-ED-24), `llms.txt` + `*.md` page copies when enabled (F-EX-5).
- **No external requests** except explicitly allowed ones: GA4 `gtag.js` (B4: behind the consent banner B7, or with analytics cookies always denied when the owner turns the banner off) and per-URL user allow-list entries.
- Forms POST to the configured form service (B3/B6); Buy buttons are plain links (M1).

## 9. Security & privacy

- **Secrets never in `.wforge`.** Publish credentials live in the OS keychain via `safeStorage` (08).
  - Each destination's sign-in is encrypted as one record with what this computer trusts about it (the SFTP host key, plain FTP's warning seen) and the fingerprint of where it was typed for: protocol, host, port, user and host key; for Netlify, the site its token deploys to (S2, S32, 4.4a, `main/publish/publish-secrets.ts`).
  - Main gives it only to the destination as the site file names it now. An edited host gets nothing, and the person types the password again.
- **Untrusted projects:** validate the SQLite schema, use SQLite defensive mode, and custom scripts are off in the editor by default. Code from someone else's site file goes into an export, a preview or a publish only once its owner has confirmed it on this computer ([ADR 0019](../docs/adr/0019-code-trust.md), #649).
- **No script runs in the canvas iframe,** a same-origin frame the engine reaches into ([ADR 0023](../docs/adr/0023-app-scheme-and-canvas-boundary.md)); no Node access anywhere in renderer contexts.
- **A custom component's code runs only in the hidden view** ([ADR 0028](../docs/adr/0028-custom-components.md)): no preload, no Node, no network, its own partition and scheme, a 3 s timeout and a memory limit for each view. A component whose draw fails beside others is drawn again alone. It is marked failing, and not drawn again until its source changes or the site closes, only if it hangs, crashes, fills the memory or breaks the view in a view that has held no other. What comes back is HTML, at most 2 MB, through the same sanitiser for the canvas and the export.
- **Network:** the editor makes no network calls except updates, publishing, Netlify OAuth, user-initiated "Download and bundle" (C8), downloading a font the user picks from "Browse all fonts" (2.2; fonts are cached locally and self-hosted in exports), and, when the assistant is on and the person sends it a message, that message and the site context it needs, to the provider they chose: OpenRouter, a server on this computer, or one they named. Nothing is sent in the background (AIA-10, [ADR 0026](../docs/adr/0026-assistant.md)).
- **AI apps (MCP, F-AI-1):**
  - Off by default. When on, an MCP server over Streamable HTTP listens on the literal `127.0.0.1` only, on a port drawn once and remembered, whenever Webforge runs ([ADR 0021](../docs/adr/0021-mcp-transport.md)). Developer tools connect to it directly. Claude Desktop connects through a Webforge `.mcpb` desktop extension that relays its stdio, and that checks the server's proof before it sends anything. ChatGPT's desktop app may be able to reach it, through its Codex host only; [#2656](https://github.com/nexustech/webforge/issues/2656) checks.
  - **No key** (AIA-19, product owner, 19 Dec 2026; [ADR 0021's amendment](../docs/adr/0021-mcp-transport.md#amendment-2026-12-19-no-key-aia-19)): any program on this computer can use the tools. The name the person gave an app in _Add AI app_ names its changes: Claude Desktop's by the connection its bridge checked, a directly connected app's by the id in its address. Anything else is _Unlisted AI app_. An app's own `clientInfo` names nothing. **The accepted risk** is that another account's program, or one running as the person unseen, can read and change their sites, shown in the title bar only while it is connected. A program that learns a listed app's id takes that app's name, limits and _Work without asking_; the product owner accepted that too (S45). A same-account check and a first-time Allow are left for later (#2654).
  - An HTTP transport checks `Origin` and `Host` on every request (DNS-rebinding and browser protection, as the MCP specification requires).
  - Every tool call is validated with zod and becomes a document command through `HistoryManager`; the server holds no document state of its own.
  - No tools for publishing, credentials, Custom Code or files outside the site.
  - Custom Code stays out of reach: AI commands can't add, edit, move or remove it, nor remove or move a section that holds it (S19).
    - **Custom components are the one exception** (MO-10, [ADR 0028](../docs/adr/0028-custom-components.md)): an AI may write one's code, behind the compile check, the hidden view and the review card. Its code is untrusted until its owner keeps it, and only then goes into an export, a preview or a publish (ADR 0019). Custom Code itself stays out of an AI's reach.
  - A change to where visitors' money or details go (a field marked `sensitive`: a Buy button's payment link, a Newsletter's form address) always waits for the person's D7 confirmation, on one page too and in Content mode. The question names where the field sends visitors now and where it would, as a browser reads the address (WHATWG URL: look-alike hosts in punycode, `../` resolved) (S18).
  - Main checks every request against the `ai` domain's zod contract before forwarding it, with a cap on its size, and lets only a few wait at once: one command per app. The others are answered `invalid` or `busy` straight away (S21).
  - Site content goes only to the program that asks for it on this computer: the AI app the user added, or, under AIA-19's accepted risk, any other. Webforge itself sends nothing.
  - Tool calls are never logged with their content (same rule as crash reports).
- **Assistant (designed in [ADR 0026](../docs/adr/0026-assistant.md), built in 6.9a–e; AIA-6, AIA-7):**
  - Off by default. Turning it on asks for the app's consent, which says what is sent, to whom and who pays. Each site then asks once more, the first time, unless the model runs on this computer. Both answers are remembered on this computer, never in the site file. _Turn off_ deletes the key.
  - The model is called from main, never the renderer, with `net.fetch`. The OpenRouter key (OAuth PKCE sign-in) or a named server's key lives in the OS keychain through the credential store, and never reaches the renderer.
  - OpenRouter requests ask for zero-data-retention endpoints that don't train (`provider.zdr`, `data_collection: "deny"`), unless the person allows others in _Advanced_, with a warning.
  - The assistant reaches the site only through AI apps' tool layer (ADR 0021), over an in-memory transport: the same checks, confirmations (S18), Custom Code rule (S19), safety version and limits (S20, S21) as an AI app.
  - Context is minimal: the message, the selection by id and title, and what the model reads through the tools. Never Media files, Custom Code, publish settings, credentials or Version History.
  - The conversation lives in main's memory only, and goes when the site closes. Logs keep the model's id, token counts, cost and tool names, never content.
  - A monthly limit ($5 by default) and caps per reply (25 tool calls) are enforced in main.
- **Preview server (F-PV-1):**
  - It listens on this computer (`127.0.0.1`), and for Preview on Phone on one more address: the computer's private IPv4 address on its Wi-Fi or Ethernet, never a virtual adapter's or a VPN's.
  - It serves only the latest build, under a secret base path. The phone's listener has a base of its own, a new one each time it starts, so an address given out before opens nothing (S9).
  - The phone's listener stops by itself after 10 minutes with no request and no page open on it, and when its address leaves the computer's adapters. The window then says so.
  - Each listener answers only requests whose `Host` names its own address, and on this computer `localhost`, with 421 otherwise, before the base is looked at (DNS rebinding, S24).
- **Files in Media (F-ED-24):** accepted by extension and sniffed content type; stored and exported unchanged; never opened, previewed or run inside the editor.
- **Crash reports (local only):**
  - Electron `crashReporter.start({ uploadToServer: false })` for native crashes (minidumps in `app.getPath('crashDumps')`).
  - Main, renderer and worker handlers for uncaught errors and unhandled rejections write a JSON report to `<userData>/crash-reports/crash-<YYYYMMDD-HHMMSS>-<process>.json` (UTC; Windows-safe filename).
  - **Report contents** (`apps/desktop/src/main/diagnostics/crash-reports.ts`):
    - the time, the process, and the kind (main's `uncaught-exception` or `unhandled-rejection`; the renderer's `render-error`, `uncaught-error` or `unhandled-rejection`; or Electron's reason a process went away, with its exit code)
    - whether it was fatal (an error the editor survived, such as a panel showing its fallback, is reported but not announced at the next launch)
    - app, Electron, Chrome, Node and OS versions
    - the error's name and up to 30 stack frames, with paths replaced: the app's own folder becomes `<app>`, any other `<path>`
    - memory usage (RSS and heap, in MB)
  - **Never included:** the error's message (it can quote what the code was working on), breadcrumbs, site content, paths outside the app's own folder, credentials or personal data.
  - Retention: the newest 20 reports, none older than 30 days. An error met while drawing isn't reported again while it's among the last 20 different ones met in the window, or on the canvas, which counts its own: a panel or the canvas that fails is tried again by itself (#2841, #2870), and its repeats would push out every other report.
  - **No automatic upload.** Future enhancement: an in-app viewer and an optional, user-initiated "Share with support".
- **Usage summary (local only, BD-1, BD-5, 5.40):** one file beside the crash reports, `<userData>/usage-summary.json`, written by the main process only (`apps/desktop/src/main/usage/usage-summary.ts`). It is never sent: it makes no network request, and it leaves the computer only when the person saves it and attaches it themselves (BD-2, BD-3).
  - **Contents:** counts and timings from a fixed list of events: sites started (blank, from a template, through the quick start, from an AI app's brief) and by template; first edits, previews, Site Check opened, exports and publishes by kind of host; where the quick start and the tour ended; each command run and each kind of section and element added; failures by code for exports, publishes, saves and adding files, previews that failed, and how many crash reports the folder holds; Site Check's rules by level; AI apps' requests by kind of app, tool and outcome; the Assistant's messages by outcome and its tool calls by tool; the newest 50 timings each of start-up, opening a site, exports and previews, with the pages and pictures; the computer: Webforge's version and channel, the platform, processor, OS version, memory, display scale and the editor's language; a random number for the install (BD-5), and when counting began.
  - **No place for free text:** its zod schema takes numbers, times, the install's random UUID and names from fixed lists in the code only (`usage-summary.test.ts` fails if a field of any other text is added). A site's or page's name, text, file names, pictures, web addresses, host names, email addresses, anything typed, an AI app's request or answer, the computer's or the person's name and paths have no field to go in (`usage-never-recorded.test.ts`).
  - Written in batches (at most every 30 s, and as Webforge exits), checked against its schema when read and written; a file that fails it is set aside and a new one begun, never counted. **Clear** removes everything it holds and draws a new install number.
- **Exported sites:** privacy-first by default (self-hosted fonts, consent banner for GA, click-to-load embeds).

## 10. Performance targets

| Metric                                      | Target                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Cold start to editable canvas (5-page site) | < 3 s on a mid-range laptop                                                                                                                                                                                                                                                                                                                      |
| Keystroke / drag to canvas update           | < 16 ms (no dropped frames)                                                                                                                                                                                                                                                                                                                      |
| CSS-only change → preview browser           | < 100 ms                                                                                                                                                                                                                                                                                                                                         |
| Page re-render in preview                   | < 200 ms                                                                                                                                                                                                                                                                                                                                         |
| Autosave commit                             | < 50 ms, off the UI thread                                                                                                                                                                                                                                                                                                                       |
| Full export, 20 pages, images cached        | < 5 s                                                                                                                                                                                                                                                                                                                                            |
| A first unasked change applied (median)     | < 1 s, measured in CI; reported, not failed, until a week of CI medians                                                                                                                                                                                                                                                                          |
| Installer size                              | ≤ 250 MB on Windows and macOS (product owner, 27 Dec 2026, for the Copilot runtime, [MVP §7](02-mvp-spec.md#7-open-items-to-confirm) item 110; CI's check holds them to 150 MB until [#2868](https://github.com/nexustech/webforge/issues/2868), which puts the runtime in, raises it). Templates and fonts beyond the core set are downloadable |

On `pnpm e2e:perf`'s large page (225 elements), the keystroke and drag row is enforced as long tasks: none over 120 ms while typing and none over 250 ms while dragging, set from CI's Windows and macOS runners ([ADR 0007](../docs/adr/0007-large-page-performance.md)'s addenda, `e2e/perf/large-page.perf.ts`). The editor's own handlers still keep to 16 ms per keystroke. The budgets fail CI's Performance job on Windows; on macOS, whose runner's speed varies twofold, they're reported only (product owner, 14 Dec 2026, #2386; ADR 0007's last addendum).

The autosave commit's 50 ms is the whole commit on a person's machine. CI checks our part of it: the commit's time less the disk's flush (BEGIN and COMMIT, whose fsync is most of a Windows runner's commit, 16 of 20 ms, and varies with the runner's disk), with a median under 15 ms over 15 commits (`e2e/perf/commit.perf.ts`, #1621, product owner, 27 Nov 2026). The flush and the time end to end are recorded and printed on every run, and noted against the 50 ms, not failed. The first change of an opening that asks nothing waits while Version History saves a version first (4.6): its median over five openings, from the change chosen to the change made, is measured by `e2e/perf/version-before-change.perf.ts` (#1949) against 1 s, the limit UR-2 takes before a person's flow breaks. It's reported on each run, not failed, until a week of CI's medians says where it sits; the control shows it's busy meanwhile. The 3 s opening of a site (F-SITE-1) is checked as the median of three openings of each template, each in a freshly launched app (`e2e/perf/open-site.perf.ts`), whose timed steps a miss prints. The cold start's 3 s is held on the median of four launches with a site, after a first one on a new profile that's only reported (`e2e/perf/cold-start.perf.ts`; product owner, 27 Dec 2026, #2992); a miss prints each step's time, on Windows beside its usual one.

## 11. Decision register

| ID           | Decision                                                                                                                                                                                                           | Note                                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| —            | Electron over Tauri; React over Svelte                                                                                                                                                                             | [01](../research/stack/01-electron-vs-tauri.md), [02](../research/stack/02-react-vs-svelte.md)                 |
| U1–U9, D1–D7 | Undo/redo requirements and decisions (session-grouped text, labels, history panel, delete/confirm rules, banner for shared sections)                                                                               | [03](../research/stack/03-undo-redo.md)                                                                        |
| C1–C8        | Paid product licence rules, custom HTML/JS, no import, daisyUI components, shared Header/Footer, Puck adapter, self-contained sites                                                                                | [04](../research/stack/04-canvas-engine.md)                                                                    |
| —            | daisyUI (not Basecoat); no shadcn look in sites                                                                                                                                                                    | [05](../research/stack/05-site-components.md)                                                                  |
| P1–P5        | `.wforge`, periodic autosave, 20 automatic versions, videos deferred, "open version as new site"                                                                                                                   | [06](../research/stack/06-project-file-format.md)                                                              |
| X1–X6        | Flat .html, WebP + JPEG fallback, Site Settings, readable output, tiered checks (stricter publish), developer files (no Astro)                                                                                     | [07](../research/stack/07-export-pipeline.md)                                                                  |
| B1–B7        | Targets, hosting deferred, form presets, GA4, FTP rules, consent scope                                                                                                                                             | [08](../research/stack/08-publishing.md)                                                                       |
| T1–T4        | DIY users, Simple/Advanced mode, structured layout, "Element"                                                                                                                                                      | [product/01](../research/product/01-terminology.md)                                                            |
| M1–M5        | MVP CMS scope, Blog v1.1, Content mode toggle, search/i18n later                                                                                                                                                   | [product/02](../research/product/02-cms.md)                                                                    |
| UI1          | Editor look and feel: Bootstrap Studio-like layout, dark/light tokens, compact density                                                                                                                             | [product/04](../research/product/04-editor-look-and-feel.md)                                                   |
| GA1–GA4      | Competitor gaps: 15 small MVP additions; AI with the user's own account in v1.1 (now v1.0, PH6-5); provider presets deferred; plugin API long-term                                                                 | [product/05](../research/product/05-feature-gap-analysis.md)                                                   |
| UI2–UI4      | Editor UI/UX parity: Bootstrap Studio interactions and Elements' Inspector/Theme Studio ideas in the MVP; Bootstrap Studio's shortcuts as the standard; v1.1 notes, workspaces, display modes, AI panel            | [product/06](../research/product/06-editor-ui-ux-parity.md)                                                    |
| BS9-1–10     | Bootstrap Studio 9.0 review: sticky header and back-to-top in the MVP; v1.1 Blog on a general collections engine; v1.1 extras and AI assistant details                                                             | [bootstrap-studio/06](../research/bootstrap-studio/06-bootstrap-studio-9.md)                                   |
| GA5–GA9      | Elements 3.0 review: connect AI apps (MCP), shared sections, files in Media and `llms.txt` in the MVP; built-in AI assistant and draft pages in v1.1 (both now v1.0: draft pages by PH6-4, the assistant by PH6-5) | [product/05 §3.7](../research/product/05-feature-gap-analysis.md#37-rapidweaver-elements-30-update-2026-10-22) |
| ADR 0003     | `.wforge` on better-sqlite3: prebuilt binaries with no rebuild, its journal mode, and opening a file that may not be trustworthy                                                                                   | [ADR 0003](../docs/adr/0003-wforge-sqlite-storage.md)                                                          |
| ADR 0004     | Puck stays (pinned) behind the `CanvasEngine` adapter, under Webforge's own history: Puck's undo never acts                                                                                                        | [ADR 0004](../docs/adr/0004-puck-with-webforge-history.md)                                                     |
| ADR 0005     | The export pipeline: site components rendered statically into flat files that open from disk with no external requests                                                                                             | [ADR 0005](../docs/adr/0005-export-pipeline-spike.md)                                                          |
| ADR 0006     | Publishing: one `Publisher` interface with credentials outside the destination, Netlify, and the OS keychain for sign-ins                                                                                          | [ADR 0006](../docs/adr/0006-publishing.md)                                                                     |
| ADR 0007     | Editing a large page: Puck stays, with performance work before the beta                                                                                                                                            | [ADR 0007](../docs/adr/0007-large-page-performance.md)                                                         |
| ADR 0008     | A roomier canvas: the window starts maximised, narrower side columns, one panel per column                                                                                                                         | [ADR 0008](../docs/adr/0008-roomier-canvas-layout.md)                                                          |
| ADR 0009     | Colour references: a theme role and shade, one of the theme's own colours (TC-1a), or a field's own colour (`colorRefSchema`)                                                                                      | [ADR 0009](../docs/adr/0009-colour-refs.md)                                                                    |
| ADR 0010     | The React Compiler memoizes the editor through Babel, and `pnpm react-compiler` keeps it compilable                                                                                                                | [ADR 0010](../docs/adr/0010-react-compiler.md)                                                                 |
| ADR 0011     | Layers is always visible, under the left column's tabs, and read-only in Content mode                                                                                                                              | [ADR 0011](../docs/adr/0011-layers-always-visible.md)                                                          |
| ADR 0012     | Every change to a stored shape bumps the site format, with a migration and fixtures                                                                                                                                | [ADR 0012](../docs/adr/0012-site-format-migrations.md)                                                         |
| ADR 0013     | A second connection, in a worker, writes large blobs, behind a store gate in main                                                                                                                                  | [ADR 0013](../docs/adr/0013-store-gate.md)                                                                     |
| ADR 0014     | Time in tests on a busy machine: measure the work where a clock isn't the point                                                                                                                                    | [ADR 0014](../docs/adr/0014-time-budgets-under-load.md)                                                        |
| ADR 0015     | The preview server: opens in the default browser, listens on `127.0.0.1` under one secret path, builds in its own worker                                                                                           | [ADR 0015](../docs/adr/0015-preview-server.md)                                                                 |
| ADR 0016     | Site Check's rules run in the renderer, from `packages/site-check`                                                                                                                                                 | [ADR 0016](../docs/adr/0016-site-check-in-the-renderer.md)                                                     |
| ADR 0017     | The site's own code in the export: `custom.css` and `custom.js` as files of their own, head and body HTML last                                                                                                     | [ADR 0017](../docs/adr/0017-site-code-in-the-export.md)                                                        |
| ADR 0018     | Publishing runs as a job in the export worker, publishes a version, and keeps destinations beside the site                                                                                                         | [ADR 0018](../docs/adr/0018-publishing-from-a-version.md)                                                      |
| ADR 0019     | Code trust: the owner confirms code from someone else's site file, per site and per piece, on this computer                                                                                                        | [ADR 0019](../docs/adr/0019-code-trust.md)                                                                     |
| ADR 0020     | Storage format 2: what a version records (reason, site format, picture, where it was published), and the first schema migration                                                                                    | [ADR 0020](../docs/adr/0020-storage-format-2.md)                                                               |
| ADR 0021     | AI apps reach Webforge over MCP on loopback HTTP, and Claude Desktop through a bundled extension                                                                                                                   | [ADR 0021](../docs/adr/0021-mcp-transport.md)                                                                  |
| ADR 0022     | Benchmarks in `bench/`, compared with `main` in one CI job                                                                                                                                                         | [ADR 0022](../docs/adr/0022-benchmarks.md)                                                                     |
| ADR 0023     | The editor's own `webforge-app://` scheme, and what may run in the canvas                                                                                                                                          | [ADR 0023](../docs/adr/0023-app-scheme-and-canvas-boundary.md)                                                 |
| ADR 0024     | Updates: GitHub Releases as electron-updater's feed; Beta and Stable channels from the prerelease flag                                                                                                             | [ADR 0024](../docs/adr/0024-update-feed-and-channels.md)                                                       |
| ADR 0025     | Collections: an item is a page, wrapped in its collection's shared design (the Blog, 6.10a)                                                                                                                        | [ADR 0025](../docs/adr/0025-collections.md)                                                                    |
| ADR 0026     | The assistant: one OpenAI-compatible client in main, OpenRouter sign-in, consent, and the panel's contract (6.9a–d, PH6-5)                                                                                         | [ADR 0026](../docs/adr/0026-assistant.md)                                                                      |
| ADR 0027     | Main's strings: a catalogue of its own, made from the keys it names                                                                                                                                                | [ADR 0027](../docs/adr/0027-main-strings.md)                                                                   |
| ADR 0028     | Custom components: compiled by sucrase in a process of its own, drawn in a hidden view, descriptors kept in the site file so no draw blocks start-up; replaces "no runtime plugin loader"                          | [ADR 0028](../docs/adr/0028-custom-components.md)                                                              |
| ADR 0029     | The storage writer builds a new site's file, documents included (amends ADR 0003 and 0013)                                                                                                                         | [ADR 0029](../docs/adr/0029-the-writer-builds-a-new-site.md)                                                   |
| ADR 0030     | The assistant's Copilot provider: GitHub's runtime as a child process, given only our tools, and a reply's rules in one place for every engine (6.37)                                                              | [ADR 0030](../docs/adr/0030-copilot-runtime.md)                                                                |
