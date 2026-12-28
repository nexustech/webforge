import { copyTheme, type SiteDoc, type ThemeTokens, themeTokensSchema } from "@webforge/model";
import {
  FONT_PAIRINGS,
  pairedFonts,
  switchedTheme,
  THEME_PRESETS,
  THEME_SETTINGS,
  themeContrast,
  themePreset,
} from "@webforge/themes";
import { describe, expect, it } from "vitest";
import { createCommandApi } from "./api.js";
import { app, type Setup, setup } from "./api.test-helper.js";
import { themeSettings } from "./theme-words.js";

const SKY = { id: "csky", name: "Sky", color: { l: 0.62, c: 0.14, h: 240 } };
const PACIFICO = { family: "Pacifico", fallback: "sans-serif" } as const;

const preset = (id: string): ThemeTokens => {
  const found = themePreset(id);
  if (found === undefined) throw new Error(`no ${id}`);
  return found;
};
const pairing = (id: string) => {
  const found = FONT_PAIRINGS.find((each) => each.id === id);
  if (found === undefined) throw new Error(`no ${id} pairing`);
  return found;
};
const doc = (s: Setup): SiteDoc => s.history.document.getState();
const theme = (s: Setup) => doc(s).theme;
const steps = (s: Setup) => s.history.entries().map((entry) => entry.label);

type Choices = {
  readonly theme?: string;
  readonly pairing?: string;
  readonly themes: readonly { id: string; name: string; about: string; scheme: string }[];
  readonly pairings: readonly {
    id: string;
    name: string;
    about: string;
    tokens: Record<string, unknown>;
  }[];
};
function choices(s: Setup): Choices {
  const answer = createCommandApi(s.host).query("themeChoices", {});
  if (answer.status !== "done") throw new Error(answer.message);
  return answer.data as Choices;
}

