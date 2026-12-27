import { test } from "@playwright/test";
import { fitRound } from "./round.js";

// One of dialog-fit's rounds (#1433): the round in ROUNDS whose slug is this file's name. Each
// round is a spec file of its own (#2739); `round.ts` says what a round checks, and why this
// file calls test() itself.

test(...fitRound(import.meta.filename));
