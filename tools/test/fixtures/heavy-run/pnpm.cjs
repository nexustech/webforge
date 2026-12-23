// A stand-in for pnpm, for the heavy-run tests (#2131): it records the arguments it was given,
// whether it runs inside a heavy run (WEBFORGE_HEAVY_RUN) and whether the lock's port was held
// while it ran, adding them to the JSON list in the file PROBE_OUT names (one entry a call), then
// exits with PROBE_EXIT, or 1 when an argument is PROBE_FAIL (a script that fails, #2722). Its
// name is pnpm.cjs so heavy-run.ts takes it for pnpm when npm_execpath names it.
const { existsSync, readFileSync, writeFileSync } = require("node:fs");
const { createServer } = require("node:net");

const record = (portHeld) => {
  const out = process.env.PROBE_OUT;
  const calls = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : [];
  const argv = process.argv.slice(2);
  calls.push({ argv, heavyRun: process.env.WEBFORGE_HEAVY_RUN ?? null, portHeld });
  writeFileSync(out, JSON.stringify(calls));
  const fails = process.env.PROBE_FAIL !== undefined && argv.includes(process.env.PROBE_FAIL);
  process.exit(fails ? 1 : Number(process.env.PROBE_EXIT ?? 0));
};

const server = createServer();
server.once("error", (error) => record(error.code === "EADDRINUSE"));
server.listen({ host: "127.0.0.1", port: Number(process.env.WEBFORGE_HEAVY_RUN_PORT) }, () =>
  server.close(() => record(false)),
);
