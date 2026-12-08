// Vite (and Vitest) import a file's text with the `?raw` suffix: a test reads a rule's source.
declare module "*?raw" {
  const content: string;
  export default content;
}
