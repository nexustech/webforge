import {
  ProjectSession,
  type ProjectSessionEvents,
  type ProjectSessionOptions,
  type SessionSite,
} from "./project-session.js";
import { inlineStorageWriter } from "./storage-writer.test-helper.js";

/**
 * A {@link ProjectSession} for a test (#1989): told `events`, made with `options`, and storing
 * imports with the inline storage writer unless `options` gives a writer.
 */
export function sessionForTest(
  events: ProjectSessionEvents = {},
  options: Partial<ProjectSessionOptions> = {},
): ProjectSession {
  return new ProjectSession(events, {
    ...options,
    writer: options.writer ?? inlineStorageWriter(),
  });
}

/** The open site, as a call for its opening reaches it (R6, #663). */
export function scoped(session: ProjectSession): SessionSite {
  return session.forSession(session.current()?.sessionId ?? "");
}
