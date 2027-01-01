import { type NodeDoc, sameJson } from "@webforge/model";
import { scaledTestTimeout } from "@webforge/test-run";
import { describe, expect, it, vi } from "vitest";
import * as appearance from "./appearance.js";
import { siteLibrary } from "./catalogue/index.js";
import * as motion from "./motion.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";
import type { DeviceClasses } from "./responsive-classes.js";
import type { FieldDef, RenderContext, ResolvedImage } from "./schema.js";

// `mobileFirstClasses` keeps a smaller device's classes on a larger device that gives none, so
// every device of a value set per device must give classes of its own (#2196). Every component's
// responsive fields are found here, and how each draws per device: mobile first, or a range of
// devices at a time (`rangeClasses`, which has no such rule). Each mobile-first field is checked
// through every value it allows: a component or a value added later is checked without anyone
// listing it, and a field drawn in neither way fails, rather than going unchecked. The fields every
// component shares (Appearance's, an entrance's, a hover's) are known by their sets' own objects,
// and their way of drawing is checked once, at those sets.

/** The two ways a value set per device is drawn. */
type Builder = "mobileFirstClasses" | "rangeClasses";

/** Each call to either, with the devices it was given. */
const calls = vi.hoisted(
  () => [] as { readonly builder: Builder; readonly devices: readonly DeviceClasses[] }[],
);

