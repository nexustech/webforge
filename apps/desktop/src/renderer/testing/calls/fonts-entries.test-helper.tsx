import { render } from "@testing-library/react";
import { t } from "@webforge/i18n";
import { useState } from "react";
import { FontField } from "../../fields/font/FontField.js";
import { fakePreloadApi } from "../preload.js";
import { button, type CallEntry, click, option, settle } from "./call-judge.test-helper.js";

// The fonts' calls (#3162), from the font picker of the Theme tab.

const LORA = { id: "lora", family: "Lora", category: "serif", variable: true } as const;
const LORA_REF = { family: "Lora", fallback: "serif" } as const;

/** A theme's font, which the picker changes. */
function Headings({ fonts }: { readonly fonts: Parameters<typeof FontField>[0]["fonts"] }) {
  const [font, setFont] = useState<unknown>({ family: "Inter", fallback: "sans-serif" });
  return (
    <>
      <span id="headings">{t("theme.fonts.heading")}</span>
      <FontField
        id="font"
        labelId="headings"
        field={{ kind: "font", label: t("theme.fonts.heading") }}
        value={font}
        onChange={setFont}
        onCommit={() => undefined}
        fonts={fonts}
      />
      <output>{JSON.stringify(font)}</output>
    </>
  );
}

const draw: CallEntry["draw"] = (give) => {
  const { fonts } = fakePreloadApi({
    fonts: {
      list: async () => [],
      browse: async () => ({ status: "listed", fonts: [{ ...LORA, installed: false }] }),
      download: async () => ({
        status: "downloaded",
        font: { ...LORA, ...LORA_REF, source: "downloaded" },
      }),
    },
  });
  give(fonts);
  const get = () => fonts;
  render(<Headings fonts={get} />);
  return { site: () => document.querySelector("output")?.textContent };
};

// pieces: the field's label, then the font it has, as a button of both is named
const field = () => button(`${t("theme.fonts.heading")} Inter`);

const picking = async () => {
  await click(field());
  await settle();
};

export const fontsEntries = {
  list: [
    {
      name: "A font in the Theme tab, as its picker opens",
      draw,
      press: field,
      excused: [
        {
          when: "pressed twice",
          what: "main is asked 3 times",
          why: "The field reads them as it shows, and the picker each time it opens",
        },
      ],
    },
  ],
  browse: [
    {
      name: "Browse All Fonts, in the font picker",
      draw,
      before: picking,
      press: () => button(t("fonts.browse")),
      reasons: ["offline"],
      long: { noStop: "Main gives up after 30 seconds; the picker works, and closes, meanwhile" },
    },
  ],
  download: [
    {
      name: "Choose, on a font to download",
      draw,
      before: async () => {
        await picking();
        await click(button(t("fonts.browse")));
        await settle();
        await click(option("Lora"));
      },
      press: () => button(t("ui.picker.choose")),
      reasons: ["offline", "not-allowed", "damaged"],
      long: { noStop: "Main gives up on a file after 30 seconds; the editor works meanwhile" },
      excused: [
        "fails",
        "answers failed",
        "answers failed: offline",
        "answers failed: not-allowed",
        "answers failed: damaged",
      ].map((when) => ({
        when,
        what: "what was typed is gone: Sample text",
        why: "Words to try fonts in, which go with the picker as it closes on any choice",
      })),
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
