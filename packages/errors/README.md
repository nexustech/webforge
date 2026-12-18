# @webforge/errors

The base of the errors Webforge throws on purpose, and what logs may say about any error (standards §4).

## Public API

- **`WebforgeError<Code>`:** an abstract `Error` with a `code` (what went wrong, for code to act on and for logs) and a `messageKey` (the i18n key of the message the person sees: `t(error.messageKey)`), and the usual `cause`. Its `message` is for developers only, and is never shown or logged. Each package's own errors extend it: `ProjectFileError`, `SiteFormatError`, `BuildError`, `WriteError`, `PublishError`, `HistoryError` and others.
- **`runEach(items, run)`:** calls `run` with every item, each even when one before it throws, and returns what they threw, in order (#2437, #2461, #2491). It swallows nothing: the caller reports the errors, with one of the two below.
- **`throwAfter(errors, reportRest = reportLater)`:** throws the first of `errors` now and hands the rest, if any, to `reportRest`. A caller with a log of its own passes how to report there (the renderer's disposers log the rest with `reportFailure`).
- **`reportLater(errors)`:** throws each of `errors` on a tick of its own (`setTimeout`), none now, for a caller that must return a result whatever threw (the canvas's history handlers). **For the renderer only:** a throw from a timer reaches the window's error reporting there, and in Node, main's process or a test, it's an uncaught exception. `throwAfter`'s default is `reportLater`, so the same holds for it.
- **`errorCode(error)`:** what a log may say about any thrown value: its name and code (`ProjectFileError corrupt`, `Error ENOENT`, `SqliteError SQLITE_BUSY`), never its message. A name or code that isn't a short plain token is left out; a value that isn't an `Error` gives only its type.

## Boundaries

- Framework-free, with no runtime dependencies (`@webforge/i18n` only for the `MessageKey` type).
