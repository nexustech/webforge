import { basename } from "node:path";
import { t } from "@webforge/i18n/main";
import {
  detectSyncFolder,
  ProjectFileError,
  type ProjectFileErrorCode,
  type ProjectStore,
} from "@webforge/storage";
import type {
  ProjectFailureReason,
  ProjectResult,
  ProjectSummary,
} from "../shared/ipc-contract.js";
import { shownSiteName } from "../shared/site-name.js";
import { logFailure } from "./log.js";

const FAILURE_REASONS = {
  "not-found": "not-found",
  "not-a-project": "not-a-project",
  corrupt: "corrupt",
  "unexpected-schema": "unexpected-schema",
  "newer-format": "newer-format",
  "older-format": "older-format",
} as const satisfies Record<ProjectFileErrorCode, ProjectFailureReason>;

export function summarise(store: ProjectStore, path: string, sessionId: string): ProjectSummary {
  const { name, formatVersion } = store.info;
  return {
    sessionId,
    name: shownSiteName(name, t("site.untitledName")),
    fileName: basename(path),
    formatVersion,
    syncService: detectSyncFolder(path) ?? null,
  };
}

export function failure(error: unknown): ProjectResult {
  // The error's name and code say what went wrong; paths and file contents are never logged.
  logFailure("Webforge could not create or open a site", error);
  return {
    status: "failed",
    reason: error instanceof ProjectFileError ? FAILURE_REASONS[error.code] : "unknown",
  };
}
