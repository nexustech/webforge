import type { NodeDoc } from "@webforge/model";
import { describe, expect, it, vi } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { EDITOR_RENDER_CONTEXT } from "./library.js";
import { renderNodesToHtml } from "./render-static.js";
import type { DeviceClasses } from "./responsive-classes.js";
import type { FieldDef, RenderContext, ResolvedImage } from "./schema.js";

// `mobileFirstClasses` keeps a smaller device's classes on a larger device that gives none, so
// every device of a value set per device must give classes of its own (#2196). Every component's
// responsive fields are found here, each through every value it allows, and every call they make
// is checked: a component or a value added later is checked without anyone listing it.

/** Each call's devices, as `mobileFirstClasses` was given them. */
const calls = vi.hoisted(() => [] as (readonly DeviceClasses[])[]);

vi.mock("./responsive-classes.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./responsive-classes.js")>();
  return {
    ...real,
    mobileFirstClasses: (devices: readonly DeviceClasses[]) => {
      calls.push(devices);
      return real.mobileFirstClasses(devices);
    },
  };
});

/** Any picture asked for, so an element draws the fields it draws only around one (an Image's). */
const picture: ResolvedImage = {
  sources: [{ type: "image/webp", srcset: "assets/img/sample-640.webp 640w" }],
  src: "assets/img/sample-640.jpg",
  fallback: { type: "image/jpeg", srcset: "assets/img/sample-640.jpg 640w" },
  width: 640,
  height: 427,
  alt: "",
};
const context: RenderContext = { ...EDITOR_RENDER_CONTEXT, image: () => picture };

/** A value for each field of a kind an element needs filled before it draws the rest: a picture. */
const FILLED: Readonly<Partial<Record<FieldDef["kind"], unknown>>> = {
  media: { mediaId: "sample" },
};

/**
 * Every value `field` allows, from its own definition: a select's options, a slider's steps, a
 * toggle's two. `null` for a field whose values aren't a list: a box's sides, which `boxClasses`
 * gives `mobileFirstClasses` only once every device has a class for each.
 */
function valuesOf(field: FieldDef): readonly unknown[] | null {
  switch (field.kind) {
    case "select":
    case "spacing":
    case "color":
      return field.options.map((option) => option.value);
    case "slider":
      return field.steps.map((step) => step.value);
    case "toggle":
      return [false, true];
    default:
      return null;
  }
}

/** The calls `mobileFirstClasses` gets as `type` draws with `props` over its defaults. */
function callsOf(type: string, props: Readonly<Record<string, unknown>>) {
  const component = siteLibrary.components[type];
  const filled = Object.entries(component?.fields ?? {}).flatMap(([name, field]) =>
    FILLED[field.kind] === undefined ? [] : [[name, FILLED[field.kind]] as const],
  );
  const node = {
    type,
    props: { ...component?.defaults, ...Object.fromEntries(filled), ...props, id: "it" },
  } as NodeDoc;
  calls.length = 0;
  renderNodesToHtml([node], siteLibrary, context);
  return calls.splice(0);
}

/** `value` on Mobile and Desktop, `other` on Tablet between them. */
const perDevice = (value: unknown, other: unknown) => ({
  $responsive: { mobile: value, tablet: other, desktop: value },
});

const responsiveFields = Object.entries(siteLibrary.components).flatMap(([type, component]) =>
  Object.entries(component.fields).flatMap(([name, field]) =>
    field.responsive === true ? [{ type, name, field }] : [],
  ),
);

/**
 * Whether `name` set per device, with `around` set too, changes what `mobileFirstClasses` is
 * given: a field whose classes aren't built mobile first (an appearance's, `rangeClasses`) doesn't.
 */
function reaches(
  type: string,
  name: string,
  values: readonly unknown[],
  around: Readonly<Record<string, unknown>>,
): boolean {
  const [first, second = first] = values;
  return (
    JSON.stringify(callsOf(type, { ...around, [name]: perDevice(first, second) })) !==
    JSON.stringify(callsOf(type, { ...around, [name]: first }))
  );
}

describe("the classes of a value set per device (#2196)", () => {
  it("are given for every device, by every value of every responsive field that builds them mobile first", () => {
    const empty: string[] = [];
    const checked: string[] = [];
    const listed = responsiveFields.flatMap(({ type, name, field }) => {
      const values = valuesOf(field);
      if (values === null) {
        // A field of free values can't be gone through: it needs another way to be checked.
        expect(field.kind, `${type}'s ${name} has values the test can't list`).toBe("box");
        return [];
      }
      return [{ type, name, values }];
    });
    // With the defaults first; then, for a field another one turns on (an Image's height, which
    // only a shape draws), with each value of each field of its element found reaching.
    const reaching = listed.filter(({ type, name, values }) => reaches(type, name, values, {}));
    const settings = (type: string, name: string) => [
      {},
      ...reaching
        .filter((each) => each.type === type && each.name !== name)
        .flatMap((each) => each.values.map((value) => ({ [each.name]: value }))),
    ];
    for (const { type, name, values } of listed) {
      const around = settings(type, name).find((each) => reaches(type, name, values, each));
      if (around === undefined) continue;
      checked.push(`${type}.${name}`);
      for (const value of values) {
        const other = values.find((each) => each !== value) ?? value;
        for (const devices of callsOf(type, { ...around, [name]: perDevice(value, other) })) {
          // A call that sets nothing on any device (a margin's sides across) keeps nothing.
          if (devices.every(({ classes }) => classes.length === 0)) continue;
          for (const { device, classes } of devices) {
            if (classes.length === 0) {
              empty.push(`${type}'s ${name} = ${JSON.stringify(value)} gives ${device} no classes`);
            }
          }
        }
      }
    }
    expect(empty).toEqual([]);
    // The fields found: if none were, the check above passed by finding nothing.
    expect(checked.length, checked.join(", ")).toBeGreaterThan(0);
  }, 120_000);
});
