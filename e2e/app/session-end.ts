import { preparedPowerShell } from "../windows-shell.js";
import type { WebforgeApp } from "./launch.js";

/**
 * Windows' end-of-session messages for `app`'s own window, as a shutdown, restart or sign-out
 * sends them to every window (#2432): `WM_QUERYENDSESSION`, and with `end`, `WM_ENDSESSION`
 * straight after, as "Shut down anyway" does. Nothing is shut down, and only the test app's window
 * gets them, through `user32`'s `SendMessage` to its handle:
 * - PowerShell sends only on `send`'s own line, never on its input closing (a worker that ends
 *   early), and `dispose` ends it if `send` never came ({@link preparedPowerShell});
 * - before each message it checks the handle is still a window of the app's main process, so a
 *   handle Windows has given to another program's window since gets nothing.
 * PowerShell starts, and compiles the calls, before this returns, so `send` reaches the window at
 * once, well inside autosave's 2 s. It resolves with the query's answer, 0 when the app holds the
 * end back.
 */
export async function sessionEnder(
  app: WebforgeApp,
  { end = false } = {},
): Promise<{ send(): Promise<number>; dispose(): void }> {
  // The main process owns the window: its id, not the launcher's.
  const target = await app.evaluate(({ BrowserWindow }) => {
    const main = BrowserWindow.getAllWindows()[0];
    return main === undefined
      ? undefined
      : { handle: String(main.getNativeWindowHandle().readBigUInt64LE(0)), owner: process.pid };
  });
  if (target === undefined) throw new Error("The app has no window to send to");
  const ours = `$owner = [uint32]0; [void][Webforge.User32]::GetWindowThreadProcessId($window, [ref]$owner); if ($owner -ne ${target.owner}) { [Console]::Out.WriteLine('not the app''s window'); exit 3 }`;
  const script = [
    'Add-Type -Name User32 -Namespace Webforge -MemberDefinition \'[DllImport("user32.dll")] public static extern System.IntPtr SendMessage(System.IntPtr window, uint message, System.IntPtr w, System.IntPtr l); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr window, out uint process);\'',
    `$window = [System.IntPtr]::new([long]${target.handle})`,
    "[Console]::Out.WriteLine('ready'); [Console]::Out.Flush()",
    "if ([Console]::In.ReadLine() -ne 'send') { exit 2 }",
    ours,
    "$answer = [Webforge.User32]::SendMessage($window, 0x11, [System.IntPtr]::Zero, [System.IntPtr]::Zero)",
    ...(end
      ? [
          ours,
          "[void][Webforge.User32]::SendMessage($window, 0x16, [System.IntPtr]::new(1), [System.IntPtr]::Zero)",
        ]
      : []),
    "[Console]::Out.WriteLine([long]$answer)",
  ].join("; ");
  const shell = await preparedPowerShell(script, { word: "send" });
  return {
    async send() {
      const result = await shell.act();
      if (result.code !== 0 || !/^-?\d+$/.test(result.last)) {
        throw new Error(
          `PowerShell didn't send: it exited ${String(result.code)}, printing ${result.output || "nothing"}`,
        );
      }
      return Number(result.last);
    },
    dispose: () => shell.dispose(),
  };
}
