// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { t } from "@webforge/i18n";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { FormField, FormIssue, FormSpec, FormValues } from "./form-spec.js";
import {
  applyListChange,
  changedGroups,
  checkForm,
  heldTooLong,
  issueOf,
  itemFieldAt,
  itemIssuesOf,
  itemOwnIssuesOf,
  itemsOf,
  unplacedIssues,
  useForm,
  valuesChanged,
} from "./use-form.js";

type Values = { readonly name: string; readonly email: string; readonly hours: readonly unknown[] };

const schema = z.object({
  name: z.string().min(1, "Give it a name").max(10, "At most 10 characters"),
  email: z.email("Use an email address").optional(),
});

/** A form of a name (at most 10 characters) and an email address, as zod checks them. */
const spec: FormSpec<Values, z.infer<typeof schema>> = {
  groups: [
    { id: "general", label: "General" },
    { id: "contact", label: "Contact" },
  ],
  fields: [
    { kind: "text", name: "name", label: "Name", group: "general" },
    { kind: "text", name: "email", label: "Email", group: "contact" },
  ],
  schema,
  toModel: (values) => ({
    name: values.name.trim(),
    ...(values.email.trim() === "" ? {} : { email: values.email.trim() }),
  }),
};

const values = (change: Partial<Values> = {}): Values => ({
  name: "Rosa",
  email: "",
  hours: [],
  ...change,
});

describe("checkForm (2.21)", () => {
  it("gives the schema's value when the form is acceptable, as the model takes it", () => {
    expect(checkForm(spec, values({ name: " Rosa " }))).toEqual({
      output: { name: "Rosa" },
      issues: [],
    });
  });

  it("gives the schema's own messages, at the paths it found them", () => {
    expect(checkForm(spec, values({ name: "", email: "rosa" })).issues).toEqual([
      { path: ["name"], message: "Give it a name" },
      { path: ["email"], message: "Use an email address" },
    ]);
  });

  it("adds the form's own checks to the schema's", () => {
    const taken: typeof spec = {
      ...spec,
      check: (each) =>
        each.name === "Home" ? [{ path: ["name"], message: "A page is called that" }] : [],
    };
    expect(checkForm(taken, values({ name: "Home" })).issues).toEqual([
      { path: ["name"], message: "A page is called that" },
    ]);
  });
});

describe("a text too long (#2231)", () => {
  type Long = { readonly name: string; readonly tags: readonly string[]; readonly size: string };
  const longSchema = z.object({
    name: z.string().trim().max(5),
    tags: z.array(z.string()).max(1),
    size: z.number().max(10),
  });
  const long: FormSpec<Long, z.infer<typeof longSchema>> = {
    fields: [
      { kind: "text", name: "name", label: "Name" },
      { kind: "text", name: "size", label: "Size" },
    ],
    schema: longSchema,
    toModel: (each) => ({ name: each.name, tags: [...each.tags], size: Number(each.size) }),
  };
  const issues = (change: Partial<Long>) =>
    checkForm(long, { name: "Rosa", tags: [], size: "1", ...change }).issues;

  it("says a text's limit, as the schema counts it: trimmed", () => {
    expect(issues({ name: "Rosalind" })).toEqual([
      expect.objectContaining({ path: ["name"], maxLength: 5 }),
    ]);
    expect(issues({ name: "  Rosie  " })).toEqual([]);
  });

  it("never takes a list's most items or a number's largest for a text too long", () => {
    const [tags] = issues({ tags: ["a", "b"] });
    const [size] = issues({ size: "11" });
    expect(tags?.path).toEqual(["tags"]);
    expect(tags).not.toHaveProperty("maxLength");
    expect(size?.path).toEqual(["size"]);
    expect(size).not.toHaveProperty("maxLength");
  });

  it("holds Save saying so, with the field's label, when the first problem is a text too long", () => {
    const values = { name: "Rosalind", tags: [], size: "1" };
    expect(heldTooLong(long, values, checkForm(long, values).issues)).toBe(
      "“Name” is too long: shorten it to 5 characters or fewer.",
    );
  });

  it("names a list item's field, not the list, when its text is too long", () => {
    const listed: FormSpec<{ readonly devices: readonly FormValues[] }, unknown> = {
      fields: [
        {
          kind: "list",
          name: "devices",
          label: "Devices",
          itemLabel: "Device",
          addLabel: "Add Device",
          removeLabel: (name) => `Remove ${name}`,
          itemFields: [{ kind: "text", name: "name", label: "Name" }],
        },
      ],
      schema: z.object({ devices: z.array(z.object({ name: z.string().max(5) })) }),
      toModel: (each) => each,
    };
    const values = { devices: [{ id: "a", name: "Rosalind" }] };
    expect(heldTooLong(listed, values, checkForm(listed, values).issues)).toBe(
      "“Name” is too long: shorten it to 5 characters or fewer.",
    );
  });

  it("names the item field the list shows the text under, for a list at the form's root too", () => {
    // A list at path "" (the whole of the form's values), as a list field may be.
    const root: FormField = {
      kind: "list",
      name: "rows",
      path: "",
      label: "Rows",
      itemLabel: "Row",
      addLabel: "Add Row",
      removeLabel: (name) => `Remove ${name}`,
      itemFields: [
        { kind: "text", name: "name", label: "Name" },
        { kind: "text", name: "note", label: "Note" },
      ],
    };
    const atRoot: FormSpec<{ readonly rows: readonly FormValues[] }, unknown> = {
      fields: [root],
      schema: z.object({}),
      toModel: (each) => each,
    };
    const rows = [{ id: "a", name: "Rosalind", note: "" }];
    const tooLong = { path: [0, "name"], message: "Too long", maxLength: 5 };
    expect(itemFieldAt(root, tooLong.path)).toEqual({ index: 0, name: "name", label: "Name" });
    // The field shows it under Name, and Save names Name.
    expect(itemIssuesOf(root, rows, [tooLong])).toEqual({ a: { name: "Too long" } });
    expect(heldTooLong(atRoot, { rows }, [tooLong])).toBe(
      "“Name” is too long: shorten it to 5 characters or fewer.",
    );
  });

  it("leaves Save's reason to the form for any other first problem", () => {
    const tooMany = { name: "Rosalind", tags: ["a", "b"], size: "1" };
    const own = [{ path: ["name"], message: "A page is called that" }];
    expect(
      heldTooLong(long, tooMany, [...own, ...checkForm(long, tooMany).issues]),
    ).toBeUndefined();
    expect(heldTooLong(long, tooMany, issues({ tags: ["a", "b"] }))).toBeUndefined();
    expect(heldTooLong(long, tooMany, [])).toBeUndefined();
    // About no field the form shows: nothing to name.
    expect(
      heldTooLong(long, tooMany, [{ path: ["other"], message: "", maxLength: 3 }]),
    ).toBeUndefined();
  });
});

