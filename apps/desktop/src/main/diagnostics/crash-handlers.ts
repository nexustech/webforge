import { type ErrorDetails, workerCrashSchema } from "../../shared/error-details.js";
import { createPerMinute } from "../../shared/per-minute.js";
import { logFailure } from "../log.js";
import {
  buildCrashReport,
  type CrashContext,
  type CrashProcess,
  type CrashReports,
} from "./crash-reports.js";

/** `render-process-gone` / `child-process-gone` details, as Electron reports them. */
type GoneDetails = {
  readonly reason: string;
  readonly exitCode: number;
  readonly type?: string;
  /** A utility process's own name (`serviceName`). */
  readonly name?: string;
};

/** The Electron and Node objects the handlers attach to; fakes in tests. */
export type CrashSources = {
  readonly process: {
    on(
      event: "uncaughtException" | "unhandledRejection",
      listener: (error: unknown) => void,
    ): unknown;
  };
  readonly app: {
    on(
      event: "render-process-gone",
      listener: (event: unknown, contents: unknown, details: GoneDetails) => void,
    ): unknown;
    on(
      event: "child-process-gone",
      listener: (event: unknown, details: GoneDetails) => void,
    ): unknown;
  };
  /** Electron's `crashReporter`: native crashes become minidumps in `crashDumps`. */
  readonly crashReporter: { start(options: { uploadToServer: boolean; compress: boolean }): void };
};

/**
 * At most this many reports a minute from other processes: an error on every render mustn't fill
 * the disk or slow the app down.
 */
const MAX_REPORTED_PER_MINUTE = 5;

/** What another process reported (R3): a renderer error, or a utility process that crashed. */
type ReportedError = {
  readonly process: CrashProcess;
  readonly kind: string;
  readonly error: ErrorDetails;
  /** Whether Webforge or a window went away; see `CrashReport.fatal`. */
  readonly fatal: boolean;
};

/** What {@link installCrashHandlers} gives for errors other processes report (R3). */
export type CrashReporting = {
  /** Writes a report of what another process said about an error, unless it says too much. */
  readonly report: (reported: ReportedError) => void;
  /**
   * Writes a report when one of `worker`'s messages says it crashed. The worker exits next, and
   * whoever runs it takes that as a failed job; Webforge itself goes on. Returns `worker`.
   */
  readonly watchWorker: <W extends WatchedWorker>(worker: W) => W;
  /**
   * Writes a report when `thread`, a worker thread of the main process (the storage writer),
   * crashed: an error nothing in it caught, or an exit it didn't ask for. Whoever runs it fails
   * what it was doing and starts another; Webforge itself goes on.
   */
  readonly reportThread: (
    thread: string,
    crash: { readonly error: unknown } | { readonly exitCode: number },
  ) => void;
  /**
   * Writes a report when `worker`, a process whose exits its own client judges
   * (`reportedByClient`, `viewReportedByClient`), exited when it shouldn't have. Webforge itself goes on.
   */
  readonly reportWorkerExit: (worker: string, exitCode: number) => void;
};

/** A utility process, as far as {@link CrashReporting.watchWorker} listens to it. */
type WatchedWorker = {
  on(event: "message", listener: (message: unknown) => void): unknown;
};

/** Electron's child process types, as the report names them. */
function processOf(type: string | undefined): CrashProcess {
  if (type === "GPU") return "gpu";
  if (type === "Utility") return "utility";
  return "other";
}

/**
 * Routes every crash and uncaught error to a local report (F-SITE-7, standards §10). Nothing is
 * ever uploaded: `crashReporter` keeps its minidumps on disk (`uploadToServer: false`) and no
 * other code sends a report anywhere. After an uncaught exception in the main process, which
 * leaves it in an unknown state, `onFatal` ends the app. `reportedByClient` names the utility
 * processes whose exits aren't always a crash of Webforge's, which only their client can tell (a
 * hostile component ends the component compiler, 6.22): it reports them, by `reportWorkerExit`.
 * `viewReportedByClient` tells a window's web contents left to its client the same way: the hidden
 * view those components are drawn in (6.23).
 */
export function installCrashHandlers(
  sources: CrashSources,
  reports: Pick<CrashReports, "write">,
  context: CrashContext,
  onFatal: () => void,
  reportedByClient: readonly string[] = [],
  viewReportedByClient: (contents: unknown) => boolean = () => false,
): CrashReporting {
  sources.crashReporter.start({ uploadToServer: false, compress: true });

  const write = (details: Parameters<typeof buildCrashReport>[1]) => {
    try {
      reports.write(buildCrashReport(context, details));
    } catch (error) {
      // A report that can't be written (disk full) must not cause a second crash. Only the
      // error's code is logged, never paths.
      logFailure("Webforge could not write a crash report", error);
    }
  };

  sources.process.on("uncaughtException", (error) => {
    write({ process: "main", kind: "uncaught-exception", error });
    onFatal();
  });
  sources.process.on("unhandledRejection", (error) => {
    write({ process: "main", kind: "unhandled-rejection", error });
  });
  sources.app.on("render-process-gone", (_event, contents, details) => {
    if (viewReportedByClient(contents)) return;
    // Any reason but a clean exit is a crash of the editor's window, "killed" too: macOS reports a
    // crashed renderer that way where Windows says "crashed" (#287).
    if (details.reason !== "clean-exit") {
      write({ process: "renderer", kind: details.reason, exitCode: details.exitCode });
    }
  });
  sources.app.on("child-process-gone", (_event, details) => {
    // Webforge ends its own utility processes (an export worker once its build is done), which
    // Electron reports as "killed": that is not a crash.
    const expected =
      details.reason === "clean-exit" ||
      (details.type === "Utility" &&
        (details.reason === "killed" || reportedByClient.includes(details.name ?? "")));
    if (!expected) {
      write({ process: processOf(details.type), kind: details.reason, exitCode: details.exitCode });
    }
  });

  /** The reports of this minute, at most {@link MAX_REPORTED_PER_MINUTE}. */
  const thisMinute = createPerMinute(MAX_REPORTED_PER_MINUTE, () =>
    (context.now?.() ?? new Date()).getTime(),
  );
  const report = (reported: ReportedError) => {
    if (!thisMinute.take()) return;
    write({
      process: reported.process,
      kind: reported.kind,
      reported: reported.error,
      fatal: reported.fatal,
    });
  };
  return {
    report,
    watchWorker(worker) {
      worker.on("message", (message) => {
        const crash = workerCrashSchema.safeParse(message);
        if (crash.success) {
          report({
            process: "utility",
            kind: crash.data.kind,
            error: crash.data.error,
            fatal: false,
          });
        }
      });
      return worker;
    },
    reportThread(thread, crash) {
      if (!thisMinute.take()) return;
      write({
        process: "main",
        kind: "error" in crash ? `${thread}-error` : `${thread}-exit`,
        ...crash,
        fatal: false,
      });
    },
    reportWorkerExit(worker, exitCode) {
      if (!thisMinute.take()) return;
      write({ process: "utility", kind: `${worker}-exit`, exitCode, fatal: false });
    },
  };
}
