import { BuildError } from "@webforge/pipeline";
import {
  NAMED_BUILD_FAILURES,
  type NamedBuildFailure,
  type WhatToFix,
} from "../shared/what-to-fix.js";

/**
 * A build's failure as an export's and a publish's outcome both have it (#987): either can return
 * it as its own.
 */
type FailedBuild = {
  readonly type: "failed";
  readonly code: NamedBuildFailure["code"] | "build-failed";
  readonly detail: string;
} & Readonly<WhatToFix>;

/**
 * What became of a build that threw `error`, by its code only, never with a secret or a path
 * (#987: the export's, the publish's and the preview's, once each): cancelled; one of
 * {@link NAMED_BUILD_FAILURES}, with the page or image it names; or any other build failure.
 * `undefined` for an error that isn't the build's, which the caller reports as its own.
 */
export function buildFailureOf(
  error: unknown,
): { readonly type: "cancelled" } | FailedBuild | undefined {
  if (!(error instanceof BuildError)) return undefined;
  if (error.code === "cancelled") return { type: "cancelled" };
  const code = NAMED_BUILD_FAILURES.find((named) => named === error.code);
  if (code === undefined) return { type: "failed", code: "build-failed", detail: error.code };
  return {
    type: "failed",
    code,
    detail: code,
    ...(error.page === undefined ? {} : { page: error.page }),
    ...(error.image === undefined ? {} : { image: error.image }),
  };
}
