/** An address on another website: `https://…`, `http://…` or `//…`. */
const EXTERNAL = /^(?:https?:)?\/\//i;

/** Whether `url` is on another website. */
export const isExternalUrl = (url: string): boolean => EXTERNAL.test(url.trim());
