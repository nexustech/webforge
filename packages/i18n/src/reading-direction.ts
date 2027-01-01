/** The languages read from right to left, and the scripts that say so for any language. */
const FROM_RIGHT =
  /^(?:ar|arc|ckb|dv|fa|he|iw|ks|nqo|ps|sd|syr|ug|ur|yi)(?:-|$)|-(?:adlm|arab|hebr|nkoo|rohg|syrc|thaa)(?:-|$)/i;
/** A script read from left to right, whatever its language is in: Kurdish in Latin letters. */
const FROM_LEFT = /-(?:cyrl|deva|latn)(?:-|$)/i;

/** Whether `language`, a BCP 47 tag ("ar", "pa-Arab"), is read from right to left. */
export const readsFromRight = (language: string): boolean =>
  FROM_RIGHT.test(language) && !FROM_LEFT.test(language);
