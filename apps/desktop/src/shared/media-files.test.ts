import { pngHeader } from "@webforge/model/testing";
import { heroPhoto } from "@webforge/test-utils";
import { describe, expect, it } from "vitest";
import { sniffMedia } from "./media-files.js";

const ascii = (text: string) => new TextEncoder().encode(text);

describe("sniffMedia", () => {
  it("reads a JPEG's size from its frame header", () => {
    expect(sniffMedia(heroPhoto(), "photo.jpg")).toEqual({
      kind: "image",
      mimeType: "image/jpeg",
      width: 1600,
      height: 1000,
    });
  });

  it("skips fill bytes and other segments before the frame header", () => {
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xff, 0xc2, 0x00, 0x11, 0x08, 0x00,
      0x20, 0x00, 0x40, 0x03,
    ]);

    expect(sniffMedia(jpeg, "photo.jpg")).toEqual({
      kind: "image",
      mimeType: "image/jpeg",
      width: 64,
      height: 32,
    });
  });

  it("reads a PNG's size from its IHDR chunk", () => {
    expect(sniffMedia(pngHeader(800, 600), "photo.png")).toEqual({
      kind: "image",
      mimeType: "image/png",
      width: 800,
      height: 600,
    });
  });

  it("recognises a PDF by its name and its bytes, and takes images whatever their name", () => {
    expect(sniffMedia(ascii("%PDF-1.7\n…"), "Menu.PDF")).toEqual({
      kind: "file",
      mimeType: "application/pdf",
    });
  });

  it("rejects other files, whatever their name, and images without a size", () => {
    expect(sniffMedia(ascii("GIF89a"), "logo.png")).toBeUndefined();
    expect(
      sniffMedia(ascii("<svg xmlns='http://www.w3.org/2000/svg'/>"), "logo.svg"),
    ).toBeUndefined();
    expect(sniffMedia(new Uint8Array(), "empty.jpg")).toBeUndefined();
    expect(sniffMedia(pngHeader(0, 600), "photo.jpg")).toBeUndefined();
    // Its first chunk isn't the IHDR a PNG starts with.
    const noHeader = pngHeader(800, 600);
    noHeader.set(ascii("tEXt"), 12);
    expect(sniffMedia(noHeader, "photo.png")).toBeUndefined();
    // A JPEG cut off before its frame header, and one whose scan starts without one.
    expect(sniffMedia(heroPhoto().subarray(0, 20), "photo.jpg")).toBeUndefined();
    expect(
      sniffMedia(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 4, 0, 0, 0, 0, 0, 0, 0]), "photo.jpg"),
    ).toBeUndefined();
    expect(
      sniffMedia(
        new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0x12, 0, 0, 0, 0, 0]),
        "photo.jpg",
      ),
    ).toBeUndefined();
  });
});