describe("a field's problems (2.21)", () => {
  const url: FormField = { kind: "text", name: "url", label: "Address", path: "social.profiles" };

  it("are those at its path, or inside it (an item of a list)", () => {
    const issues = [
      { path: ["social", "profiles", 2, "url"], message: "Use a web address" },
      { path: ["general", "name"], message: "Give it a name" },
    ];
    expect(issueOf(url, issues)).toBe("Use a web address");
    expect(issueOf({ kind: "text", name: "name", label: "Name" }, issues)).toBeUndefined();
    expect(issueOf({ ...url, path: "general.name" }, issues)).toBe("Give it a name");
  });

  it("of a list's items show by those items' fields, not on the list", () => {
    const profiles: FormField = {
      kind: "list",
      name: "profiles",
      label: "Profiles",
      path: "social.profiles",
      itemLabel: "Profile",
      itemFields: [{ kind: "text", name: "url", label: "Address" }],
    };
    const issues = [
      { path: ["social", "profiles", 1, "url"], message: "Use a web address" },
      { path: ["social", "profiles"], message: "Too many profiles" },
    ];
    expect(issueOf(profiles, issues)).toBe("Too many profiles");
    expect(
      itemIssuesOf(
        profiles,
        [
          { id: "a", url: "x" },
          { id: "b", url: "y" },
        ],
        issues,
      ),
    ).toEqual({ b: { url: "Use a web address" } });
    expect(
      unplacedIssues(
        [profiles],
        {
          profiles: [
            { id: "a", url: "x" },
            { id: "b", url: "y" },
          ],
        },
        issues,
      ),
    ).toEqual([]);
  });

  it("of an empty field name it, a list item's too (#1737)", () => {
    const profiles: FormField = {
      kind: "list",
      name: "profiles",
      label: "Profiles",
      itemLabel: "Profile",
      itemFields: [{ kind: "text", name: "url", label: "Address" }],
    };
    const empty = t("form.error.empty");
    expect(
      issueOf({ kind: "text", name: "host", label: "Host" }, [{ path: ["host"], message: empty }]),
    ).toBe("Fill in “Host”.");
    expect(
      itemIssuesOf(
        profiles,
        [{ id: "a", url: "" }],
        [{ path: ["profiles", 0, "url"], message: empty }],
      ),
    ).toEqual({ a: { url: "Fill in “Address”." } });
  });

  it("that no field shows are the form's own", () => {
    const issues = [
      { path: ["social", "profiles", 0, "url"], message: "Use a web address" },
      { path: ["publish"], message: "Something else" },
    ];
    expect(unplacedIssues([url], {}, issues)).toEqual([
      { path: ["publish"], message: "Something else" },
    ]);
  });

  describe("about a list item itself (#2612)", () => {
    /** A list of `fields`, at `allowed`. */
    const list = (...names: readonly string[]): FormField => ({
      kind: "list",
      name: "allowed",
      label: "Allowed addresses",
      itemLabel: "Address",
      itemFields: names.map((name) => ({ kind: "text", name, label: name.toUpperCase() })),
    });
    const items = [
      { id: "a", url: "https://maps.example.com", note: "" },
      { id: "b", url: "not an address", note: "" },
    ];
    const atItem = { path: ["allowed", 1], message: "Enter a web address" };

    it("shows at the field of an item that has only one", () => {
      expect(itemIssuesOf(list("url"), items, [atItem])).toEqual({
        b: { url: "Enter a web address" },
      });
      expect(unplacedIssues([list("url")], { allowed: items }, [atItem])).toEqual([]);
    });

    it("puts a field's own problem before one about its item, in any order", () => {
      const own = { path: ["allowed", 1, "url"], message: "Too long" };
      expect(itemIssuesOf(list("url"), items, [atItem, own])).toEqual({ b: { url: "Too long" } });
      expect(itemIssuesOf(list("url"), items, [own, atItem])).toEqual({ b: { url: "Too long" } });
    });

    it("shows on the item's row when the item has several, or at a field it doesn't have (#2629)", () => {
      const several = list("url", "note");
      const noSuchField = { path: ["allowed", 0, "colour"], message: "No such field" };
      expect(itemIssuesOf(several, items, [atItem, noSuchField])).toEqual({});
      expect(itemOwnIssuesOf(several, items, [atItem, noSuchField])).toEqual({
        a: "No such field",
        b: "Enter a web address",
      });
      expect(unplacedIssues([several], { allowed: items }, [atItem, noSuchField])).toEqual([]);
      // An item's field shows its own, not the row.
      expect(itemOwnIssuesOf(list("url"), items, [atItem])).toEqual({});
    });

    it("shows above the fields when no item or field matches", () => {
      const several = list("url", "note");
      const nowhere = [
        { path: ["allowed", 5, "url"], message: "Past the end" },
        { path: ["allowed", 5], message: "An item past the end" },
        { path: ["allowed", "footer.copyright"], message: "A record's key" },
        { path: ["allowed", "1"], message: "A position as text" },
      ];
      expect(itemOwnIssuesOf(several, items, nowhere)).toEqual({});
      expect(unplacedIssues([several], { allowed: items }, nowhere)).toEqual(nowhere);
    });
  });
});

