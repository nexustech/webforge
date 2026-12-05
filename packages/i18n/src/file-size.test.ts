import { describe, expect, it } from "vitest";
import { formatFileSize } from "./file-size.js";

describe("formatFileSize (#1732)", () => {
  it("writes kilobytes of 1,000 bytes, at least one", () => {
    expect(formatFileSize(0)).toBe("1 KB");
    expect(formatFileSize(400)).toBe("1 KB");
    expect(formatFileSize(820_000)).toBe("820 KB");
    expect(formatFileSize(999_499)).toBe("999 KB");
  });

  it("writes megabytes of 1,000,000 bytes from one, never 1000 KB", () => {
    expect(formatFileSize(999_500)).toBe("1 MB");
    expect(formatFileSize(1_000_000)).toBe("1 MB");
    expect(formatFileSize(1_400_000)).toBe("1.4 MB");
    expect(formatFileSize(1_450_000)).toBe("1.5 MB");
  });

  it("writes Media's limit as its message states it", () => {
    expect(formatFileSize(50_000_000)).toBe("50 MB");
  });

  it("writes gigabytes of 1,000,000,000 bytes from one, never 1,000 MB (#1775)", () => {
    // Just under: still megabytes.
    expect(formatFileSize(999_949_999)).toBe("999.9 MB");
    // What would round to 1,000 MB is a gigabyte.
    expect(formatFileSize(999_950_000)).toBe("1 GB");
    expect(formatFileSize(999_999_999)).toBe("1 GB");
    expect(formatFileSize(1_000_000_000)).toBe("1 GB");
    expect(formatFileSize(1_234_500_000)).toBe("1.2 GB");
  });

  it("writes numbers in the app's language, not the computer's", () => {
    expect(formatFileSize(1_234_500_000_000)).toBe("1,234.5 GB");
  });
});
