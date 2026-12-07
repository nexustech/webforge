// Text edits for the scripts that register what they write in files that exist (#1985): `pnpm
// scaffold` and `pnpm new-component`. Each finds its place by what's there and throws when it
// isn't: the scripts' tests run them on the repository's files, so a moved anchor fails a test
// before anyone runs it. Imported as `@webforge/tools/lib/text-edits`.

/** `text` with `insertion` before `anchor`'s first occurrence (after `from`, if given). */
export function insertBefore(text: string, anchor: string, insertion: string, from = 0): string {
  const at = text.indexOf(anchor, from);
  if (at === -1) throw new Error(`can't find ${JSON.stringify(anchor.trim())}`);
  return `${text.slice(0, at)}${insertion}${text.slice(at)}`;
}

/** `text` with `insertion` after `anchor`'s first occurrence. */
export function insertAfter(text: string, anchor: string, insertion: string): string {
  const at = text.indexOf(anchor);
  if (at === -1) throw new Error(`can't find ${JSON.stringify(anchor.trim())}`);
  return `${text.slice(0, at + anchor.length)}${insertion}${text.slice(at + anchor.length)}`;
}

/** `text` with `line` after its last import. */
export function addImportLine(text: string, line: string): string {
  const imports = [...text.matchAll(/^import [^;]*;$/gm)];
  const last = imports.at(-1);
  if (last === undefined) return `${line}\n${text}`;
  const end = last.index + last[0].length + 1;
  return `${text.slice(0, end)}${line}\n${text.slice(end)}`;
}

/**
 * `text` importing `name` from `module`: added to an import of that module if there is one (a
 * type-only import if `type`), else a new import.
 */
export function addImport(text: string, module: string, name: string, type = false): string {
  const escaped = module.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const existing = new RegExp(`import ${type ? "type " : ""}\\{([^}]*)\\} from "${escaped}";`).exec(
    text,
  );
  if (existing !== null) {
    const names =
      existing[1]
        ?.split(",")
        .map((each) => each.trim())
        .filter((each) => each !== "") ?? [];
    if (names.includes(name)) return text;
    const replaced = `import ${type ? "type " : ""}{ ${[...names, name].join(", ")} } from "${module}";`;
    return text.replace(existing[0], replaced);
  }
  return addImportLine(text, `import ${type ? "type " : ""}{ ${name} } from "${module}";`);
}

/** `text` with `entry` last in the list or object that `opening` starts and `closing` ends. */
export function addEntry(text: string, opening: string, closing: string, entry: string): string {
  const start = text.indexOf(opening);
  if (start === -1) throw new Error(`can't find ${JSON.stringify(opening)}`);
  const end = text.indexOf(closing, start);
  if (end === -1) throw new Error(`can't find the end of ${JSON.stringify(opening)}`);
  // A closing on a line of its own ("\n}") stays there: the entry goes on the line before it.
  const at = closing.startsWith("\n") ? end + 1 : end;
  return `${text.slice(0, at)}  ${entry}\n${text.slice(at)}`;
}
