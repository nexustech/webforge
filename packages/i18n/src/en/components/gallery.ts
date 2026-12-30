/**
 * The gallery family (`catalogue/gallery.tsx`): the Gallery, its images and its lightbox (2.7a).
 */
export const gallery = {
  "section.gallery": "Gallery",
  "element.galleryImage": "Image",
  "category.galleries": "Galleries",
  "field.galleryLayout.grid": "Grid",
  "field.galleryLayout.masonry": "Natural shapes",
  "field.galleryLayout.featured": "First image large",
  // One row that scrolls sideways (#1667).
  "field.galleryLayout.row": "Row",
  // Its settings (#1531, CP-1).
  "field.galleryAcross": "Images across",
  "field.galleryAcross.help":
    "On a wide page. A phone shows two, and a tablet at most three, but four for First image large at four across. In Row, visitors scroll sideways to the rest.",
  "field.galleryGap": "Space between images",
  // A Gallery picture's Image link (#1531): it has no Open larger when clicked, as the Image has.
  "field.galleryImageLink.help":
    "Where a click on the image goes, in place of opening it larger. Not in a Blog's design, where it would be every post's.",
  "field.images": "Images",
  "starter.galleryTitle": "Our work",
  "starter.galleryText": "A look at what we do.",
  // A gallery's lightbox on an exported site (2.7a). "{n} of {total}": "3 of 8".
  "siteText.lightbox": "Image viewer",
  "siteText.imageOf": "{n} of {total}",
  "siteText.close": "Close",
  "siteText.previousImage": "Previous image",
  "siteText.nextImage": "Next image",
  // A gallery image's link, named for the image it opens larger: "Open larger: Our oven".
  "siteText.openLarger": "Open larger: {name}",
  // The name of an image with neither alt text nor a caption.
  "siteText.galleryImage": "image",
  // What a screen reader calls a Row of images when its Gallery has no title.
  "siteText.gallery": "Gallery",
} as const;
