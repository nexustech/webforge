/**
 * The part of dependency-cruiser's configuration that the repository's own tests read (#2149):
 * `tools/src/subpath-exports.test.ts` imports it to check each declared subpath export has its
 * exception in `no-deep-package-imports`.
 */
declare const config: {
  readonly forbidden: readonly {
    readonly name: string;
    readonly to?: {
      readonly path?: string | readonly string[];
      readonly pathNot?: string | readonly string[];
    };
  }[];
};
export default config;
