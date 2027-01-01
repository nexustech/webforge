import {
  codeKindOf,
  drawnSite,
  type KeepsCode,
  type SiteCodePiece,
  type SiteDoc,
  siteCodePieces,
} from "@webforge/model";

/**
 * Those of `pieces`, code that isn't trusted here, that a build leaves out: not the addresses the
 * site allows, which load nothing.
 */
export const leftOutOf = (pieces: readonly SiteCodePiece[]): readonly SiteCodePiece[] =>
  pieces.filter(({ kind }) => kind !== "allowList");

/** The code on `site`'s published pages that a build which `keeps` only some of it left out. */
export const codeLeftOut = (site: SiteDoc, keeps: KeepsCode): readonly SiteCodePiece[] =>
  leftOutOf(
    siteCodePieces(drawnSite(site)).filter((piece) => !keeps(piece.text, codeKindOf(piece))),
  );
