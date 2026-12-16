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

  it("draws the title alone for a section without an intro", () => {
    expect(renderToStaticMarkup(<SectionHeader title="What people say" align="centre" />)).toBe(
      renderToStaticMarkup(
        <div className="text-center">
          <SectionTitle>What people say</SectionTitle>
        </div>,
      ),
    );
  });
});
