import { describe, expect, it } from "vitest";
import { z } from "zod";
import { overLimit, refusedForCapOnly, sampleOf } from "./contract-kit.test-helper.js";

// The IPC contracts' test kit (#991): what it makes each schema accept, and that it finds the
// limits a request is checked against.

describe("the IPC contracts' test kit", () => {
  it("makes a value each kind of schema accepts", () => {
    const schema = z.strictObject({
      id: z.uuid(),
      name: z.string().trim().min(1).max(40),
      count: z.int().min(3).max(9),
      kind: z.enum(["page", "post"]),
      tags: z.array(z.string()).max(5),
      maybe: z.string().optional(),
      either: z.union([z.literal("a"), z.null()]),
      hash: z.string().regex(/^[0-9a-f]{64}$/),
      file: z.custom<Uint8Array>((value) => value instanceof Uint8Array),
    });

    const sample = sampleOf(schema);

    expect(sample.ok).toBe(true);
    expect(sample.ok && sample.value).toMatchObject({ count: 3, kind: "page", either: "a" });
  });

  it("says where it can't make one", () => {
    const sample = sampleOf(z.strictObject({ code: z.string().regex(/^XYZ-\d{9}$/) }));

    expect(sample).toEqual({ ok: false, where: ".code (string)" });
  });

  it("puts the first string or list it finds over its limit", () => {
    const request = z.tuple([z.uuid(), z.strictObject({ name: z.string().max(3) })]);
    const sample = sampleOf(request);
    if (!sample.ok) throw new Error("no sample");

    const over = overLimit(request, sample.value);

    expect(over).toMatchObject({
      ok: true,
      value: [expect.any(String), { name: expect.stringMatching(/^.{4}$/) }],
    });
    expect(request.safeParse(over?.ok && over.value).success).toBe(false);
    expect(overLimit(z.tuple([z.uuid()]), ["00000000-0000-4000-8000-000000000001"])).toBe(
      undefined,
    );
  });

  // #2333: a string of all `a`s is refused for its format, cap or no cap, so it showed nothing.
  describe("keeps a string to its format, so only its cap refuses it (#2333)", () => {
    /** Whether the kit's value over the cap is refused, by `capped`, and by it without its cap. */
    const refusals = (capped: z.ZodType, uncapped: z.ZodType) => {
      const request = z.tuple([capped]);
      const sample = sampleOf(request);
      if (!sample.ok) throw new Error(sample.where);
      const over = overLimit(request, sample.value);
      if (over?.ok !== true) throw new Error("nothing over its cap");
      const parsed = request.safeParse(over.value);
      return {
        capped: !parsed.success && refusedForCapOnly(parsed.error.issues),
        uncapped: !z.tuple([uncapped]).safeParse(over.value).success,
      };
    };

    it.each([
      ["an address", z.url({ protocol: /^https$/ }).max(40), z.url({ protocol: /^https$/ })],
      ["an email address", z.email().max(40), z.email()],
      [
        "a pattern",
        z
          .string()
          .regex(/^[0-9]+$/)
          .max(40),
        z.string().regex(/^[0-9]+$/),
      ],
    ])("%s: refused with its cap, for that alone, and taken without it", (_, capped, uncapped) => {
      expect(refusals(capped, uncapped)).toEqual({ capped: true, uncapped: false });
    });

    it("takes a union's refusal by the option the value was over the cap of", () => {
      const option = z.url().max(30);
      const union = z.union([option, z.string().regex(/^x+$/)]);

      expect(refusals(union, z.union([z.url(), z.string().regex(/^x+$/)]))).toEqual({
        capped: true,
        uncapped: false,
      });
    });

    it("says where a string can't go over its cap and keep its format", () => {
      const request = z.tuple([
        z.strictObject({
          colour: z
            .string()
            .regex(/^#[0-9a-f]{6}$/)
            .max(7),
        }),
      ]);
      const sample = sampleOf(request);
      if (!sample.ok) throw new Error(sample.where);

      expect(overLimit(request, sample.value)).toEqual({
        ok: false,
        where: "[0].colour (string of at most 7)",
      });
    });

    it("doesn't take a refusal for a format as one for a cap", () => {
      const address = z.url().max(10);

      expect(refusedForCapOnly(address.safeParse("a".repeat(11)).error?.issues ?? [])).toBe(false);
      expect(
        refusedForCapOnly(address.safeParse(`https://a.io/${"a".repeat(9)}`).error?.issues ?? []),
      ).toBe(true);
    });

    it("doesn't take a union refused by every option for its format as refused for a cap", () => {
      const union = z.union([z.url().max(30), z.string().regex(/^x+$/)]);
      const nested = z.tuple([z.strictObject({ u: union })]);
      const tooLong = "a".repeat(31);

      expect(refusedForCapOnly(union.safeParse(tooLong).error?.issues ?? [])).toBe(false);
      // Refused at [0, "u"], as a call's argument is.
      expect(refusedForCapOnly(nested.safeParse([{ u: tooLong }]).error?.issues ?? [])).toBe(false);
    });
  });
});
