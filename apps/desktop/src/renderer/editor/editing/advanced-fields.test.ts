import type { EditPanelField, FieldSpec } from "@webforge/editor-ui";
import { describe, expect, it } from "vitest";
import {
  ADVANCED_FIELDS,
  advancedFieldLabel,
  advancedFields,
  isAdvancedField,
  withAdvancedChange,
} from "./advanced-fields.js";

/** The Advanced field named `name`, of kind `kind`. */
function fieldNamed<K extends EditPanelField["kind"]>(name: string, kind: K, advanced = {}) {
  const field = advancedFields(advanced).find(
    (candidate): candidate is Extract<EditPanelField, { kind: K }> =>
      candidate.name === name && candidate.kind === kind,
  );
  if (field === undefined) throw new Error(`no ${kind} field ${name}`);
  return field;
}

/** A text field's check, if `spec` is one. */
const validateOf = (spec: FieldSpec | undefined) =>
  spec?.kind === "text" ? spec.validate : undefined;

describe("advancedFields", () => {
  it("shows a node's classes, anchor and attributes on the Advanced tab", () => {
    const fields = advancedFields({
      className: "shadow-lg",
      anchorId: "opening-times",
      attributes: { "data-track": "hero", role: "note" },
    });

    expect(fields.map((field) => [field.name, field.group, field.value])).toEqual([
      [ADVANCED_FIELDS.className, "advanced", "shadow-lg"],
      [ADVANCED_FIELDS.anchorId, "advanced", "opening-times"],
      [
        ADVANCED_FIELDS.attributes,
        "advanced",
        [
          { id: "0", name: "data-track", value: "hero" },
          { id: "1", name: "role", value: "note" },
        ],
      ],
    ]);
    expect(advancedFields(undefined).map((field) => field.value)).toEqual(["", "", []]);
  });

  it("accepts only what a site file accepts", () => {
    const classes = fieldNamed(ADVANCED_FIELDS.className, "classes").validate;
    const anchor = fieldNamed(ADVANCED_FIELDS.anchorId, "text").validate;
    const [name, value] = fieldNamed(ADVANCED_FIELDS.attributes, "list", {
      attributes: { "data-a": "1" },
    }).itemFields.map(validateOf);

    expect(classes?.("  shadow-lg   md:p-4 ")).toBeUndefined();
    expect(classes?.('bad"class')).toBe("Use class names separated by spaces");
    expect(anchor?.("")).toBeUndefined();
    expect(anchor?.("opening-times")).toBeUndefined();
    expect(anchor?.("Opening times")).toMatch(/lowercase letters/);
    expect(anchor?.("my-")).toMatch(/lowercase letters/);
    expect(name?.("data-track")).toBeUndefined();
    expect(name?.("onclick")).toMatch(/data-…/);
    expect(name?.("style")).toMatch(/data-…/);
    // Only the export writes these (#650).
    expect(name?.("data-wf-consent")).toMatch(/writes this attribute itself in the exported site$/);
    expect(name?.("data-measurement-id")).toMatch(/itself/);
    expect(name?.("data-a")).toBe("This element already has this attribute");
    expect(value?.("x".repeat(1000))).toBeUndefined();
    expect(value?.("x".repeat(1001))).toBe("Use at most 1000 characters");
  });

  it("refuses an anchor something else has, and lets an existing one be cleared", () => {
    const problem = (anchor: string) =>
      anchor === "prices" || anchor === "" ? "Taken" : undefined;
    const anchor = validateOf(
      advancedFields(undefined, problem).find((field) => field.name === ADVANCED_FIELDS.anchorId),
    );

    expect(anchor?.("prices")).toBe("Taken");
    expect(anchor?.("")).toBeUndefined();
    expect(anchor?.("opening-times")).toBeUndefined();
  });

  it("names its fields for undo labels", () => {
    expect(isAdvancedField(ADVANCED_FIELDS.anchorId)).toBe(true);
    expect(isAdvancedField("text")).toBe(false);
    expect(advancedFieldLabel(ADVANCED_FIELDS.className)).toBe("CSS classes");
    expect(advancedFieldLabel(ADVANCED_FIELDS.anchorId)).toBe("anchor ID");
  });
});

describe("withAdvancedChange", () => {
  it("sets classes with single spaces and the anchor, dropping empty options", () => {
    const withClasses = withAdvancedChange(undefined, ADVANCED_FIELDS.className, " a   b ");
    expect(withClasses).toEqual({ className: "a b" });

    const withAnchor = withAdvancedChange(withClasses, ADVANCED_FIELDS.anchorId, "prices");
    expect(withAnchor).toEqual({ className: "a b", anchorId: "prices" });
    expect(withAdvancedChange(withAnchor, ADVANCED_FIELDS.className, "")).toEqual({
      anchorId: "prices",
    });
    expect(
      withAdvancedChange({ anchorId: "prices" }, ADVANCED_FIELDS.anchorId, ""),
    ).toBeUndefined();
  });

  it("adds, renames, moves and removes attributes", () => {
    let advanced = withAdvancedChange(undefined, ADVANCED_FIELDS.attributes, { type: "add" });
    expect(advanced).toEqual({ attributes: { "data-attribute": "" } });
    advanced = withAdvancedChange(advanced, ADVANCED_FIELDS.attributes, { type: "add" });
    expect(Object.keys(advanced?.attributes ?? {})).toEqual(["data-attribute", "data-attribute-2"]);
    advanced = withAdvancedChange(advanced, ADVANCED_FIELDS.attributes, {
      type: "edit",
      id: "1",
      name: "name",
      value: "role",
    });
    advanced = withAdvancedChange(advanced, ADVANCED_FIELDS.attributes, {
      type: "edit",
      id: "1",
      name: "value",
      value: "note",
    });
    advanced = withAdvancedChange(advanced, ADVANCED_FIELDS.attributes, {
      type: "move",
      id: "1",
      to: 0,
    });
    expect(advanced).toEqual({ attributes: { role: "note", "data-attribute": "" } });

    advanced = withAdvancedChange(advanced, ADVANCED_FIELDS.attributes, {
      type: "remove",
      id: "0",
    });
    advanced = withAdvancedChange(advanced, ADVANCED_FIELDS.attributes, {
      type: "remove",
      id: "0",
    });
    expect(advanced).toBeUndefined();
  });

  it("leaves the options as they were for anything a site file wouldn't accept", () => {
    const advanced = { anchorId: "prices", attributes: { role: "note" } };

    expect(withAdvancedChange(advanced, ADVANCED_FIELDS.anchorId, "Not An Anchor")).toBe(advanced);
    expect(
      withAdvancedChange(advanced, ADVANCED_FIELDS.attributes, {
        type: "edit",
        id: "0",
        name: "name",
        value: "onclick",
      }),
    ).toBe(advanced);
    expect(
      withAdvancedChange(advanced, ADVANCED_FIELDS.attributes, {
        type: "edit",
        id: "0",
        name: "name",
        value: "data-wf-consent",
      }),
    ).toBe(advanced);
    expect(withAdvancedChange(advanced, "text", "x")).toBe(advanced);
  });
});