describe("switchTheme (#2109)", () => {
  it("asks, then switches as the person's own switch does, in one step that Undo takes back", async () => {
    const s = setup(true, (site) => {
      site.theme.ownColors = [SKY];
      site.theme.animations = "lively";
      site.theme.looks = { Button: { lookBackground: "own-csky" } };
    });
    const before = doc(s);
    const result = await createCommandApi(s.host).run("switchTheme", { theme: "bistro" }, app);

    // What the renderer's switch sets, by the one rule: its own tests hold it to the same.
    const expected = switchedTheme(before, preset("bistro"), () => false);
    expect(theme(s)).toEqual(expected);
    expect(theme(s)).toMatchObject({ ownColors: [SKY], animations: "lively", preset: "bistro" });
    expect(theme(s)).not.toHaveProperty("looks");
    expect(result).toMatchObject({
      status: "done",
      label: "AI (Claude): Changed theme to “Bistro”",
    });
    expect(s.confirm).toHaveBeenCalledTimes(1);
    expect(s.confirm.mock.calls[0]?.[0]).toMatchObject({
      action: "Allow Claude to Switch to the Theme “Bistro”?",
      description: "Its colours, fonts and styles replace the site's, on every page.",
      affectedPages: 3,
    });
    expect(steps(s)).toHaveLength(1);
    s.history.undo();
    expect(doc(s)).toEqual(before);
  });

  it("answers with the contrast it leaves, as setThemeTokens does", async () => {
    for (const { preset: id } of THEME_PRESETS.filter((each) => each.preset !== "light")) {
      const s = setup();
      const before = theme(s);
      const result = await createCommandApi(s.host).run("switchTheme", { theme: id }, app);
      if (result.status !== "done") throw new Error(result.message);
      expect(result.contrast, id).toEqual(themeContrast(before, theme(s)));
    }
  });

  it("changes nothing when the person says no, in Content mode, or for a theme it doesn't list", async () => {
    const no = setup(false);
    expect(
      await createCommandApi(no.host).run("switchTheme", { theme: "bistro" }, app),
    ).toMatchObject({ status: "declined" });
    expect(steps(no)).toEqual([]);

    const s = setup();
    const api = createCommandApi({ ...s.host, mode: () => "content" });
    expect(await api.run("switchTheme", { theme: "bistro" }, app)).toMatchObject({
      status: "refused",
    });
    const design = createCommandApi(s.host);
    for (const input of [
      { theme: "tartan" },
      { theme: "own:theme0000000001" },
      { theme: "bistro", pairing: "comic" },
      { pairing: "classic" },
    ]) {
      expect(await design.run("switchTheme", input, app)).toMatchObject({ status: "invalid" });
    }
    expect(s.confirm).not.toHaveBeenCalled();
    expect(steps(s)).toEqual([]);
  });

  it("is refused, asking nobody, when the site has that theme as it comes", async () => {
    const s = setup(true, (site) => {
      site.theme = { ...copyTheme(preset("bistro")), animations: "subtle", ownColors: [SKY] };
    });
    const api = createCommandApi(s.host);
    expect(await api.run("switchTheme", { theme: "bistro" }, app)).toMatchObject({
      status: "refused",
      message: expect.stringContaining('"Bistro" already'),
    });
    expect(s.confirm).not.toHaveBeenCalled();
    // With other fonts, or once its colours have been changed, there's something to switch.
    expect(await api.run("switchTheme", { theme: "bistro", pairing: "simple" }, app)).toMatchObject(
      { status: "done" },
    );
    expect(await api.run("switchTheme", { theme: "bistro" }, app)).toMatchObject({
      status: "done",
    });
  });

  it("ends with the fonts of switching and then choosing the pairing by hand, alone or in a plan", async () => {
    // The site's accent was chosen on its own: the case where the pairing's tokens, worked out for
    // the old theme, would leave the new one's accent beside another heading.
    const own = (site: SiteDoc) => {
      site.theme.fonts = { ...site.theme.fonts, accent: PACIFICO };
    };
    const byHand = pairedFonts(preset("bistro").fonts, pairing("elegant"));
    expect(byHand.accent.family).toBe(byHand.heading.family);

    const alone = setup(true, own);
    const input = { theme: "bistro", pairing: "elegant" };
    await createCommandApi(alone.host).run("switchTheme", input, app);
    expect(theme(alone).fonts).toEqual(byHand);
    expect(alone.confirm.mock.calls[0]?.[0].description).toBe(
      "Its colours, fonts and styles replace the site's, on every page. Its fonts become the font pairing “Elegant”.",
    );

    const planned = setup(true, own);
    const result = await createCommandApi(planned.host).run(
      "plan",
      {
        title: "A softer look",
        commands: [
          { name: "switchTheme", input },
          { name: "setThemeTokens", input: { tokens: { spacing: "roomy" } } },
        ],
      },
      app,
    );
    expect(result.status).toBe("done");
    expect(theme(planned).fonts).toEqual(byHand);
    expect(theme(planned)).toMatchObject({ preset: "bistro", spacing: "roomy" });
    expect(steps(planned)).toHaveLength(1);
    // One question, which names the theme.
    expect(planned.confirm).toHaveBeenCalledTimes(1);
    expect(planned.confirm.mock.calls[0]?.[0].description).toContain(
      "Switch to the Theme “Bistro”?",
    );
  });
});

describe("setThemeTokens' preset (#2109)", () => {
  it("refuses another theme's, in a change and a check, naming both ways on", async () => {
    const s = setup();
    const api = createCommandApi(s.host);
    // An app that copies another theme whole meets this.
    for (const tokens of [{ preset: "bistro" }, preset("bistro")]) {
      const refusal = {
        status: "refused",
        message: expect.stringMatching(/switchTheme.*leave preset out/),
      };
      expect(await api.run("setThemeTokens", { tokens }, app)).toMatchObject(refusal);
      expect(api.query("checkThemeTokens", { tokens })).toMatchObject(refusal);
    }
    expect(steps(s)).toEqual([]);

    // Its own sent back, or the rest without it, passes.
    const { preset: _preset, ...rest } = preset("bistro");
    expect(
      await api.run("setThemeTokens", { tokens: { preset: "light", spacing: "roomy" } }, app),
    ).toMatchObject({ status: "done" });
    expect(await api.run("setThemeTokens", { tokens: rest }, app)).toMatchObject({
      status: "done",
    });
  });
});

