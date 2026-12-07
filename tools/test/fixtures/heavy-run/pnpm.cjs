// A stand-in for pnpm, for the heavy-run tests (#2131): it records the arguments it was given,
// whether it runs inside a heavy run (WEBFORGE_HEAVY_RUN) and whether the lock's port was held
// while it ran, in the JSON file PROBE_OUT names, then exits with PROBE_EXIT. Its name is pnpm.cjs
// so heavy-run.ts takes it for pnpm when npm_execpath names it.
const { writeFileSync } = require("node:fs");
const { createServer } = require("node:net");

const record = (portHeld) => {
  writeFileSync(
    process.env.PROBE_OUT,
    JSON.stringify({
      argv: process.argv.slice(2),
      heavyRun: process.env.WEBFORGE_HEAVY_RUN ?? null,
      portHeld,
    }),
  );
  process.exit(Number(process.env.PROBE_EXIT ?? 0));
};

const server = createServer();
server.once("error", (error) => record(error.code === "EADDRINUSE"));
server.listen({ host: "127.0.0.1", port: Number(process.env.WEBFORGE_HEAVY_RUN_PORT) }, () =>
  server.close(() => record(false)),
);
