// What you get with the app (UC-5, #1526), in three sentences worded once:
// - the start screen's welcome shows them, with a link to their help page (`Welcome` in the
//   desktop app's `StartScreen.tsx`);
// - `pnpm help-check` fails that help page or the README when it doesn't say them word for word
//   (`checkOfferWording`, `tools/src/check-help.ts`).
//
// This file imports nothing, so the check runs on it with Node's type stripping.

/** The three sentences' messages, in the order the welcome shows them. */
export const OFFER_KEYS = [
  "site.start.offer.files",
  "site.start.offer.kept",
  "site.start.offer.ai",
] as const;

/** The help page that says more, by its id: the welcome links to it. */
export const OFFER_PAGE = "what-you-get";