describe("themeChoices (#2109)", () => {
  it("gives every theme and pairing in the words the person sees, and which the site has", () => {
    const s = setup();
    const { themes, pairings, ...now } = choices(s);
    expect(now).toEqual({ theme: "light", pairing: "simple" });
    expect(themes.map(({ id }) => id)).toEqual(THEME_PRESETS.map((each) => each.preset));
    expect(pairings.map(({ id }) => id)).toEqual(FONT_PAIRINGS.map(({ id }) => id));
    expect(themes.find(({ id }) => id === "bistro")).toEqual({
      id: "bistro",
      name: "Bistro",
      about: "Warm and earthy, for cafés, restaurants, pubs and bakeries",
      scheme: "light",
    });
    for (const { id, name, about } of [...themes, ...pairings]) {
      expect(name, id).not.toBe(id);
      expect(about, id).not.toBe("");
    }
  });

  it("says neither for the person's own theme with fonts of their own, and never its name", () => {
    const s = setup(true, (site) => {
      site.theme = {
        ...site.theme,
        own: { id: "theme0000000001" as NonNullable<ThemeTokens["own"]>["id"], name: "Rosa's" },
        fonts: { ...site.theme.fonts, heading: PACIFICO },
      };
    });
    const answer = choices(s);
    expect(answer).not.toHaveProperty("theme");
    expect(answer).not.toHaveProperty("pairing");
    expect(JSON.stringify(answer)).not.toContain("Rosa");
  });

  it("gives tokens that set a pairing as the person's own choice of it does", async () => {
    for (const accent of [undefined, PACIFICO]) {
      for (const { id } of FONT_PAIRINGS.filter((each) => each.id !== "simple")) {
        const s = setup(true, (site) => {
          if (accent !== undefined) site.theme.fonts = { ...site.theme.fonts, accent };
        });
        const expected = pairedFonts(theme(s).fonts, pairing(id));
        const tokens = choices(s).pairings.find((each) => each.id === id)?.tokens;
        const result = await createCommandApi(s.host).run("setThemeTokens", { tokens }, app);
        expect(result.status, id).toBe("done");
        expect(theme(s).fonts, id).toEqual(expected);
      }
    }
  });

  it("stays short enough for a small model", () => {
    expect(JSON.stringify(choices(setup())).length).toBeLessThan(7000);
  });
});

describe("themeSettings (#2113)", () => {
  const told = themeSettings();
  const wordsOf = (table: Readonly<Record<string, string>>, key: string) => table[key];
  const colours = told["colors.<role>, inverse.<role>"];
  const fonts = told["fonts.<role>"];
  const text = told["typeScale.<style>.<part>"];

  /** What an AI is told of the token at `path`: its words, and the values it may have. */
  function toldOf(path: string): { about?: string | undefined; values?: readonly unknown[] } {
    const [group = "", member = "", part = ""] = path.split(".");
    if (group === "colors" || group === "inverse") return { about: wordsOf(colours.roles, member) };
    if (group === "fonts") return { about: wordsOf(fonts.roles, member) };
    if (group !== "typeScale") return told.settings[path] ?? {};
    const partTold = text.parts[part];
    return {
      about: wordsOf(text.styles, member) && partTold?.about,
      values: partTold?.values ?? [],
    };
  }

  it("describes every path a setting covers, so a new setting needs its words", () => {
    const undescribed = THEME_SETTINGS.flatMap((setting) => setting.covers).filter((path) => {
      const { about } = toldOf(path);
      return about === undefined || about === "" || about === path;
    });
    expect(undescribed).toEqual([]);
  });

  it("describes every key of the theme but the name of the person's own", () => {
    const described = Object.keys(told.settings).map((path) => path.split(".")[0] ?? "");
    const families = ["colors", "inverse", "fonts", "typeScale"];
    const keys = Object.keys(themeTokensSchema.shape).filter((key) => key !== "own");
    expect(keys.filter((key) => !described.includes(key) && !families.includes(key))).toEqual([]);
    expect(told.settings["scheme"]?.values).toEqual(["light", "dark"]);
  });

  it("lists only values setThemeTokens takes, and all of them", () => {
    const s = setup();
    const api = createCommandApi(s.host);
    let tried = 0;
    for (const setting of THEME_SETTINGS) {
      if (setting.kind !== "choice" && setting.kind !== "toggle" && setting.kind !== "textStep") {
        continue;
      }
      const path = setting.covers[0] ?? "";
      const { values = [] } = toldOf(path);
      expect(values, path).toEqual(setting.kind === "toggle" ? [false, true] : setting.values);
      for (const value of values) {
        const tokens = path
          .split(".")
          .reduceRight<unknown>((inner, key) => ({ [key]: inner }), value);
        expect(api.query("checkThemeTokens", { tokens }).status, `${path} ${value}`).toBe("done");
        tried += 1;
      }
    }
    expect(tried).toBeGreaterThan(100);
  });

  it("answers the query with it, short enough for a small model", () => {
    const answer = createCommandApi(setup().host).query("themeSettings", {});
    expect(answer).toEqual({ status: "done", data: told });
    expect(JSON.stringify(told).length).toBeLessThan(5500);
  });
});
