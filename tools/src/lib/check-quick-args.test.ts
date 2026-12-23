import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { argsOf, checkedArgs, exceptFolder } from "./check-quick-args.js";

describe("argsOf (#2366)", () => {
  it("reads the changed files and each --except folder, in any order", () => {
    expect(argsOf(["--except", "tools/", "a.ts", "--except", "e2e", "b.ts"])).toEqual({
      files: ["a.ts", "b.ts"],
      except: ["tools/", "e2e"],
      staticChecked: false,
    });
    expect(argsOf([])).toEqual({ files: [], except: [], staticChecked: false });
  });

  it("reads --static-checked anywhere, never as a file (#2722)", () => {
    expect(argsOf(["--static-checked", "--except", "tools/", "a.ts"])).toEqual({
      files: ["a.ts"],
      except: ["tools/"],
      staticChecked: true,
    });
  });

  it("refuses --except without its folder", () => {
    expect(() => argsOf(["a.ts", "--except"])).toThrow("--except needs a folder");
    expect(() => argsOf(["--except", "--except", "x"])).toThrow("--except needs a folder");
  });
});

describe("exceptFolder (#2366)", () => {
  const root = resolve("/repo");

  it.each(["tools", "tools/", "./tools", "tools\\", ".\\tools\\"])(
    "reads %s as tools/",
    (folder) => {
      expect(exceptFolder(root, folder)).toBe("tools/");
    },
  );

  it("keeps a folder inside one", () => {
    expect(exceptFolder(root, "apps/desktop")).toBe("apps/desktop/");
  });

  it.each(["..", "../other", ".", ""])(
    "refuses %s, outside the repository or all of it",
    (folder) => {
      expect(() => exceptFolder(root, folder)).toThrow(
        "--except takes a folder inside the repository",
      );
    },
  );
});

describe("checkedArgs (#2722)", () => {
  const root = resolve("/repo");

  it("reads the command line, refusing what the quick check would", () => {
    expect(checkedArgs(root, ["--except", "tools", "a.ts"])).toEqual({
      files: ["a.ts"],
      except: ["tools"],
      staticChecked: false,
    });
    expect(() => checkedArgs(root, ["--except", "../other"])).toThrow(
      "--except takes a folder inside the repository, not ../other",
    );
    expect(() => checkedArgs(root, ["--except"])).toThrow("--except needs a folder");
  });
});
