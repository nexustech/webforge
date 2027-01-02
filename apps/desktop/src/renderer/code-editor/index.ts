/**
 * The code editor the site's own code is written in (CT-8, #1223): the Stylesheet's and the code fields'. Another area
 * imports only from this file (`pnpm deps`, B2). It gives the component, which loads CodeMirror when
 * it's first drawn, and nothing that needs CodeMirror, so no window loads that by accident.
 */
export { CodeEditor } from "./CodeEditor.js";
export type { CodeProblem } from "./editor.js";
export type { CodeChecks } from "./marks.js";
export { createSiteFacts, pageAnchors, type SiteNames } from "./site-names.js";
