/** `title` as part of an id: "Same height, 4 cards" is `same-height-4-cards`. */
export const slugOf = (title: string) => title.replace(/\W+/g, "-").toLowerCase();
