// The names the generators give what they write, from its PascalCase name (#1985): `pnpm scaffold`
// and `pnpm new-component` name files, code and strings alike. Imported as
// `@webforge/tools/lib/names`.

/** Something's names, from its PascalCase name: `OpeningTimes`. */
export type Names = {
  /** "OpeningTimes": its name as given, for components, types and functions; a component's type. */
  readonly pascal: string;
  /** "opening-times": files, folders and a component's `site-<file>` class. */
  readonly file: string;
  /** "openingTimes": values, keys and ids. */
  readonly camel: string;
  /** "Opening times": its English name, until someone words it. */
  readonly label: string;
};

/**
 * The names of `name`, or why it can't be one: it must be PascalCase, letters and digits. The
 * refusal says what it should be (`kind.what`, with its article: "a component type") and gives a
 * good one (`kind.example`: "PriceList").
 */
export function namesOf(
  name: string,
  kind: { readonly what: string; readonly example: string },
): Names | string {
  if (!/^[A-Z][A-Za-z0-9]*$/.test(name))
    return `"${name}" isn't ${kind.what}: use PascalCase, such as ${kind.example}`;
  const words = name.split(/(?=[A-Z])/);
  return {
    pascal: name,
    file: words.map((word) => word.toLowerCase()).join("-"),
    camel: name.charAt(0).toLowerCase() + name.slice(1),
    label: [words[0], ...words.slice(1).map((word) => word.toLowerCase())].join(" "),
  };
}
