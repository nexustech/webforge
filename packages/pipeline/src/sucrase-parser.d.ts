// sucrase's own parser, which its main entry doesn't give. It ships these types, but in a folder
// apart from the files they're for. The version is pinned, and compile-component.test.ts fails if a
// newer one moves them.
declare module "sucrase/dist/parser/index.js" {
  export { parse } from "sucrase/dist/types/parser/index.js";
}
declare module "sucrase/dist/parser/tokenizer/types.js" {
  export { TokenType } from "sucrase/dist/types/parser/tokenizer/types.js";
}
