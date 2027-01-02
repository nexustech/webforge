import { COMPONENT_SOURCE_MAX } from "@webforge/model";
import ts from "typescript6";
import { type CheckedTypes, findingsIn, unreadable } from "./type-findings.js";

// Checks the types of a site's own component (#2167, ADR 0028 point 8) with TypeScript 6, the last
// one that is JavaScript. Text in, problems out: nothing of the component runs, and TypeScript is
// given the texts it may know and no way to the disk. At @webforge/pipeline/check-types, apart from
// everything else, as it loads 9 MB.
//
// A component can be written to keep TypeScript busy for minutes or fill its memory, so the caller
// runs this where it can be stopped, in a process with nothing else in it.

/** The texts TypeScript knows, and no others: `@webforge/tools/type-files` gathers them. */
export type TypeFiles = {
  readonly files: Readonly<Record<string, string>>;
  /** For each of them that imports: the path of each module it names. */
  readonly links: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** The path of each module a component may import. */
  readonly modules: Readonly<Record<string, string>>;
};

/** Where the component is, for TypeScript, and the names it knows besides JavaScript's. */
const COMPONENT = "/component.tsx";
const GLOBALS = "/globals.d.ts";

/**
 * The browser's own names a component may rightly use, as anything at all. Not TypeScript's list of
 * them: a browser has a `name`, a `status` and a `top` of its own, so a forgotten field would pass.
 */
const GLOBAL_NAMES = `declare var ${[
  "AbortController",
  "Blob",
  "Event",
  "IntersectionObserver",
  "MutationObserver",
  "ResizeObserver",
  "TextDecoder",
  "TextEncoder",
  "URL",
  "URLSearchParams",
  "atob",
  "btoa",
  "cancelAnimationFrame",
  "clearInterval",
  "clearTimeout",
  "console",
  "crypto",
  "document",
  "fetch",
  "localStorage",
  "matchMedia",
  "navigator",
  "performance",
  "queueMicrotask",
  "requestAnimationFrame",
  "sessionStorage",
  "setInterval",
  "setTimeout",
  "structuredClone",
  "window",
]
  .map((name) => `${name}: any`)
  .join(", ")};`;

const OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ESNext,
  lib: ["lib.esnext.d.ts"],
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.ReactJSX,
  strict: true,
  // On, so an empty list or a null that's filled later takes what it's given. What it says of code
  // without types, as plain JavaScript is, nobody is told (`type-findings.ts`).
  noImplicitAny: true,
  noImplicitThis: false,
  useUnknownInCatchVariables: false,
  skipLibCheck: true,
  noEmit: true,
  types: [],
};

/** Makes the check, which loads the library at its first use. It answers undefined for code it can't take. */
export function createTypeCheck(types: TypeFiles): (source: string) => CheckedTypes | undefined {
  let source = "";
  let version = 0;
  const texts = new Map<string, ts.IScriptSnapshot>();
  const textOf = (path: string): string | undefined => {
    if (path === COMPONENT) return source;
    if (path === GLOBALS) return GLOBAL_NAMES;
    return Object.hasOwn(types.files, path) ? types.files[path] : undefined;
  };
  const pathOf = (name: string, from: string): string | undefined => {
    const known = from === COMPONENT ? types.modules : types.links[from];
    return known !== undefined && Object.hasOwn(known, name) ? known[name] : undefined;
  };
  // All TypeScript can ask: none of it reaches the disk, whatever the component names.
  const host: ts.LanguageServiceHost = {
    getCompilationSettings: () => OPTIONS,
    getScriptFileNames: () => [GLOBALS, COMPONENT],
    getScriptVersion: (path) => (path === COMPONENT ? String(version) : "1"),
    getScriptSnapshot: (path) => {
      const text = textOf(path);
      if (text === undefined) return undefined;
      if (path === COMPONENT) return ts.ScriptSnapshot.fromString(text);
      const known = texts.get(path) ?? ts.ScriptSnapshot.fromString(text);
      texts.set(path, known);
      return known;
    },
    getCurrentDirectory: () => "/",
    getDefaultLibFileName: () => "/lib/lib.esnext.d.ts",
    fileExists: (path) => textOf(path) !== undefined,
    readFile: textOf,
    useCaseSensitiveFileNames: () => true,
    resolveModuleNameLiterals: (names, from) =>
      names.map(({ text }) => {
        const path = pathOf(text, from);
        return {
          resolvedModule:
            path === undefined
              ? undefined
              : { resolvedFileName: path, extension: ".d.ts", isExternalLibraryImport: true },
        };
      }),
  };
  const start = () => ts.createLanguageService(host);
  let service = start();

  return (next) => {
    if (next.length > COMPONENT_SOURCE_MAX) return undefined;
    source = next;
    version += 1;
    try {
      const [unread] = service.getSyntacticDiagnostics(COMPONENT);
      if (unread !== undefined) return unreadable(unread);
      const program = service.getProgram();
      const file = program?.getSourceFile(COMPONENT);
      if (program === undefined || file === undefined) return undefined;
      const contract = types.modules["@webforge/component"] ?? "";
      return findingsIn(service.getSemanticDiagnostics(COMPONENT), {
        file,
        checker: program.getTypeChecker(),
        isContract: (node) => node.getSourceFile().fileName === contract,
      });
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      // Nested too deep to read. What it left half done goes with it.
      service = start();
      return undefined;
    }
  };
}
