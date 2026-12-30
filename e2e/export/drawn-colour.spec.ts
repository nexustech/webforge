import { colourReader } from "../drawn-colour.js";
import { expect, test } from "./test.js";

// The reader every test of a drawn colour uses (#3088), in each browser: a mistake in it would make
// all of them agree on a wrong colour.

/** Within 2: browsers round the same colour differently. */
const near = (channel: number) => ({
  asymmetricMatch: (seen: unknown) => typeof seen === "number" && Math.abs(seen - channel) <= 2,
  toString: () => `within 2 of ${channel}`,
});

test("reads a colour as the browser draws it, in any space, with how solid it is", async ({
  page,
}) => {
  const reader = await colourReader(page);
  const drawn = (colour: string) =>
    page.evaluate(({ read, each }) => read(each), { read: reader, each: colour });

  expect(await drawn("oklch(0.6 0.2 30)")).toEqual([near(222), near(62), near(45), 255]);
  expect(await drawn("rgb(255 0 0 / 0.5)")).toEqual([255, 0, 0, near(128)]);
  expect(await drawn("transparent")).toEqual([0, 0, 0, 0]);
  // What a colour it can't read would look like, when it's really meant.
  expect(await drawn("black")).toEqual([0, 0, 0, 255]);
  expect(await drawn("white")).toEqual([255, 255, 255, 255]);
});

for (const wrong of ["nonsense", "", "var(--color-primary)", "currentcolor"]) {
  test(`fails on "${wrong}", which no canvas can read, and never gives black or the colour before`, async ({
    page,
  }) => {
    const reader = await colourReader(page);
    const drawn = page.evaluate(
      ({ read, each }) => {
        read("lime");
        return read(each);
      },
      { read: reader, each: wrong },
    );
    await expect(drawn).rejects.toThrow(`Not a colour: "${wrong}"`);
  });
}
