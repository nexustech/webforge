// UI-string guard: user-facing text in editor components must come from t() (CLAUDE.md, standards §4).
//
// Usage (see the root "ui-strings" script):
//   node tools/src/check-ui-strings.ts [--catalogue <folder>] [--pieces <folder>]... <folder>...
//
// Each check is a module of tools/src/ui-strings/, with its tests beside it; main() below runs
// them in this order, stopping at the first that fails: nothing-to-check, hard-coded, titles,
// empty-states, class-rules, and with `--catalogue`, app-name, quoted-names, unquoted-names,
// name-quoters, avoided-words, unused-keys and counts, and with `--pieces`, pieces. Each module's header says what it checks.
// What several share is in syntax.ts (swc's tree), catalogue.ts and source-files.ts.
//
// This file has no relative imports so Node can run it directly with type stripping: it imports
// its modules as `@webforge/tools/ui-strings/<name>`.

import { resolve } from "node:path";
import { repoPath } from "@webforge/tools/lib/files";
import { checkCatalogue, formatAppNameViolations } from "@webforge/tools/ui-strings/app-name";
import {
  checkCatalogueWords,
  failsWords,
  formatAvoidedWords,
} from "@webforge/tools/ui-strings/avoided-words";
import { isCatalogueFile } from "@webforge/tools/ui-strings/catalogue";
import {
  checkClassFolders,
  formatClassRuleViolations,
  isClassCheckedFile,
} from "@webforge/tools/ui-strings/class-rules";
import { checkCatalogueCounts, failsCounts, formatCounts } from "@webforge/tools/ui-strings/counts";
import {
  checkEmptyStateFolders,
  checkLetThrough,
  formatEmptyStateViolations,
  formatLetThrough,
} from "@webforge/tools/ui-strings/empty-states";
import {
  checkFolders,
  formatUiStringViolations,
  isCheckedFile,
} from "@webforge/tools/ui-strings/hard-coded";
import {
  checkNameQuoters,
  formatNameQuoters,
  NAME_QUOTERS,
} from "@webforge/tools/ui-strings/name-quoters";
import {
  foldersWithNothingToCheck,
  formatFoldersWithNothingToCheck,
} from "@webforge/tools/ui-strings/nothing-to-check";
import {
  checkPiecesFolders,
  failsPieces,
  formatPieces,
  isPiecesCheckedFile,
} from "@webforge/tools/ui-strings/pieces";
import {
  checkCatalogueQuotes,
  formatQuotedNameViolations,
} from "@webforge/tools/ui-strings/quoted-names";
import {
  checkTitleFolders,
  formatTitleViolations,
  isTitleCheckedFile,
} from "@webforge/tools/ui-strings/titles";
import {
  checkCatalogueNames,
  failsNames,
  formatUnquotedNames,
} from "@webforge/tools/ui-strings/unquoted-names";
import {
  checkUnusedKeys,
  formatUnusedKeys,
  UNUSED_KEY_EXCEPTIONS,
} from "@webforge/tools/ui-strings/unused-keys";

