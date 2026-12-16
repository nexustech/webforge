// Bundles each benchmark as the app ships its code (#2226, ADR 0022 decision 5), so what's timed
// is the code itself, not vitest's module runner: under the runner every call to an imported
// function goes through a getter first (#2218), which the app's bundles never pay.
//
// Each `src/*.bench.ts` becomes one file, `dist/<name>.bench.mjs`, with the workspace packages and
// their dependencies inlined and nothing split out: a chunk it imported would go through the runner
// too. `vitest bench` then runs the bundles (`vitest.config.ts`).

import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { type BuildOptions, build, type Plugin } from "rolldown";

const here = import.meta.dirname;
const dist = join(here, "dist");

/**
 * The file in a run's results that says its benchmarks ran bundled. `tools/src/compare-bench.ts`
 * looks for it by this name: it compares two runs only if both have it, or neither (#2226).
 */
const BUNDLED_MARKER = "bundled";

/**
 * Each workspace module keeps its own `import.meta.url` and `import.meta.dirname`, the paths it has
 * from source, rather than the bundle's: the pipeline finds the image codecs, Tailwind's
 * stylesheets and the fonts from its own place (`node-resources.ts`), and the test kit its
 * fixtures (`sample-site.ts`). The app's own bundles bring those in by plugins of their own
 * (`electron.vite.config.ts`). Packages from `node_modules` are left alone: they find nothing the
 * benchmarks reach this way, and some assign `import.meta.url`.
 */
const ownPlace: Plugin = {
  name: "webforge:own-import-meta",
  transform: {
    filter: { id: { exclude: /[\\/]node_modules[\\/]/ } },
    handler(code, id) {
      if (!code.includes("import.meta.")) return null;
      const place: Record<string, string> = {
        url: pathToFileURL(id).href,
        dirname: dirname(id),
        filename: id,
      };
      // Each swap stays on its line, so the source map's lines still hold (`map: null`).
      return {
        code: code.replace(/\bimport\.meta\.(url|dirname|filename)\b/g, (whole, key: string) =>
          place[key] === undefined ? whole : JSON.stringify(place[key]),
        ),
        map: null,
      };
    },
  },
};

// The last build's bundles go first, so a build that fails part way never leaves stale ones for
// vitest to run. Only those: `dist/types` is TypeScript's (tsconfig.base.json's outDir).
if (existsSync(dist)) {
  for (const file of readdirSync(dist)) {
    if (/\.bench\.mjs(\.map)?$/.test(file)) rmSync(join(dist, file));
  }
}

const entries = readdirSync(join(here, "src"))
  .filter((file) => file.endsWith(".bench.ts"))
  .sort();
if (entries.length === 0) throw new Error("No benchmarks in bench/src");

await build(
  entries.map(
    (file): BuildOptions => ({
      input: { [basename(file, ".ts")]: join(here, "src", file) },
      cwd: here,
      plugins: [ownPlace],
      platform: "node",
      external: [
        // The runner, which runs the bundles.
        /^vitest(\/|$)/,
        // Node's own modules.
        /^node:/,
        // Loads its native file by a path relative to its own module, which a bundle would break.
        "better-sqlite3",
      ],
      transform: {
        // As main's bundle, which the export worker and the storage writer are part of: electron-vite
        // targets the Node of the app's Electron (45, so its newest, Node 24.18).
        target: "node24.18",
        // The site components' JSX, as their own tsconfig compiles it (`react-jsx`).
        jsx: "react-jsx",
        // React's production build, as the app's bundles have, not its development checks.
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
      },
      // `__PURE__` annotations are ignored: React's `jsx` calls and others carry them, and a benchmark
      // that called one without using its result would time nothing (critique point 2).
      treeshake: { annotations: false },
      output: {
        dir: dist,
        format: "esm",
        entryFileNames: "[name].mjs",
        // One file: the dynamic imports (the catalogue's data, daisyUI's) inlined, no chunk shared.
        codeSplitting: false,
        // Readable, with source maps, so a failure's stack names the source's lines.
        minify: false,
        sourcemap: true,
      },
    }),
  ),
);

// The results folder says how its benchmarks ran, for the comparison of two commits.
const results = join(here, "results");
if (!existsSync(results)) mkdirSync(results, { recursive: true });
writeFileSync(join(results, BUNDLED_MARKER), "Each benchmark ran bundled (bench/build.ts).\n");
