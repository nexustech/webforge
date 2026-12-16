// Which React build a bundle of main's carries (#2539): main is a server-side build, which vite
// leaves to read `process.env.NODE_ENV` as it runs, and nothing sets it, so the export worker took
// React's development build. Its build defines it (`electron.vite.config.ts`); these say so.

/**
 * A module of React's development build, by the path its bundle comment gives:
 * `react.development.js`, `react-dom-server.node.development.js` and the like. It needs the comments
 * rolldown writes; a minified main would have none, and only the `NODE_ENV` check would hold.
 */
const REACT_DEVELOPMENT = /node_modules\/react(?:-dom)?\/cjs\/[\w.-]+\.development\.js/;

/** What in `code` would pick or carry React's development build, if anything. */
function developmentIn(code: string): string | undefined {
  return code.includes("process.env.NODE_ENV")
    ? "process.env.NODE_ENV"
    : REACT_DEVELOPMENT.exec(code)?.[0];
}

/** Each script that would pick or carry React's development build, as `file: what`. */
export function reactDevelopmentFiles(
  scripts: readonly { file: string; code: string }[],
): string[] {
  return scripts.flatMap(({ file, code }) => {
    const found = developmentIn(code);
    return found === undefined ? [] : [`${file}: ${found}`];
  });
}
