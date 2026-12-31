/** App-wide strings: the app's name and version. */
export const app = {
  "app.name": "Webforge",
  // The editor window's title while a site is open (#1016).
  "app.windowTitle": "{site} - {appName}",
  "app.version": "Version {version}",
  // The start-up screen (index.html, filled in at build time), and what replaces it if starting
  // fails.
  "app.starting": "Starting {appName}…",
  "app.startFailed.message":
    "Something went wrong starting {appName}. Your work is saved. Restart {appName}, and if it happens again, report it from Help › Report a Problem.",
  "app.startFailed.reload": "Try Again",
  // Beside a list that couldn't be read (#3162): reads it again.
  "app.readAgain": "Try Again",
  // The native menu bar (macOS), and development's own menu.
  "app.menu.view": "View",
  "app.menu.developer": "Developer",
} as const;