describe("a problem about a whole item (#2629)", () => {
  type Hours = { readonly hours: readonly { id: string; days: string; opens: string }[] };
  const OVERLAP = "These hours overlap the ones above.";
  // Friday's hours overlap Monday to Friday's, wherever Friday is in the list.
  const hoursSpec: FormSpec<Hours, Hours> = {
    fields: [
      {
        kind: "list",
        name: "hours",
        label: "Opening hours",
        itemLabel: "Hours",
        itemFields: [
          { kind: "text", name: "days", label: "Days" },
          { kind: "text", name: "opens", label: "Opens" },
        ],
      },
    ],
    schema: {
      "~standard": {
        validate: (value) => {
          const { hours } = value as Hours;
          const issues = hours.flatMap((each, index) =>
            each.days === "Friday" && each.opens < "17:00"
              ? [{ path: ["hours", index], message: OVERLAP }]
              : [],
          );
          return issues.length === 0 ? { value: value as Hours } : { issues };
        },
      },
    },
    toModel: (values) => values,
  };
  const sunday = { id: "sunday", days: "Sunday", opens: "10:00" };
  const weekdays = { id: "weekdays", days: "Monday to Friday", opens: "09:00" };
  const friday = { id: "friday", days: "Friday", opens: "16:00" };
  const shown = (form: {
    readonly fields: readonly FormField[];
    readonly values: Hours;
    readonly issues: readonly FormIssue[];
  }) => {
    const [field] = form.fields;
    if (field === undefined) throw new Error("No list");
    return itemOwnIssuesOf(field, itemsOf(form.values.hours), form.issues);
  };

  it("stays on its item's row when an item above it is removed", () => {
    const { result } = renderHook(() => useForm(hoursSpec, { hours: [sunday, weekdays, friday] }));
    act(() => {
      result.current.submit();
    });
    expect(shown(result.current)).toEqual({ friday: OVERLAP });

    act(() => result.current.change("hours", { type: "remove", id: "sunday" }));

    expect(shown(result.current)).toEqual({ friday: OVERLAP });
  });

  it("shows once one of its item's changed fields is left, and clears once a change ends it", () => {
    const { result } = renderHook(() =>
      useForm(hoursSpec, { hours: [weekdays, { ...friday, opens: "18:00" }] }),
    );
    act(() =>
      result.current.change("hours", { type: "edit", id: "friday", name: "opens", value: "16:00" }),
    );
    expect(shown(result.current)).toEqual({});

    act(() => result.current.leaveItem("hours", "friday", "opens"));
    expect(shown(result.current)).toEqual({ friday: OVERLAP });

    act(() =>
      result.current.change("hours", { type: "edit", id: "friday", name: "opens", value: "17:00" }),
    );
    expect(shown(result.current)).toEqual({});
  });
});

