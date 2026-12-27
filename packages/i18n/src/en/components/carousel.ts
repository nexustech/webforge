/**
 * The carousel family (`catalogue/carousel.tsx`): the Carousel and its slides (2.10).
 */
export const carousel = {
  "element.carousel": "Carousel",
  "element.carouselSlide": "Slide",
  "category.media": "Images and media",
  "field.carouselLayout.images": "Images",
  "field.carouselLayout.testimonials": "Testimonials",
  "field.carouselLayout.logos": "Logos",
  // What screen readers call the carousel: "Testimonials", "Our work".
  "field.carouselLabel": "Name for screen readers",
  "field.slides": "Slides",
  "field.slideName": "Name",
  "field.carouselDots": "Dots",
  "field.carouselDots.help":
    "They show visitors where they are, and take them to a slide. On a full-width Carousel, dots under the slides can start off the bottom of the screen. See them in Preview.",
  "field.carouselDots.none": "Off",
  // One word each: a select has room for about 60 px of text in the Edit panel at its narrowest.
  "field.carouselDots.above": "Above",
  "field.carouselDots.under": "Under",
  "field.carouselChange": "Change by",
  "field.carouselChange.help":
    "How one slide gives way to the next. For visitors who prefer less motion, it changes at once. See it in Preview.",
  "field.carouselChange.slide": "Sliding",
  "field.carouselChange.fade": "Fading",
  "field.autoplayGroup": "Autoplay",
  "field.autoplay": "Play automatically",
  "field.autoplay.help":
    "Visitors can stop the slides, and they never move by themselves for visitors who prefer less motion.",
  "field.interval": "Next slide after",
  "field.interval.5": "5 seconds",
  "field.interval.7": "7 seconds",
  "field.interval.10": "10 seconds",
  // A carousel on an exported site, read by screen readers (2.10). "{n} of {total}": "2 of 5".
  "siteText.carousel": "carousel",
  "siteText.slide": "slide",
  "siteText.slideOf": "{n} of {total}",
  // Several slides in view at once (logos): "5 to 8 of 10".
  "siteText.slidesOf": "{from} to {to} of {total}",
  // The strip that holds the slides, which the keyboard scrolls.
  "siteText.slides": "Slides",
  // A dot that goes to a slide, or to several in view at once (logos), and what the dots are for.
  "siteText.goToSlide": "Slide {n} of {total}",
  "siteText.goToSlides": "Slides {from} to {to} of {total}",
  "siteText.chooseSlide": "Choose a slide",
  "siteText.previousSlide": "Previous slide",
  "siteText.nextSlide": "Next slide",
  "siteText.stopSlides": "Stop the slides",
  "siteText.startSlides": "Play the slides",
  "starter.carouselLabel": "Highlights",
  "starter.slideText": "Say what this slide shows.",
} as const;
