import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/**
 * Where Copilot's runtime is: the one place that knows (6.37c). In the installed packages now, for
 * development and tests; 6.37e puts it beside the packaged app, and could fetch it instead.
 */
export function runtimePath(): string {
  const target = `${process.platform}-${process.arch}`;
  // The SDK brings the runtime's package, so it's found from the SDK's own folder.
  const ours = createRequire(import.meta.url);
  const sdk = createRequire(ours.resolve("@microsoft/copilot-sdk"));
  const program = process.platform === "win32" ? "copilot-runtime.exe" : "copilot-runtime";
  return join(
    dirname(sdk.resolve(`@microsoft/copilot-sdk-${target}/package.json`)),
    "prebuilds",
    target,
    program,
  );
}