vi.mock("./responsive-classes.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./responsive-classes.js")>();
  return {
    ...real,
    mobileFirstClasses: (devices: readonly DeviceClasses[]) => {
      calls.push({ builder: "mobileFirstClasses", devices });
      return real.mobileFirstClasses(devices);
    },
    rangeClasses: (devices: readonly DeviceClasses[]) => {
      calls.push({ builder: "rangeClasses", devices });
      return real.rangeClasses(devices);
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

/** The calls either builder gets as `type` draws with `props` over its defaults. */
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

/**
 * The field sets components share, as `appearance.ts` and `motion.ts` export them (`*_FIELDS`): a
 * component that has one of their fields has that very object, drawn by those modules' own code.
 */
const SHARED_SETS = Object.fromEntries(
  [...Object.entries(appearance), ...Object.entries(motion)].flatMap(([name, value]) =>
    name.endsWith("_FIELDS") && typeof value === "object" && value !== null
      ? [[name, value as Readonly<Record<string, FieldDef>>] as const]
      : [],
  ),
);
const SHARED: ReadonlySet<unknown> = new Set(
  Object.values(SHARED_SETS).flatMap((set) => Object.values(set)),
);

const responsiveFields = Object.entries(siteLibrary.components).flatMap(([type, component]) =>
  Object.entries(component.fields).flatMap(([name, field]) =>
    field.responsive === true ? [{ type, name, field }] : [],
  ),
);

/**
 * The fields of the shared sets that draw only once another of their set is set (#2196): a
 * gradient's colours and strength with its direction (and its first colour), an inner shadow with
 * a shadow, a hover's speed and easing with a hover effect.
 */
const GATES: Readonly<Record<string, readonly string[]>> = {
  lookGradientFrom: ["lookGradientDirection"],
  lookGradientTo: ["lookGradientDirection"],
  lookGradientOpacity: ["lookGradientDirection", "lookGradientFrom"],
  lookShadowInner: ["lookShadow"],
  hoverSpeed: ["hover"],
  hoverEasing: ["hover"],
};

/** The calls `builder` gets among `calls`, each with its devices. */
const callsTo = (builder: Builder, all: ReturnType<typeof callsOf>) =>
  all.flatMap((call) => (call.builder === builder ? [call.devices] : []));

/** The builders whose calls change when `name` is set per device, with `around` set too. */
function buildersOf(
  type: string,
  name: string,
  values: readonly unknown[],
  around: Readonly<Record<string, unknown>>,
): readonly Builder[] {
  const [first, second = first] = values;
  const set = callsOf(type, { ...around, [name]: perDevice(first, second) });
  const once = callsOf(type, { ...around, [name]: first });
  const builders: Builder[] = ["mobileFirstClasses", "rangeClasses"];
  return builders.filter((builder) => !sameJson(callsTo(builder, set), callsTo(builder, once)));
}

/** A call's classes on each device, for a failure to show. */
const shown = (devices: readonly DeviceClasses[]) =>
  devices.map(({ device, same }) => `${device}: ${same || "none"}`).join(", ");

/** How a field set per device draws: by one builder, both, or neither. */
type Drawn =
  | "mobileFirstClasses"
  | "rangeClasses"
  | "mobileFirstClasses and rangeClasses"
  | "neither";

/**
 * Shared fields known not to draw per device as their set does, each with its issue and how it
 * draws now ("neither", "mobileFirstClasses", or both "and"): the test fails on any change, a fix
 * or a fault turning into another, until its entry is changed or taken out. None now: #2281's inner
 * shadow drew by neither until it was fixed.
 */
const KNOWN: Readonly<Record<string, { readonly issue: string; readonly builders: Drawn }>> = {};

describe("the classes of a value set per device (#2196)", () => {
  it(
    "are given for every device, by every value of every responsive field that builds them mobile first",
    () => {
      let shared = 0;
      const listed = responsiveFields.flatMap(({ type, name, field }) => {
        if (SHARED.has(field)) {
          shared += 1;
          return [];
        }
        const values = valuesOf(field);
        if (values === null) {
          // A field of free values can't be gone through: it needs another way to be checked.
          expect(field.kind, `${type}'s ${name} has values the test can't list`).toBe("box");
          return [];
        }
        return [{ type, name, values }];
      });
      // With the defaults first; then, for a field another one turns on (an Image's height, which
      // only a shape draws), with each value of each field of its element found drawing per device.
      const drawn = listed.filter(
        ({ type, name, values }) => buildersOf(type, name, values, {}).length > 0,
      );
      const settings = (type: string, name: string) => [
        {},
        ...drawn
          .filter((each) => each.type === type && each.name !== name)
          .flatMap((each) => each.values.map((value) => ({ [each.name]: value }))),
      ];
      const unknown: string[] = [];
      const mobileFirst: string[] = [];
      const ranges: string[] = [];
      const empty: string[] = [];
      for (const { type, name, values } of listed) {
        const found = settings(type, name)
          .map((around) => ({ around, builders: buildersOf(type, name, values, around) }))
          .find(({ builders }) => builders.length > 0);
        if (found === undefined) {
          unknown.push(`can't tell how ${type}'s ${name} draws per device`);
          continue;
        }
        if (!found.builders.includes("mobileFirstClasses")) {
          ranges.push(`${type}.${name}`);
          continue;
        }
        mobileFirst.push(`${type}.${name}`);
        const { around } = found;
        for (const value of values) {
          const other = values.find((each) => each !== value) ?? value;
          // Only the calls the field's value set per device adds: another field's are its own.
          const once = callsTo("mobileFirstClasses", callsOf(type, { ...around, [name]: value }));
          const set = callsOf(type, { ...around, [name]: perDevice(value, other) });
          const added = callsTo("mobileFirstClasses", set).filter(
            (devices) => !once.some((each) => sameJson(each, devices)),
          );
          for (const devices of added) {
            // A call that sets nothing on any device (a margin's sides across) keeps nothing.
            if (devices.every(({ classes }) => classes.length === 0)) continue;
            for (const { device, classes } of devices) {
              if (classes.length === 0) {
                empty.push(
                  `${type}'s ${name} = ${JSON.stringify(value)} gives ${device} no classes (${shown(devices)})`,
                );
              }
            }
          }
        }
      }
      expect(unknown).toEqual([]);
      expect(empty).toEqual([]);
      // How the fields draw: one that changes its way, or stops being found, shows here. The shared
      // fields are checked at their sets, below.
      expect({ mobileFirst, ranges, shared: shared > 0 }).toMatchInlineSnapshot(`
        {
          "mobileFirst": [
            "Section.gap",
            "Image.width",
            "Image.shape",
            "Image.height",
            "Spacer.height",
            "Columns.layout",
            "Columns.gap",
            "Columns.lastFirst",
            "Icon.size",
          ],
          "ranges": [
            "Image.lookTilt",
            "Image.hover",
            "Button.lookTilt",
            "Button.hover",
            "Icon.lookTilt",
            "Icon.hover",
            "Features.hover",
          ],
          "shared": true,
        }
      `);
    },
    scaledTestTimeout(120_000),
  );

  it(
    "are drawn a range of devices at a time for every field of the sets components share",
    () => {
      const wrong: string[] = [];
      for (const [set, fields] of Object.entries(SHARED_SETS)) {
        for (const [name, field] of Object.entries(fields)) {
          if (field.responsive !== true) continue;
          const values = valuesOf(field);
          if (values === null) {
            // A field of free values can't be gone through: it needs another way to be checked.
            expect(field.kind, `${set}'s ${name} has values the test can't list`).toBe("box");
            continue;
          }
          // An element that has the field: the set's very object, as the library has it.
          const holder = Object.entries(siteLibrary.components).find(
            ([, component]) => component.fields[name] === field,
          );
          if (holder === undefined) continue;
          const [type, component] = holder;
          // Its gates set (a handful of values each): the first setting it draws under.
          const settings = (GATES[name] ?? []).reduce<Record<string, unknown>[]>(
            (sofar, gate) => {
              const gateField = component.fields[gate];
              const gateValues = gateField === undefined ? null : valuesOf(gateField);
              return sofar.flatMap((each) =>
                (gateValues ?? []).map((value) => ({ ...each, [gate]: value })),
              );
            },
            [{}],
          );
          const builders =
            settings
              .map((around) => buildersOf(type, name, values, around))
              .find((each) => each.length > 0) ?? [];
          const drawsByRanges = builders.length === 1 && builders[0] === "rangeClasses";
          const known = KNOWN[`${set}.${name}`];
          const drawn: Drawn =
            builders.length === 2
              ? "mobileFirstClasses and rangeClasses"
              : (builders[0] ?? "neither");
          if (known !== undefined) {
            if (drawn !== known.builders) {
              wrong.push(
                `${set}'s ${name} draws by ${drawn} now, not ${known.builders}: change or take out ${known.issue}'s entry`,
              );
            }
          } else if (!drawsByRanges) {
            wrong.push(`${set}'s ${name} (on a ${type}) draws per device by ${drawn}`);
          }
        }
      }
      expect(wrong).toEqual([]);
    },
    scaledTestTimeout(120_000),
  );
});