function main(): void {
  const args = process.argv.slice(2);
  const folders: string[] = [];
  const titled: string[] = [];
  const titledProperties: string[] = [];
  const classChecked: string[] = [];
  const emptyChecked: string[] = [];
  const piecesChecked: string[] = [];
  let catalogue: string | undefined;
  let missing = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (
      arg === "--catalogue" ||
      arg === "--no-title" ||
      arg === "--no-title-property" ||
      arg === "--class-rules" ||
      arg === "--empty-states" ||
      arg === "--pieces"
    ) {
      const value = args[index + 1];
      index += 1;
      if (value === undefined) missing = true;
      else if (arg === "--catalogue") catalogue = value;
      else if (arg === "--no-title") titled.push(value);
      else if (arg === "--class-rules") classChecked.push(value);
      else if (arg === "--empty-states") emptyChecked.push(value);
      else if (arg === "--pieces") piecesChecked.push(value);
      else titledProperties.push(value);
    } else {
      folders.push(arg);
    }
  }
  if (folders.length === 0 || missing) {
    console.error(
      "Usage: node tools/src/check-ui-strings.ts [--catalogue <folder>] [--no-title <folder>]... [--no-title-property <folder>]... [--class-rules <folder>]... [--empty-states <folder>]... [--pieces <folder>]... <folder>... Run it from the repository's root, as EMPTY_STATES_LET_THROUGH's paths are from there.",
    );
    process.exitCode = 2;
    return;
  }
  // Before any pass reads a file, so a misconfigured folder shows whatever else fails (#2427).
  const bare = foldersWithNothingToCheck([
    {
      option: "--catalogue",
      folders: catalogue === undefined ? [] : [catalogue],
      keep: isCatalogueFile,
    },
    { option: "--no-title", folders: titled, keep: isTitleCheckedFile },
    { option: "--no-title-property", folders: titledProperties, keep: isTitleCheckedFile },
    { option: "--class-rules", folders: classChecked, keep: isClassCheckedFile },
    { option: "--empty-states", folders: emptyChecked, keep: isCheckedFile },
    { option: "--pieces", folders: piecesChecked, keep: isPiecesCheckedFile },
    { option: "(folder)", folders, keep: isCheckedFile },
  ]);
  if (bare.length > 0) {
    console.error(formatFoldersWithNothingToCheck(bare));
    process.exitCode = 1;
    return;
  }
  const violations = checkFolders(folders, process.cwd());
  if (violations.length > 0) {
    console.error(formatUiStringViolations(violations));
    process.exitCode = 1;
    return;
  }
  const titles = checkTitleFolders(titled, process.cwd(), titledProperties);
  if (titles.length > 0) {
    console.error(formatTitleViolations(titles));
    process.exitCode = 1;
    return;
  }
  // The editor's own folders only: the site's components and the engine can't use EmptyState.
  const empty = checkEmptyStateFolders(emptyChecked, process.cwd());
  const handWritten = empty.filter((violation) => violation.escaped === undefined);
  if (handWritten.length > 0) {
    console.error(formatEmptyStateViolations(handWritten));
    process.exitCode = 1;
    return;
  }
  const letThrough = checkLetThrough(
    empty,
    emptyChecked.map((folder) => repoPath(process.cwd(), resolve(folder))),
  );
  if (letThrough.added.length > 0 || letThrough.gone.length > 0) {
    console.error(formatLetThrough(letThrough));
    process.exitCode = 1;
    return;
  }
  const classes = checkClassFolders(classChecked, process.cwd());
  const broken = classes.filter((violation) => violation.escaped === undefined);
  if (broken.length > 0) {
    console.error(formatClassRuleViolations(broken));
    process.exitCode = 1;
    return;
  }
  const named = catalogue === undefined ? [] : checkCatalogue(catalogue, process.cwd());
  if (named.length > 0) {
    console.error(formatAppNameViolations(named));
    process.exitCode = 1;
    return;
  }
  const quoted = catalogue === undefined ? [] : checkCatalogueQuotes(catalogue, process.cwd());
  if (quoted.length > 0) {
    console.error(formatQuotedNameViolations(quoted));
    process.exitCode = 1;
    return;
  }
  const names = catalogue === undefined ? [] : checkCatalogueNames(catalogue, process.cwd());
  const unquoted = names.filter(failsNames);
  if (unquoted.length > 0) {
    console.error(formatUnquotedNames(unquoted));
    process.exitCode = 1;
    return;
  }
  const quoters = catalogue === undefined ? [] : checkNameQuoters(process.cwd());
  if (quoters.length > 0) {
    console.error(formatNameQuoters(quoters));
    process.exitCode = 1;
    return;
  }
  const words = catalogue === undefined ? [] : checkCatalogueWords(catalogue, process.cwd());
  const avoided = words.filter(failsWords);
  if (avoided.length > 0) {
    console.error(formatAvoidedWords(avoided));
    process.exitCode = 1;
    return;
  }
  const unused = catalogue === undefined ? [] : checkUnusedKeys(catalogue, process.cwd());
  if (unused.length > 0) {
    console.error(formatUnusedKeys(unused));
    process.exitCode = 1;
    return;
  }
  const counts = catalogue === undefined ? [] : checkCatalogueCounts(catalogue, process.cwd());
  const uncounted = counts.filter(failsCounts);
  if (uncounted.length > 0) {
    console.error(formatCounts(uncounted));
    process.exitCode = 1;
    return;
  }
  const pieces = checkPiecesFolders(piecesChecked, process.cwd());
  const built = pieces.filter(failsPieces);
  if (built.length > 0) {
    console.error(formatPieces(built));
    process.exitCode = 1;
    return;
  }
  console.log(`No hard-coded UI strings in ${folders.join(", ")}.`);
  const noTitles = [...new Set([...titled, ...titledProperties])];
  if (noTitles.length > 0) console.log(`No title attributes in ${noTitles.join(", ")}.`);
  console.log(`Every empty state in ${emptyChecked.join(", ")} is an EmptyState. Let through:`);
  for (const violation of empty) {
    console.log(`  ${violation.file}:${violation.line}  ${violation.key}: ${violation.escaped}`);
  }
  if (classChecked.length > 0) {
    console.log(`Every class name in ${classChecked.join(", ")} keeps to the rules. Let through:`);
    for (const violation of classes) {
      console.log(
        `  ${violation.file}:${violation.line}  ${violation.className}: ${violation.escaped}`,
      );
    }
  }
  if (piecesChecked.length > 0) {
    console.log(`No sentence in ${piecesChecked.join(", ")} is built from pieces. Let through:`);
    for (const violation of pieces) {
      console.log(`  ${violation.file}:${violation.line}  ${violation.escaped}`);
    }
  }
  if (catalogue !== undefined) {
    console.log(`No message in ${catalogue} spells out the app's name.`);
    console.log(`Every name in ${catalogue} is in curly double quotation marks.`);
    console.log(`Every name in running text in ${catalogue} is quoted. Let through:`);
    for (const violation of names) {
      console.log(
        `  ${violation.file}:${violation.line}  ${violation.where}: ${violation.escaped}`,
      );
    }
    console.log("No source quotes a name before t() but these, each for its reason:");
    for (const [file, why] of Object.entries(NAME_QUOTERS)) console.log(`  ${file}: ${why}`);
    console.log(`No message in ${catalogue} uses a word the glossary avoids. Let through:`);
    for (const violation of words) {
      console.log(
        `  ${violation.file}:${violation.line}  ${violation.where}: ${violation.escaped}`,
      );
    }
    console.log(`Every key in ${catalogue} is read. Kept though unread:`);
    for (const { key, why } of UNUSED_KEY_EXCEPTIONS) console.log(`  ${key}: ${why}`);
    console.log(`Every count in ${catalogue} is a plural. Let through:`);
    for (const violation of counts) {
      console.log(
        `  ${violation.file}:${violation.line}  ${violation.where}: ${violation.escaped}`,
      );
    }
  }
}

if (import.meta.main) {
  main();
}
