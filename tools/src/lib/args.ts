// Reading a script's command-line options (#1985), for the generators that take `--name value`.
// Imported as `@webforge/tools/lib/args`.

/** The value of option `name` in `args`, if it has one: not when it's missing or another option. */
export function optionIn(args: readonly string[], name: string): string | undefined {
  const at = args.indexOf(name);
  const value = at === -1 ? undefined : args[at + 1];
  return value === undefined || value.startsWith("--") ? undefined : value;
}
