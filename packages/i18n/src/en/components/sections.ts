/**
 * The ready-made sections: Hero (`catalogue/hero.tsx`), Text, Text + Image and Call to action
 * (`sections.tsx`), and FAQ (`faq.tsx`).
 */
export const sections = {
  "element.faqItem": "Question",
  "section.hero": "Hero",
  "section.faq": "FAQ",
  "section.text": "Text",
  "section.textImage": "Text + Image",
  "section.callToAction": "Call to action",
  "category.heroes": "Heroes",
  "category.questions": "Questions and answers",
  "category.callToAction": "Calls to action",
  "field.heroLayout.split": "Image beside the text",
  "field.heroLayout.centred": "Centred, image below",
  "field.heroLayout.background": "Image behind the text",
  // How tall the Hero is (HH-4).
  "field.heroHeight": "Height",
  "field.heroHeight.help":
    "Whole screen fills the window, under the Header unless the Header is on the Hero. Content taller than that still shows whole.",
  "field.heroHeight.fit": "Fits its content",
  "field.heroHeight.tall": "Tall",
  "field.heroHeight.screen": "Whole screen",
  // How the Hero's image fits (#1587, #1588): the first two beside the text, the others behind it.
  "field.imageFit": "Image fit",
  "field.imageFit.help": "When the image is cropped to fit, its focal point stays in view.",
  "field.imageFit.own": "Its own shape",
  "field.imageFit.half": "Fills its half",
  "field.imageFit.edge": "Edge to edge",
  "field.imageFit.inset": "Inset",
  // Where the Hero's text sits on its picture (HH-6).
  // A second button beside the first, outlined (HH-5).
  "field.secondButtonLabel": "Second button text",
  "field.secondButtonLabel.help": "Shown, outlined, beside the first button once it has text.",
  "field.secondButtonLink": "Second button link",
  // Small lines round the Hero's text and buttons (#1585, #1586); the note is a Call to action's too.
  "field.eyebrow": "Line above the title",
  "field.eyebrow.help":
    "A few words on who you are or why to trust you, such as Family bakery since 1982.",
  "field.buttonNote": "Note under the buttons",
  "field.buttonNote.help": "One short line on what happens next, such as We reply within a day.",
  // What a Hero has under its text (#1637).
  "field.heroUnder": "Under the text",
  "field.heroUnder.help":
    "Email sign-up asks for an email address, sent to your newsletter service.",
  "field.heroUnder.buttons": "Buttons",
  "field.heroUnder.signup": "Email sign-up",
  "field.heroTextPlace": "Text on the image",
  "field.heroTextPlace.help":
    "Where the title, text and button sit on the image. At the bottom, the image's subject stays in view above them, most on a tall Hero.",
  "field.heroTextPlace.middle": "Middle",
  "field.heroTextPlace.bottom": "Bottom",
  // How wide the Hero's title and text are (#1631): not Content width's Narrow…Full.
  "field.heroTextWidth": "Text width",
  "field.heroTextWidth.help":
    "Narrow keeps long lines easy to read. Wide: as wide as the section's Content width, at most about as wide as Content width's Wide.",
  "field.heroTextWidth.narrow": "Narrow",
  "field.heroTextWidth.wide": "Wide",
  "field.heroLayout.minimal": "Text only",
  "field.textImageLayout.imageRight": "Image on the right",
  "field.textImageLayout.imageLeft": "Image on the left",
  "field.ctaLayout.banner": "Banner",
  "field.ctaLayout.split": "Button beside the text",
  "field.questions": "Questions",
  "field.faqLayout.accordion": "Questions that open",
  "field.faqLayout.columns": "Two columns",
  "field.faqLayout.open": "All answers shown",
  "field.question": "Question",
  "field.answer": "Answer",
  "starter.heroTitle": "Fresh ideas, made by hand",
  "starter.heroText": "Say in one sentence what makes your business special.",
  "starter.heroButton": "Get in touch",
  "starter.textTitle": "Our story",
  "starter.textBody": "Tell visitors who you are, what you do and why you do it.",
  "starter.textImageTitle": "What we do",
  // words: a real photograph the person will supply, not the app's Image
  "starter.textImageBody": "Describe what you offer, and add a photo that shows it.",
  "starter.ctaTitle": "Ready to visit?",
  "starter.ctaText": "Tell visitors the one thing you would like them to do next.",
  "starter.ctaButton": "Contact us",
  "starter.faqTitle": "Frequently asked questions",
  "starter.faqQuestion": "When are you open?",
  "starter.faqAnswer": "Add your opening hours here.",
  // A new FAQ's other sample questions (#1012), so it's edited rather than built.
  "starter.faqQuestion2": "Where can I find you?",
  "starter.faqAnswer2": "Add your address, and how to get there.",
  "starter.faqQuestion3": "How do I book?",
  "starter.faqAnswer3": "Say how people can book or order, and how far ahead.",
} as const;
