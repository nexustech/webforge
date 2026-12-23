# @webforge/i18n

UI strings (English for the MVP) and the `t()` lookup used by every user-facing string. Wording comes from the glossary in [`research/product/01-terminology.md`](../../research/product/01-terminology.md): Site → Page → Section → Element.

## Public API

- `t(key, params?)`: returns the string for `key`, replacing `{placeholder}`s with `params`.
- `MessageKey`: the type of a key. Unknown keys, and missing or unknown params, are type errors.

```ts
import { t } from "@webforge/i18n";

t("app.version", { version: "1.2.0" }); // "Version 1.2.0"
```

## Boundaries

- Framework-free: no React, no Electron. Used by both the main process and the renderer.
- No hard-coded UI strings elsewhere: add a key to the area file under `src/en/` instead (`pnpm ui-strings` checks the renderer, editor-ui, engine and site-components).

## Names that are data, not UI strings

Some names come with the content they name and aren't translated, as a font's family name isn't. The icon picker shows each Lucide icon by its name ("arrow right", from `arrow-right`) and finds it by Lucide's English tags. They are the icon set's own names, like font names, not forgotten strings (PH2-4, 2.9b). A translated icon catalogue can replace them later.

## Catalogue layout

The English catalogue is split by area: one file per area under `src/en/`, assembled in `src/en.ts`. Each key lives in exactly one area (a test checks this), so work on different areas edits different files.

| Area         | File               | What                                                                            |
| ------------ | ------------------ | ------------------------------------------------------------------------------- |
| `app`        | `en/app.ts`        | App name and version                                                            |
| `shell`      | `en/shell.ts`      | Title bar, menus, commands                                                      |
| `panels`     | `en/panels.ts`     | Editor panels (Undo History, Pages, Layers…)                                    |
| `site`       | `en/site.ts`       | New/open site, Site Settings                                                    |
| `siteCheck`  | `en/siteCheck.ts`  | Site Check: its panel, its rules' verdicts and fixes (3.6)                      |
| `storage`    | `en/storage.ts`    | Saving, backups, recovery                                                       |
| `canvas`     | `en/canvas.ts`     | The page canvas                                                                 |
| `history`    | `en/history.ts`    | Undo step labels (D2)                                                           |
| `export`     | `en/export.ts`     | Exporting to a folder                                                           |
| `fonts`      | `en/fonts.ts`      | The font catalogue's categories and pairings, in the Theme panel's picker (2.2) |
| `puck`       | `en/puck.ts`       | Text inside the Puck editor, mapped by `puckDictionary()` in `@webforge/engine` |
| `publish`    | `en/publish.ts`    | Publish destinations, connecting to them, and publishing (Phase 4)              |
| `theme`      | `en/theme.ts`      | The Theme tab (2.3a)                                                            |
| `templates`  | `en/templates.ts`  | New Site's templates, their business types and starting themes (2.14a)          |
| `ai`         | `en/ai.ts`         | AI apps' changes as Undo History names them, and what they ask (4.8)            |
| `aiApps`     | `en/aiApps.ts`     | Pairing AI apps and seeing them (4.9)                                           |
| `assistant`  | `en/assistant.ts`  | The Assistant's panel (6.9c, ADR 0026)                                          |
| `versions`   | `en/versions.ts`   | Version History (4.6)                                                           |
| `help`       | `en/help.ts`       | The Help window and its ways in (5.4b)                                          |
| `onboarding` | `en/onboarding.ts` | The tour and first-time tips (5.4a)                                             |
| `updates`    | `en/updates.ts`    | Webforge's own updates (0.5a)                                                   |
| `find`       | `en/find.ts`       | Find and Replace (6.2)                                                          |
| `stylesheet` | `en/stylesheet.ts` | The Stylesheet panel (6.8)                                                      |
| `notes`      | `en/notes.ts`      | Notes on elements (UX-17)                                                       |
| `blog`       | `en/blog.ts`       | The Blog and its posts (6.10a, ADR 0025)                                        |

A new area is a new file under `src/en/`, imported in `src/en.ts` and added to the `areas` list and the spread into `en`.

Two catalogues are kept apart from `areas`:

- **`en/components/<family>.ts`:** the site components' words, a file per family (2.19): their names and fields, the exported site's text and the starter page. `src/components.ts` adds them to the app's, as `@webforge/i18n/components`.
- **`en/main.ts`:** the messages main shows, written by `pnpm main-strings` from the keys main's code names (#1317). Don't edit it by hand.

## Entry points

- **`@webforge/i18n`:** `t()` and the app's catalogue, as above.
- **`@webforge/i18n/components`:** the whole catalogue, the site components' words included, for the editor and the export worker.
- **`@webforge/i18n/site-text`:** the site's own labels in its language (6.12), apart, so the app's start-up doesn't load other languages' catalogues.
- **`@webforge/i18n/main`:** `t()` over main's own catalogue, so main's start-up never loads the editor's (`main-start.spec.ts`).
- **`@webforge/i18n/avoided-words`:** the glossary's avoided words and their everyday ones (#1736, #1933), for the checks and the search that read them.
