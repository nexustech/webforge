# @webforge/pipeline

Builds a self-contained static site from a `SiteSnapshot` and writes it to a folder ([research 07](../../research/stack/07-export-pipeline.md), [ADR 0005](../../docs/adr/0005-export-pipeline-spike.md)). Preview mode and progress events come in Phase 3. Site Check's rules are in `packages/site-check`, run in the renderer ([ADR 0016](../../docs/adr/0016-site-check-in-the-renderer.md)).

## Public API

- `@webforge/pipeline` (`src/index.ts`):
  - `buildSite(snapshot, library, resources)` → `{ files, report }`. It produces:
    - flat `page.html` files with relative links (X1), which work from disk and in any folder of a host. The one exception is `404.html`, the "Page not found" page (F-ED-20, 3.5). Hosts serve it at any missing address, however many folders deep, so its links, stylesheet, script and images start at the site's root, `/`. The trade-offs:
      - It shows its styles and photos only over http, never from disk. Hosts serve it that way.
      - On a site hosted in a folder (a GitHub project page, `user.github.io/site/`), it misses its styles and its links leave the site. Every other page still works.
      - The root is never the web address. That way the page also works on a host's own address (`rosas.netlify.app`, a preview deploy) before the domain points there.
    - the site files (3.5):
      - `robots.txt`;
      - `sitemap.xml`, with a web address;
      - `site.webmanifest`, with the icon set;
      - share and search tags in each page's head;
      - `{year}` filled in;
      - `llms.txt` and a Markdown copy of each page, when _Help AI tools read your site_ is on (F-EX-5);
    - readable CSS compiled with Tailwind v4 and daisyUI from the classes the pages use (X4);
    - `assets/js/webforge.<hash>.js`, only when a component needs it;
    - the fonts the theme uses, and only those (2.2);
    - WebP images with a JPEG/PNG fallback at 640/1280/1920 px, never upscaled (X2). One over 16,383 px tall, the most a WebP holds, at the widest of these it has, once cropped, stops the build as `image-too-tall`, naming it (#2851, `exportedFit` in `@webforge/model`). A JPEG in print colours (CMYK), which the decoder can't read, stops it as `print-colours` (#2880);
    - for a picture some page shows as wide as the window, that picture at 2560 px too, or as wide as its original (#2812). A component says so with `Picture`'s `spansWindow`: a section's background, a Hero's picture behind its text or centred at Full, an Image or a Carousel's Images at Full, the first of a Gallery's _First image large_, two across at Full. The pages' HTML names the file, so it's made after they're drawn (`windowWideStage`). An export and a publish have it, a preview doesn't (`buildEvents` says so, in one place): each takes 3 to 4 seconds to make from a large photo. A visitor loads it on any screen with clearly more than 1920 pixels across: a monitor wider than that, a laptop or tablet with a sharp screen, many phones held sideways. A phone held upright doesn't.

    Throws `BuildError` (`invalid-site`, `missing-font`). Broken page links, and an element of a component the list lacks (left out), are reported as warnings.
  - `writeSiteFolder(files, folder)`: writes to a staging folder and swaps it in. Replaces only an empty folder or one holding nothing but an earlier export (the `.webforge-export` marker lists the files it wrote), else throws `WriteError` (`folder-not-empty`, `write-failed`).
  - `PipelineResources`, `compileCodecs(bytes)`: the files the pipeline needs, supplied by the caller (Tailwind stylesheets, the daisyUI plugin, jSquash WebAssembly codecs, and `readFont(face)` for the font files a site uses, which the build checks against the font catalogue's SHA-256). `fonts` adds the families downloaded on the computer (2.2) to the catalogue's; `buildSiteCss` takes them as its `fonts` option too. The catalogue's font packages are this package's dependencies; `loadNodeResources` reads them, and the desktop build copies them into the installer.
- `@webforge/pipeline/compile-component` (`src/compile-component.ts`): `compileComponent(source)` compiles one of a site's own components (ADR 0028 point 1), TSX to a CommonJS module, or says why it's refused, by line. It runs nothing it reads. A short source can keep it busy for minutes or take hundreds of megabytes, so call it where it can be stopped, apart from everything else.
- `@webforge/pipeline/node` (`src/node-resources.ts`): `loadNodeResources()` loads those resources from `node_modules`, for tests and Node scripts. The desktop app's export worker bundles them instead.

```ts
const built = await buildSite(snapshot, siteLibrary, await loadNodeResources());
await writeSiteFolder(built.files, "C:/Users/sam/Desktop/my-site");
```

## Tests

- Unit tests next to the code; integration and golden tests in `test/`.
- `test/golden/` holds the reviewed `index.html`, `about.html`, `webforge.js`, `llms.txt`, `index.md` and `about.md` of the fixture site (`@webforge/test-utils`). A change to the output shows up as a diff in review. Update them with `vitest -u` only when the change is intended. Biome leaves these files alone.

## Boundaries

- No React of its own; renders only through `site-components`.
- Runs in Node (the export utility process), never in the renderer.
- Core package: coverage ≥ 90% lines / ≥ 85% branches.
