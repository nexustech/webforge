import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SectionHeader, SectionIntro, SectionTitle } from "./typography.js";

/** What a section drew before #1997: its title and intro in a wrapper of `classes`, if any. */
const written = (classes?: string) =>
  renderToStaticMarkup(
    <div className={classes}>
      <SectionTitle>Our menu</SectionTitle>
      <SectionIntro className="mt-4">Baked each morning.</SectionIntro>
    </div>,
  );

describe("SectionHeader (#1997)", () => {
  it("draws the title and intro in a plain wrapper at the start, as the sections wrote it", () => {
    expect(
      renderToStaticMarkup(<SectionHeader title="Our menu" text="Baked each morning." />),
    ).toBe(written());
  });

  it("centres them, or centres them at a readable width", () => {
    expect(
      renderToStaticMarkup(
        <SectionHeader title="Our menu" text="Baked each morning." align="centre" />,
      ),
    ).toBe(written("text-center"));
    expect(
      renderToStaticMarkup(
        <SectionHeader title="Our menu" text="Baked each morning." align="narrow" />,
      ),
    ).toBe(written("mx-auto max-w-3xl text-center"));
  });

  it("draws them without a wrapper when bare, in its parent's", () => {
    expect(
      renderToStaticMarkup(<SectionHeader title="Our menu" text="Baked each morning." bare />),
    ).toBe(
      renderToStaticMarkup(
        <>
          <SectionTitle>Our menu</SectionTitle>
          <SectionIntro className="mt-4">Baked each morning.</SectionIntro>
        </>,
      ),
    );
  });

  it("still draws an empty intro for a section stored without its text, as the canvas does", () => {
    // A stored section's values aren't merged with its defaults in the export, so its `text` can
    // be missing whatever its type says.
    const stored: { readonly text?: string } = {};
    expect(renderToStaticMarkup(<SectionHeader title="Our menu" text={stored.text} />)).toBe(
      renderToStaticMarkup(
        <div>
          <SectionTitle>Our menu</SectionTitle>
          <SectionIntro className="mt-4">{undefined}</SectionIntro>
        </div>,
      ),
    );
  });
});
