import { describe, expect, it } from "vitest";
import { headingSkips, imagesWithoutSrc } from "./markup.js";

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

describe("headingSkips", () => {
  it("names each heading more than one level under the one before it", () => {
    const html = [
      '<h1 class="x">What we serve</h1>',
      "<h3>Breakfast, <em>until 11:30</em></h3>",
      "<h2>Lunch</h2>",
      "<h3>Soup</h3>",
      "<H5>Small print</H5>",
      "<h2>Visit</h2>",
    ].join("");

    expect(headingSkips(html)).toEqual(["h1 → h3: Breakfast, until 11:30", "h3 → h5: Small print"]);
  });

  it("finds none where headings go down one level at a time, and back up any number", () => {
    expect(headingSkips("<h1>A</h1><h2>B</h2><h3>C</h3><h4>D</h4><h2>E</h2><h1>F</h1>")).toEqual(
      [],
    );
    // A page that starts below its h1 skips from none.
    expect(headingSkips("<header><h2>Menu</h2></header><h1>Home</h1>")).toEqual([
      "none → h2: Menu",
    ]);
  });
});
