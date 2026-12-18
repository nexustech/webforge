import { checkForm, type FormSpec, type FormValues, optionalAsSaid } from "@webforge/editor-ui";
import { defaultSiteSettings } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { createSettingsRegistry } from "../editor/settings-registry.js";
import { registerAppSettings } from "../settings/index.js";
import { appSettingsDepsForTest, sessionWith } from "../testing/fixtures.js";
import { codeSpec, toCodeForm } from "./code-part.js";
import { toSettingsForm } from "./settings-form.js";
import { siteSettingsSpec } from "./settings-sections.js";

/** A list of a form, and its item fields that may be left empty, by their paths in the form. */
type ListCheck = { readonly list: string; readonly emptiable: readonly string[] };

/** What the guard says when an item field may be left empty: its mark is still to come. */
const NOT_MARKED =
  "A list item field may now be left empty, and a list doesn't mark one as optional yet (#2230)";

/**
 * Every list of `form`, and the item fields of each that may be left empty: by what the field says,
 * or for one that says nothing, by the form's checks finding nothing wrong with it emptied in an
 * item made as Add makes one (`newItem`). The same rules as a form's own fields' "(optional)"
 * ({@link optionalAsSaid}, UR-4).
 */
function emptiableItemFields<V extends FormValues, Out>(
  spec: FormSpec<V, Out>,
  values: V,
): ListCheck[] {
  const fields = typeof spec.fields === "function" ? spec.fields(values) : spec.fields;
  return fields.flatMap((field) => {
    if (field.kind !== "list") return [];
    const item = { ...field.newItem?.(), id: "probe" };
    const emptiable = field.itemFields.flatMap((sub) => {
      const at = `${field.path ?? field.name}.0.${sub.name}`;
      const said = optionalAsSaid(sub);
      if (said !== undefined) return said ? [at] : [];
      const emptied = { ...values, [field.name]: [{ ...item, [sub.name]: "" }] } as V;
      const { issues } = checkForm(spec, emptied);
      // At the field, or for an item of one field at the item itself, as Site code's addresses are
      // checked (one string each): a problem at an item of several doesn't say which is needed.
      const places = field.itemFields.length === 1 ? [at, `${field.path ?? field.name}.0`] : [at];
      const needed = issues.some((issue) => places.includes(issue.path.map(String).join(".")));
      return needed ? [] : [at];
    });
    return [{ list: field.path ?? field.name, emptiable }];
  });
}

/** Fails, naming #2230, if any of `lists` has an item field that may be left empty. */
function expectEveryItemFieldNeeded(lists: readonly ListCheck[]) {
  const emptiable = lists.flatMap((list) => list.emptiable);
  expect(emptiable, NOT_MARKED).toEqual([]);
}

/** Site Settings as it opens for a new site with a page an old address can go to. */
function siteSettings(): ListCheck[] {
  const settings = defaultSiteSettings("Rosa's Bakery", "en");
  const pages = [{ id: "home", title: "Home", file: "index.html", target: true }];
  const spec = siteSettingsSpec(settings, { images: [], imageUrl: () => "", pages });
  return emptiableItemFields(spec, toSettingsForm(settings));
}

/**
 * The parts of Settings › App that its own area registers, as the window opens them. Version
 * History's and the AI assistant's parts, registered by their own areas, have no list today.
 */
function appSettings(): ListCheck[] {
  const registry = createSettingsRegistry();
  registerAppSettings(registry, appSettingsDepsForTest());
  return registry
    .list()
    .flatMap((entry) => entry.open() ?? [])
    .flatMap(({ form }) => emptiableItemFields(form.spec, form.initial));
}

/** Site code, as Settings opens it for a new site. */
const siteCode = () =>
  emptiableItemFields(codeSpec(), toCodeForm(sessionWith().history.document.getState()));

describe("a list's item fields are all needed, until a list marks one as optional (#2230)", () => {
  const lists = () => [...siteSettings(), ...siteCode(), ...appSettings()];

  it("looks at every list of Site Settings, Site code and app Settings", () => {
    expect(lists().map(({ list }) => list)).toEqual([
      "general.labels",
      "social.profiles",
      "contact.openingHours",
      "search.keptAddresses",
      "allowedExternalUrls",
      "devices",
    ]);
  });

  it("finds none that may be left empty", () => {
    expectEveryItemFieldNeeded(lists());
  });

  it("fails, naming #2230, when one may be", () => {
    type Profiles = { readonly profiles: readonly FormValues[] };
    const spec: FormSpec<Profiles, unknown> = {
      fields: [
        {
          kind: "list",
          name: "profiles",
          label: "Profiles",
          itemLabel: "Profile",
          addLabel: "Add Profile",
          removeLabel: (name) => `Remove ${name}`,
          itemFields: [
            { kind: "text", name: "url", label: "Address" },
            { kind: "text", name: "note", label: "Note" },
          ],
          newItem: () => ({ url: "", note: "" }),
        },
      ],
      // An address is needed; a note may be left empty.
      schema: {
        "~standard": {
          validate: (value) => {
            const { profiles } = value as Profiles;
            const issues = profiles.flatMap((profile, index) =>
              profile.url === "" ? [{ path: ["profiles", index, "url"], message: "Needed" }] : [],
            );
            return issues.length === 0 ? { value } : { issues };
          },
        },
      },
      toModel: (values) => values,
    };
    const found = emptiableItemFields(spec, { profiles: [] });
    expect(found).toEqual([{ list: "profiles", emptiable: ["profiles.0.note"] }]);
    expect(() => expectEveryItemFieldNeeded(found)).toThrow(/#2230/);
  });
});
