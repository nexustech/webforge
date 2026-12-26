/** What tells one session from another: its history, which a session has one of. */
type WithHistory = { readonly history: object };

/**
 * One of something for each session, made when first asked for, for areas that share it without a
 * service: the theme being previewed (5.30), the site's posts and the post shown (#2856, #2904).
 */
export function perSession<Session extends WithHistory, Kept>(
  make: (session: Session) => Kept,
): (session: Session) => Kept {
  const made = new WeakMap<object, { readonly kept: Kept }>();
  return (session) => {
    let entry = made.get(session.history);
    if (entry === undefined) {
      entry = { kept: make(session) };
      made.set(session.history, entry);
    }
    return entry.kept;
  };
}
