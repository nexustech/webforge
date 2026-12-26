// Pull requests' titles, as the scripts write them into an issue or a comment.

/**
 * `title` on one line of Markdown, in a table or a list: no tabs, pipes or backslashes, and an @
 * that can't mention anyone. The merge queue's `report` job writes its table the same way, in its
 * workflow (keep the two in step).
 */
export function plainTitle(title: string): string {
  return title.replace(/[|\t\\]/g, " ").replaceAll("@", "@​");
}
