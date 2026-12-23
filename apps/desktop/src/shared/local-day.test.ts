import { afterEach, describe, expect, it, vi } from "vitest";
import { localDay } from "./local-day.js";

describe("localDay", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is today on this computer, as the format writes a day", () => {
    expect(localDay(new Date(2026, 9, 28, 23, 59))).toBe("2026-10-28");
    expect(localDay(new Date(2027, 0, 5))).toBe("2027-01-05");
  });

  it("turns at local midnight, not at UTC's", () => {
    // Auckland is 13 hours ahead in October, so both instants fall on 28 October in UTC.
    vi.stubEnv("TZ", "Pacific/Auckland");
    expect(localDay(new Date("2026-10-28T10:59:59Z"))).toBe("2026-10-28");
    expect(localDay(new Date("2026-10-28T11:00:00Z"))).toBe("2026-10-29");
  });
});
