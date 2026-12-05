import { describe, expect, it } from "vitest";
import { imagesWithoutSrc } from "./markup.js";

describe("imagesWithoutSrc", () => {
  it("finds each <img> without a src, and none with one", () => {
    const html = [
      '<img src="a.jpg" alt="">',
      '<img alt="" data-wf-lightbox-image="">',
      '<IMG\nclass="x" srcset="b.jpg 640w">',
      '<img data-src="c.jpg"/>',
      "<image-row></image-row>",
    ].join("");

    expect(imagesWithoutSrc(html)).toEqual([
      '<img alt="" data-wf-lightbox-image="">',
      '<IMG\nclass="x" srcset="b.jpg 640w">',
      '<img data-src="c.jpg"/>',
    ]);
    expect(imagesWithoutSrc('<p>No images</p><img\tsrc="d.png">')).toEqual([]);
  });
});
