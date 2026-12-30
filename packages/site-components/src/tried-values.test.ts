import type { FieldData } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { drawnValues } from "./drawn-values.js";
import { triedDraws } from "./tried-values.js";

const FIELDS: Readonly<Record<string, FieldData>> = {
  title: { kind: "text", label: "T" },
  note1: { kind: "text", label: "N" },
  day: { kind: "text", label: "D", inputType: "date" },
  big: { kind: "toggle", label: "B" },
  tone: {
    kind: "select",
    label: "O",
    options: [
      { value: "a", label: "A" },
      { value: "b", label: "B" },
      { value: "c", label: "C" },
    ],
  },
  size: {
    kind: "slider",
    label: "S",
    steps: [
      { value: "s", label: "S" },
      { value: "l", label: "L" },
    ],
  },
  blurb: { kind: "richtext", label: "R" },
  photo: { kind: "media", label: "P" },
  go: { kind: "link", label: "G" },
  rows: {
    kind: "list",
    label: "L",
    itemLabel: "I",
    fields: { name: { kind: "text", label: "N" }, pic: { kind: "media", label: "P" } },
    defaults: { name: "New" },
  },
};
const DEFAULTS = {
  title: "Hi",
  note1: "",
  day: "",
  big: true,
  tone: "a",
  size: "s",
  blurb: "",
  rows: [{ id: "x", name: "Ann" }],
};

const drawn = (def: Parameters<typeof triedDraws>[0]) =>
  triedDraws(def).map(({ when, props }) => ({ when, values: drawnValues(def, props) }));

describe("what a component is tried with (C8, #2166)", () => {
  it("is each field as it starts, turned over and emptied, all of them values it may hold", () => {
    expect(drawn({ fields: FIELDS, defaults: DEFAULTS })).toEqual([
      {
        when: undefined,
        values: {
          ...DEFAULTS,
          blurb: false,
          photo: false,
          go: false,
          rows: [{ id: "x", name: "Ann", pic: false }],
        },
      },
      {
        when: "turned",
        values: {
          title: "Hi",
          note1: "Text",
          day: "2026-01-01",
          big: false,
          tone: "c",
          size: "l",
          blurb: true,
          photo: true,
          go: true,
          rows: [{ id: "x", name: "Ann", pic: true }],
        },
      },
      {
        when: "emptied",
        values: {
          ...DEFAULTS,
          title: "",
          blurb: false,
          photo: false,
          go: false,
          rows: [],
        },
      },
    ]);
  });

  it("gives a list that starts empty an item, as a new one would be", () => {
    const { rows } = FIELDS as { rows: FieldData };
    expect(drawn({ fields: { rows }, defaults: { rows: [] } })).toEqual([
      { when: undefined, values: { rows: [] } },
      { when: "turned", values: { rows: [{ id: "1", name: "New", pic: true }] } },
    ]);
  });

  it("turns a switch of a list's new item from what the list starts it with", () => {
    const rows = {
      kind: "list",
      label: "L",
      itemLabel: "I",
      fields: { on: { kind: "toggle", label: "O" } },
      defaults: { on: true },
    } as const satisfies FieldData;
    expect(drawn({ fields: { rows }, defaults: { rows: [] } }).at(-1)).toEqual({
      when: "turned",
      values: { rows: [{ id: "1", on: false }] },
    });
  });

  it("is once for a component with nothing to change", () => {
    expect(triedDraws({ fields: {}, defaults: {} })).toHaveLength(1);
  });
});
