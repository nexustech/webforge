import { prepare, startCheck } from "./copilot-check/program.js";

// THE CHECK (#2865), on the scratch branch only: never merges. This build is the check's program,
// not Webforge: it never starts the app.
prepare();
void startCheck();
