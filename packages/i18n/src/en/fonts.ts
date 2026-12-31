/** The font catalogue (2.2): its categories and pairings, as the Theme panel's font picker shows them (stream B). */
export const fonts = {
  // Fontsource's categories, for the picker's category list (UX-15).
  "fonts.category.sans-serif": "Sans serif",
  "fonts.category.serif": "Serif",
  "fonts.category.display": "Display",
  "fonts.category.handwriting": "Handwriting",
  "fonts.category.monospace": "Monospace",
  // The tested pairings of a heading font and a body font (F-DS-2), by their ids in the catalogue.
  "fonts.pairing.simple": "Simple",
  "fonts.pairing.classic": "Classic",
  "fonts.pairing.modern": "Modern",
  "fonts.pairing.friendly": "Friendly",
  "fonts.pairing.elegant": "Elegant",
  "fonts.pairing.editorial": "Editorial",
  "fonts.pairing.bold": "Bold",
  "fonts.pairing.warm": "Warm",
  "fonts.pairing.crisp": "Crisp",
  "fonts.pairing.bookish": "Bookish",
  "fonts.pairing.technical": "Technical",
  "fonts.pairing.playful": "Playful",
  "fonts.pairing.handmade": "Handmade",
  "fonts.pairing.strong": "Strong",
  "fonts.pairing.luxury": "Luxury",
  "fonts.pairing.electric": "Electric",
  // What each is like and who it suits, as the themes' words are (`theme.preset.<name>.about`, #2109).
  "fonts.pairing.simple.about": "Plain and clear, for any business",
  "fonts.pairing.classic.about": "Graceful, traditional headings, for restaurants and bakeries",
  "fonts.pairing.modern.about": "Wide, even headings, for salons and studios",
  "fonts.pairing.friendly.about": "Soft, rounded headings, for children's activities and clubs",
  "fonts.pairing.elegant.about": "Fine, old-style headings, for weddings and florists",
  "fonts.pairing.editorial.about": "Soft headings with character, for guesthouses and blogs",
  "fonts.pairing.bold.about": "Tall, narrow capitals, for trades and gyms",
  "fonts.pairing.warm.about": "Gentle, bookish headings, for coaches and small practices",
  "fonts.pairing.crisp.about": "Neat and up to date, for designers and CVs",
  "fonts.pairing.bookish.about": "Like a printed book, for authors and tutors",
  "fonts.pairing.technical.about": "Precise and a little unusual, for photographers and tech firms",
  "fonts.pairing.playful.about": "Flowing, brush-like headings, for treats and parties",
  "fonts.pairing.handmade.about": "Handwritten headings, for makers and market stalls",
  "fonts.pairing.strong.about": "Narrow, sturdy headings, for clubs and local news",
  "fonts.pairing.luxury.about": "Heavy, high-fashion headings, for boutiques and jewellers",
  "fonts.pairing.electric.about": "Wide, futuristic headings, for repair shops and games cafés",
  // A theme font's field and the font picker (2.3a, UX-15).
  "fonts.choose": "Choose a Font…",
  // Why Choose a Font is off while the one chosen downloads (#2187).
  "fonts.choose.downloading": "Downloading the font: wait for it to finish.",
  "fonts.change": "{name}",
  "fonts.picker.title": "Choose a Font",
  "fonts.picker.description": "Double-click a font, or press Enter, to use it.",
  "fonts.picker.none": "No font matches.",
  "fonts.picker.listFailed":
    "The fonts you've downloaded couldn't be listed. Close this and open it again.",
  "fonts.picker.tile": "Aa",
  "fonts.picker.sampleLabel": "Sample text",
  "fonts.picker.sample": "The quick brown fox jumps over the lazy dog",
  // Fonts to download (2.3c, S4, P8): Fontsource is reached only when the person asks.
  "fonts.category.toDownload": "To download",
  "fonts.browse": "Browse All Fonts",
  "fonts.browse.loading": "Listing the fonts there are to download…",
  "fonts.browse.listed.one": "1 more font to download, under To download.",
  "fonts.browse.listed.other": "{count} more fonts to download, under To download.",
  "fonts.browse.offline":
    "You're offline, so the fonts to download can't be listed now. Connect to the internet, then try again.",
  "fonts.browse.failed": "The fonts to download couldn't be listed. Try again later.",
  "fonts.picker.notDownloaded":
    "Downloads when you choose it, then works offline. It can't be previewed until then.",
  "fonts.download.progress": "Downloading “{name}”…",
  "fonts.download.offline":
    "You're offline, so “{name}” can't be downloaded. Nothing changed. Connect to the internet, then try again.",
  "fonts.download.notAllowed":
    "Its licence doesn't allow “{name}” in your sites: choose another font.",
  "fonts.download.damaged": "“{name}” didn't download properly. Try again. Nothing changed.",
  "fonts.download.unknown": "“{name}” couldn't be downloaded. Nothing changed. Try again later.",
} as const;
