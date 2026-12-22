import { test } from "@playwright/test";
import { fitRound } from "./dialog-fit/round.js";

// Every dialog and panel fits the window at 960 × 600, Light (#1433): one of dialog-fit's rounds, each in a
// file of its own (#2739). What a round checks, and how, is in `dialog-fit/round.ts`.

const round = fitRound("960-light");
test(round.title, round.check);
