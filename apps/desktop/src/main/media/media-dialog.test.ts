import { describe, expect, it } from "vitest";
import { mediaDialogOptions } from "./media-dialog.js";

const PICTURES = ["jpg", "jpeg", "png", "webp", "heic", "heif", "hif"];

describe("mediaDialogOptions", () => {
  const listed = (kind: "any" | "image" | "file") =>
    mediaDialogOptions({ files: "several", kind }).filters?.[0]?.extensions ?? [];

  it("lists HEIC photos with the images, so Media can say what to do with one (#2964)", () => {
    expect(listed("image")).toEqual(PICTURES);
    expect(listed("any")).toEqual([...PICTURES, ...listed("file")]);
  });

  it("lists documents alone where only one can go", () => {
    expect(listed("file")).toContain("pdf");
    expect(listed("file").filter((each) => PICTURES.includes(each))).toEqual([]);
  });

  it("lets one be chosen to replace a file, and several to add", () => {
    expect(mediaDialogOptions({ files: "one", kind: "image" })).toMatchObject({
      title: "Choose a Replacement",
      properties: ["openFile"],
    });
    expect(mediaDialogOptions({ files: "several", kind: "image" })).toMatchObject({
      title: "Add Images",
      properties: ["openFile", "multiSelections"],
    });
  });
});
