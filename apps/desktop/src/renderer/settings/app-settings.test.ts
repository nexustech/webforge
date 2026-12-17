import { describe, expect, it } from "vitest";
import { createSettingsRegistry } from "../editor/settings-registry.js";
import { appSettingsDepsForTest, preferencesForTest } from "../testing/fixtures.js";
import { registerAppSettings } from "./app-settings.js";

/** The part `id` of Settings › App as the window opens it, for an app at `version`. */
function appPart(
  id: string,
  version: string,
  preferences = preferencesForTest(),
  automatic: boolean | undefined = undefined,
) {
  const registry = createSettingsRegistry();
  registerAppSettings(
    registry,
    appSettingsDepsForTest({ preferences, appVersion: version, updatesAutomatic: () => automatic }),
  );
  const part = registry
    .list()
    .flatMap((entry) => entry.open() ?? [])
    .find((each) => each.form.id === id);
  if (part === undefined) throw new Error(`no ${id} part`);
  return { part, preferences };
}

/** A part's fields as its form draws them first: its spec's, for its initial values. */
function fieldsOf({ form }: ReturnType<typeof appPart>["part"]) {
  return typeof form.spec.fields === "function" ? form.spec.fields(form.initial) : form.spec.fields;
}

/** Settings › App › Updates as the window opens it, for an app at `version`. */
const updatesPart = (version: string, preferences = preferencesForTest()) =>
  appPart("updates", version, preferences);

describe("Settings › App › Interface › Text size (#1015)", () => {
  /** What Interface's own schema makes of its values with `textSize` as chosen. */
  const output = (textSize: string) => {
    const { part } = appPart("interface", "1.0.0");
    const { spec, initial } = part.form;
    return spec.schema["~standard"].validate(spec.toModel({ ...initial, textSize }));
  };

  it("offers the interface zoom's levels, starting at the one in use", () => {
    const preferences = preferencesForTest();
    preferences.change({ interfaceZoom: 1.25 });
    const { part } = appPart("interface", "1.0.0", preferences);
    expect(part.form.initial).toMatchObject({ textSize: "1.25" });
    const field = fieldsOf(part).find((each) => each.name === "textSize");
    expect(field).toMatchObject({
      kind: "select",
      label: "Text size",
      options: [
        { label: "80%", value: "0.8" },
        { label: "90%", value: "0.9" },
        { label: "100% (standard)", value: "1" },
        { label: "110%", value: "1.1" },
        { label: "125%", value: "1.25" },
        { label: "150%", value: "1.5" },
      ],
    });
  });

  it("saves the level as the interface zoom, and nothing that isn't a level", async () => {
    expect(await output("1.1")).toMatchObject({ value: { textSize: 1.1 } });
    expect((await output("1.2")).issues).toHaveLength(1);

    const { part, preferences } = appPart("interface", "1.0.0");
    part.save({ ...part.form.initial, showAgain: false, showTips: true, textSize: 1.1 });
    expect(preferences.getState().preferences.interfaceZoom).toBe(1.1);
  });

  it("leaves the zoom alone when Save keeps the size it had", () => {
    const { part, preferences } = appPart("interface", "1.0.0");
    let changes = 0;
    preferences.subscribe(() => {
      changes += 1;
    });
    part.save({ ...part.form.initial, showAgain: false, showTips: true, textSize: 1 });
    expect(changes).toBe(0);
  });
});

describe("Settings › App › Interface › Ask before changes that reach beyond this page (#2543)", () => {
  it("shows the person's choice, saves a change to it at once, and nothing when it's kept", () => {
    const preferences = preferencesForTest();
    const { part } = appPart("interface", "1.0.0", preferences);
    expect(part.form.initial).toMatchObject({ askFirst: true });
    expect(fieldsOf(part).find((each) => each.name === "askFirst")).toMatchObject({
      kind: "toggle",
      label: "Ask before changes that reach beyond this page",
    });
    let changes = 0;
    preferences.subscribe(() => {
      changes += 1;
    });

    part.save({ ...part.form.initial, textSize: 1 });
    expect(changes).toBe(0);
    part.save({ ...part.form.initial, textSize: 1, askFirst: false });
    expect(preferences.getState().preferences.askFirst).toBe(false);
    expect(preferences.saved).toContainEqual({ askFirst: false });

    // Opened again, it shows the choice as it is now.
    expect(appPart("interface", "1.0.0", preferences).part.form.initial).toMatchObject({
      askFirst: false,
    });
  });
});

describe("Settings › App › Updates says whether it looks for them itself (#1746)", () => {
  /** The channel's help, in a build that looks for updates by itself or not, or not said yet. */
  const help = (automatic: boolean | undefined) => {
    const [field] = fieldsOf(appPart("updates", "1.0.0", preferencesForTest(), automatic).part);
    return field?.help;
  };

  it("says what it contacts and that nothing about the sites goes, where it checks", () => {
    expect(help(true)).toBe(
      "Webforge looks for a new version when it starts and every six hours, on GitHub, where its new versions are published. It sends nothing about your sites. Beta gets each new version of Webforge first, before Stable, to try it out.",
    );
  });

  it("says how to update it instead where it doesn't, and nothing before main has said", () => {
    expect(help(false)).toBe(
      "This copy of Webforge doesn't look for new versions by itself. To update it, download the new version and install it over this one. Beta gets each new version of Webforge first, before Stable, to try it out.",
    );
    expect(help(undefined)).toBe(
      "Beta gets each new version of Webforge first, before Stable, to try it out.",
    );
  });
});

describe("Settings › App › Updates (5.2)", () => {
  it("shows the channel the version follows until the person chooses one", () => {
    expect(updatesPart("0.9.0").part.form.initial).toEqual({ channel: "beta" });
    expect(updatesPart("1.0.0").part.form.initial).toEqual({ channel: "stable" });
  });

  it("keeps only a choice: Save with the channel as it was stores nothing", () => {
    const { part, preferences } = updatesPart("0.9.0");
    part.save({ channel: "beta" });
    expect(preferences.getState().preferences).not.toHaveProperty("updateChannel");

    part.save({ channel: "stable" });
    expect(preferences.getState().preferences.updateChannel).toBe("stable");
    // From then on, the choice is what Settings shows.
    expect(updatesPart("0.9.0", preferences).part.form.initial).toEqual({ channel: "stable" });
  });
});