describe("changedGroups (2.21)", () => {
  it("names the groups whose fields changed, in the form's order", () => {
    expect(changedGroups(spec, values(), values())).toEqual([]);
    expect(changedGroups(spec, values(), values({ email: "a@b.example", name: "Ana" }))).toEqual([
      "general",
      "contact",
    ]);
  });
});

describe("useForm's changes (2.21)", () => {
  it("keeps every change made together, each on the values as they are then", () => {
    const { result } = renderHook(() => useForm(spec, values()));

    // A renderer reporting a link and then its anchor, or a preset filling several fields.
    act(() => {
      result.current.change("name", "Ana");
      result.current.change("email", "ana@example.com");
    });

    expect(result.current.values).toMatchObject({ name: "Ana", email: "ana@example.com" });
  });

  it("names a group changed by what its values hold, not how they were rebuilt", () => {
    const before = values({ hours: [{ id: "a", days: ["mon"], opens: "09:00" }] });
    const listed: typeof spec = {
      ...spec,
      fields: [
        ...(spec.fields as readonly FormField[]),
        { kind: "text", name: "hours", label: "Hours", group: "contact" },
      ],
    };
    // The same item with its keys in another order: nothing changed.
    expect(
      changedGroups(
        listed,
        before,
        values({ hours: [{ opens: "09:00", days: ["mon"], id: "a" }] }),
      ),
    ).toEqual([]);
    // A value cleared to undefined has changed.
    expect(
      changedGroups(
        listed,
        before,
        values({ hours: [{ id: "a", days: ["mon"], opens: undefined }] }),
      ),
    ).toEqual(["contact"]);
  });
});

describe("whether a form has changed (#1439)", () => {
  it("is false as it opens, true after an edit, and false once the edit is taken back", () => {
    const { result } = renderHook(() => useForm(spec, values()));
    expect(result.current.changed).toBe(false);
    act(() => result.current.change("name", "Ana"));
    expect(result.current.changed).toBe(true);
    act(() => result.current.change("name", "Rosa"));
    expect(result.current.changed).toBe(false);
  });

  it("counts a field changed, then changed back to empty, as unchanged", () => {
    const { result } = renderHook(() => useForm(spec, values()));
    act(() => result.current.change("email", "a"));
    expect(result.current.changed).toBe(true);
    act(() => result.current.change("email", ""));
    expect(result.current.changed).toBe(false);
  });

  it("treats empty text, an empty list and no value alike, and anything else as a change", () => {
    expect(valuesChanged({ note: undefined }, { note: "" })).toBe(false);
    expect(valuesChanged({}, { note: "", hours: [] })).toBe(false);
    expect(valuesChanged({ hours: [] }, { hours: undefined })).toBe(false);
    expect(valuesChanged({ note: null }, { note: "" })).toBe(false);
    expect(valuesChanged({ note: "" }, { note: " " })).toBe(true);
    expect(valuesChanged({ on: false }, { on: undefined })).toBe(true);
    expect(valuesChanged({ count: 0 }, {})).toBe(true);
    expect(valuesChanged({ hours: [{ id: "a" }] }, { hours: [] })).toBe(true);
    expect(valuesChanged({ hours: [{ a: 1, b: 2 }] }, { hours: [{ b: 2, a: 1 }] })).toBe(false);
  });
});

describe("applyListChange (2.21)", () => {
  const items = [
    { id: "a", day: "mon" },
    { id: "b", day: "tue" },
    { id: "c", day: "wed" },
  ];

  it("adds an item with a fresh id, removes, edits and moves one", () => {
    const added = applyListChange(items, { type: "add" }, () => ({ day: "sun" }));
    expect(added).toHaveLength(4);
    expect(added[3]).toMatchObject({ day: "sun", id: expect.any(String) });
    expect(added[3]?.id).not.toBe("c");

    expect(applyListChange(items, { type: "remove", id: "b" }).map((item) => item.id)).toEqual([
      "a",
      "c",
    ]);
    expect(applyListChange(items, { type: "edit", id: "b", name: "day", value: "sat" })[1]).toEqual(
      { id: "b", day: "sat" },
    );
    expect(applyListChange(items, { type: "move", id: "c", to: 0 }).map((item) => item.id)).toEqual(
      ["c", "a", "b"],
    );
  });
});
