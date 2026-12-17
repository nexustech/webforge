import { checkForm, type FormSpec, type FormValues, optionalAsSaid } from "@webforge/editor-ui";
import { defaultSiteSettings } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { createSettingsRegistry } from "../editor/settings-registry.js";
import { registerAppSettings } from "../settings/app-settings.js";
import { appSettingsDepsForTest, sessionWith } from "../testing/fixtures.js";
import { codeSpec, toCodeForm } from "./code-part.js";
import { toSettingsForm } from "./settings-form.js";
import { siteSettingsSpec } from "./settings-sections.js";

/** A form as it opens: its spec and the values it starts with. */
type OpenForm = { readonly spec: FormSpec<FormValues, unknown>; readonly values: FormValues };

/** What the guard says when an item field may be left empty: its mark is still to come. */
const NOT_MARKED =
  "A list item field may now be left empty, and a list doesn't mark one as optional yet (#2230)";

/**
 * Every list of `form`, and the item fields of each that may be left empty: by what the field says,
 * or for one that says nothing, by the form's checks finding nothing wrong with it emptied in an
 * item made as Add makes one (`newItem`). The same rules as a form's own fields' "(optional)"
 * ({@link optionalAsSaid}, UR-4).
 */
function emptiableItemFields({ spec, values }: OpenForm) {
  const fields = typeof spec.fields === "function" ? spec.fields(values) : spec.fields;
  return fields.flatMap((field) => {
    if (field.kind !== "list") return [];
    const item = { ...field.newItem?.(), id: "probe" };
    const emptiable = field.itemFields.flatMap((sub) => {
      const at = `${field.path ?? field.name}.0.${sub.name}`;
      const said = optionalAsSaid(sub);
      if (said !== undefined) return said ? [at] : [];
      const emptied = { ...values, [field.name]: [{ ...item, [sub.name]: "" }] };
      const { issues } = checkForm(spec, emptied);
      // At the field, or at the item itself, as Site code's addresses are checked (one string each).
      const needed = issues.some((issue) =>
        [at, `${field.path ?? field.name}.0`].includes(issue.path.map(String).join(".")),
      );
      return needed ? [] : [at];
    });
    return [{ list: field.path ?? field.name, emptiable }];
  });
}

/** Fails, naming #2230, if any of `forms`' lists has an item field that may be left empty. */
function expectEveryItemFieldNeeded(forms: readonly OpenForm[]) {
  const emptiable = forms.flatMap((form) =>
    emptiableItemFields(form).flatMap((list) => list.emptiable),
  );
  expect(emptiable, NOT_MARKED).toEqual([]);
}

/** Site Settings as it opens for a new site with a page an old address can go to. */
function siteSettings(): OpenForm {
  const settings = defaultSiteSettings("Rosa's Bakery", "en");
  const pages = [{ id: "home", title: "Home", file: "index.html", target: true }];
  const spec = siteSettingsSpec(settings, { images: [], imageUrl: () => "", pages });
  return { spec: spec as FormSpec<FormValues, unknown>, values: toSettingsForm(settings) };
}

/** Every part of Settings › App, as the window opens it. */
function appSettings(): OpenForm[] {
  const registry = createSettingsRegistry();
  registerAppSettings(registry, appSettingsDepsForTest());
  return registry
    .list()
    .flatMap((entry) => entry.open() ?? [])
    .map(({ form }) => ({
      spec: form.spec as FormSpec<FormValues, unknown>,
      values: form.initial,
    }));
}

/** Site code, as Settings opens it for a new site. */
const siteCode = (): OpenForm => ({
  spec: codeSpec() as FormSpec<FormValues, unknown>,
  values: toCodeForm(sessionWith().history.document.getState()),
});

describe("a list's item fields are all needed, until a list marks one as optional (#2230)", () => {
  const forms = () => [siteSettings(), siteCode(), ...appSettings()];

  it("looks at every list of the forms that have one", () => {
    expect(forms().flatMap((form) => emptiableItemFields(form).map(({ list }) => list))).toEqual([
      "general.labels",
      "social.profiles",
      "contact.openingHours",
      "search.keptAddresses",
      "allowedExternalUrls",
      "devices",
    ]);
  });

  it("finds none that may be left empty", () => {
    expectEveryItemFieldNeeded(forms());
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
          version: 1,
          vendor: "test",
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
    const form = { spec: spec as FormSpec<FormValues, unknown>, values: { profiles: [] } };
    expect(emptiableItemFields(form)).toEqual([
      { list: "profiles", emptiable: ["profiles.0.note"] },
    ]);
    expect(() => expectEveryItemFieldNeeded([form])).toThrow(/#2230/);
  });
});
