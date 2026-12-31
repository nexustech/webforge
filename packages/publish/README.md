# @webforge/publish

Publishers (Folder/ZIP, FTP/FTPS/SFTP, Netlify) and manifest diffing ([research 08](../../research/stack/08-publishing.md), [architecture §6–7](../../spec/01-architecture.md#6-key-interfaces)).

## Public API

Import the package through its entries, never its internal files. The publishers themselves (Folder, FTP/FTPS, SFTP, Netlify), manifests and their diffing, the upload order and the live check stay inside: the app reaches them through `publisherFor`.

- **`@webforge/publish`:**
  - `publisherFor(destination, signIn, trust, options)` → `DestinationPublisher`: the publisher for a destination, signed in with `PublishSignIn` (a file-transfer password or key, or Netlify's token) and trusting what `trust` says (ADR 0018 §2). Its `test()` is Test connection; its publish yields `PublishRunEvent`s: the publisher's events, ending in a `PublishedEvent`, then the live site's check. A sign-in of the wrong kind, or an SFTP destination with no trusted host key, refuses before connecting.
  - `BuildOutput`: the files to publish, by relative path.
  - `PublishError` and `PUBLISH_ERROR_CODES`: failures by code; the app translates each code. Messages never contain credentials or site content.
  - `describePrivateKey(text)` and `readSftpHostKey(host, port?, timeoutMs?)`: what a key file holds, and the host key an SFTP server presents (`SHA256:…`), for the destination form before any test.
- **`@webforge/publish/light`** (#892): what main loads at its first Netlify call, without the FTP and SFTP libraries: `netlifyClient({ token })` (the Netlify endpoints Webforge uses, each answer checked with zod), `signInToNetlify(options)`, `netlifySiteAccess(client, siteId, options)` and `NetlifySite`, and `PublishError`.
- **`@webforge/publish/error`** (#2884): `PublishError` alone, for main's start-up, which loads `light` only at the first Netlify call.
- **`@webforge/publish/codes`** (#988): `PUBLISH_ERROR_CODES` and `PublishErrorCode`, with no imports, for the app's shared code that runs in the renderer too.
- **`@webforge/publish/ports`** (#1492): a port a browser or Node's `fetch` reaches, never one they refuse (`REFUSED_PORTS`, `usablePort`, `listenOnUsablePort`, `onUsablePort`), with nothing else of publishing.
- **`@webforge/publish/time-limit`** (#3177): `startTimeLimit(ms, over)`, a limit that can start again and that a computer's sleep doesn't use up, with no imports, for a publish and for main's workers.

## Live Netlify check

`src/netlify.live.test.ts` deploys to a real, throwaway Netlify site twice, checks that the re-deploy uploads one file, restores the first deploy, and reports whether Netlify Forms detected the form. It is skipped unless both variables are set, so CI never runs it:

```sh
NETLIFY_AUTH_TOKEN=… NETLIFY_SITE_ID=… pnpm vitest run packages/publish/src/netlify.live.test.ts
```

The token comes only from the environment; it is never logged.

## Boundaries

- Framework-free: no React, no Electron.
- Core package: coverage ≥ 90% lines / ≥ 85% branches.
