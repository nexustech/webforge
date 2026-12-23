// The site build's code stage: its scripts and its own code (#2637).
import type { BundledFile, SiteSnapshot } from "@webforge/model";
import { BEHAVIOUR_SCRIPTS } from "@webforge/site-components";
import { minifiedJs } from "../minify.js";
import type { PipelineResources } from "../resources.js";
import { scriptMistake } from "../script-mistake.js";
import { toBundled } from "../site-code.js";
import { bytesOf, contentHash, stopIfCancelled } from "./shared.js";
import type { BuildState } from "./types.js";

/** The site's own `custom.css` or `custom.js` as its file holds it, or nothing when it's empty. */
function ownCode(code: string | undefined): string | undefined {
  const trimmed = code?.trim() ?? "";
  return trimmed === ""
    ? undefined
    : `${trimmed}
`;
}

/**
 * The site's scripts and its own code: webforge.js from the behaviours it uses, the files kept
 * with it, and its custom.css and custom.js. Nothing is written yet, as the pages name them.
 */
export async function codeStage(
  state: BuildState,
  site: SiteSnapshot,
  behaviours: readonly (keyof typeof BEHAVIOUR_SCRIPTS)[],
  minify: boolean,
  resources: PipelineResources,
) {
  const { warnings, signal } = state;
  const readableScript =
    behaviours.length === 0
      ? undefined
      : [
          "/* webforge.js: behaviours for this site's components. Classic script, no modules. */",
          // defineComponent checks every behaviour a component names is in behaviours/.
          ...behaviours.flatMap((name) => BEHAVIOUR_SCRIPTS[name]?.trim() ?? []),
          "",
        ].join("\n\n");
  // Minified before it's named, so its name still changes only when it does.
  const script =
    readableScript !== undefined && minify ? await minifiedJs(readableScript) : readableScript;
  const scriptPath =
    script === undefined ? undefined : `assets/js/webforge.${contentHash(script)}.js`;

  // The site's own code (F-ED-15, 3.9): custom.css after the site's stylesheet and custom.js after
  // webforge.js, each a file of its own and as the person wrote it, *Minify output* or not, as
  // Custom Code's scripts and styles are.
  // The files kept with the site (Download and bundle, 3.9), which its code names by address. One
  // whose bytes the site file doesn't have keeps its address, and the report says so.
  const vendorFiles = new Map<string, Uint8Array>();
  const bundled: BundledFile[] = [];
  for (const file of site.code?.bundled ?? []) {
    stopIfCancelled(signal);
    const data = await bytesOf({ hash: file.hash }, resources, file.mime);
    if (data === undefined) {
      warnings.push({ code: "missing-kept-file", page: "", detail: file.file });
      continue;
    }
    bundled.push(file);
    vendorFiles.set(`assets/vendor/${file.file}`, data);
  }
  // custom.css is in assets/css/, two folders from the site's root.
  const customCssText = ownCode(site.code?.css);
  const customCss =
    customCssText === undefined ? undefined : toBundled(bundled, "../../")(customCssText);
  const customCssPath =
    customCss === undefined ? undefined : `assets/css/custom.${contentHash(customCss)}.css`;
  const customJs = ownCode(site.code?.js);
  const customJsPath =
    customJs === undefined ? undefined : `assets/js/custom.${contentHash(customJs)}.js`;
  if (customJs !== undefined) {
    const line = await scriptMistake(customJs);
    if (line !== undefined) warnings.push({ code: "custom-script", page: "", detail: `${line}` });
  }
  return {
    script,
    scriptPath,
    vendorFiles,
    bundled,
    customCss,
    customCssPath,
    customJs,
    customJsPath,
  };
}
