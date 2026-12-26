/**
 * Whether process `pid` is still running. A missing id is not: `process.kill(0, 0)` would signal
 * the runner's own process group on POSIX, and say yes.
 */
export function isRunning(pid: number | undefined): boolean {
  if (pid === undefined || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
