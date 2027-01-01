/** New Site (2.14a, F-SITE-1): the templates, their business types, and the themes to start in. */
export const templates = {
  // The note that opens the Privacy, Terms and Cookies pages Add Page writes (#855, #866): an
  // instruction to the owner, which Site Check finds if it's left in.
  "legalPage.note":
    "This page is a starting point, not legal advice. Check that each part matches how your business works, change what doesn't, then delete this paragraph.",
  // The privacy page *Add Page › Privacy Page* adds (#855): a start for the owner to check, in
  // their voice to visitors.
  "privacyPage.title": "Privacy",
  "privacyPage.description": "How this site uses the details you give it, and your rights.",
  "privacyPage.whoTitle": "Who we are",
  "privacyPage.who": "This website is run by {business}.",
  "privacyPage.collectsTitle": "What we collect",
  "privacyPage.collectsMessages":
    "When you send us a message through this site, we receive what you write, with the name, email address and phone number you give us.",
  "privacyPage.collectsSignups":
    "When you sign up for our newsletter, we keep the email address and name you give us, to send it to you.",
  "privacyPage.collectsVisitsConsent":
    "If you agree when this site asks, Google Analytics counts your visit, so we can see which pages people read. It doesn't tell us who you are.",
  "privacyPage.collectsVisitsCookieless":
    "Google Analytics counts visits to this site, without cookies, so we can see which pages people read. It doesn't tell us who you are.",
  "privacyPage.collectsNothing": "This site doesn't ask for your details or count your visits.",
  "privacyPage.whyTitle": "Why we collect it",
  "privacyPage.whyDetails":
    "We use the details you give us only to reply to you and to send you what you asked for.",
  "privacyPage.whyVisits":
    "We use visit counts only to make this site better. Google handles them for us.",
  "privacyPage.whyNotSold": "We don't sell your details or use them for advertising.",
  "privacyPage.keepTitle": "How long we keep it",
  "privacyPage.keepMessages":
    "We keep your messages for as long as we need them to help you, then delete them.",
  "privacyPage.keepSignups": "We keep your newsletter sign-up until you unsubscribe.",
  "privacyPage.keepVisits":
    "Google Analytics keeps visit counts for as long as our account is set to keep them.",
  "privacyPage.rightsTitle": "Your rights",
  "privacyPage.rights":
    "You can ask us what details we hold about you, and ask us to correct them or delete them.",
  "privacyPage.contactTitle": "Contact us",
  "privacyPage.contactEmail": "To ask about your details, email us at {email}.",
  "privacyPage.contactNoEmail":
    "To ask about your details, contact us using the details on this site.",
  // The terms page *Add Page › Terms Page* adds (#866): a start for the owner to check.
  "termsPage.title": "Terms",
  "termsPage.description": "The terms for using this site and for booking or buying from us.",
  "termsPage.whoTitle": "Who we are",
  "termsPage.who": "This website is run by {business}.",
  "termsPage.address": "Our address is {address}.",
  "termsPage.useTitle": "Using this site",
  "termsPage.use":
    "The information on this site is for general guidance. We keep it as accurate and up to date as we can, but it can change without notice.",
  // words: the business's own photographs, in its site's terms
  "termsPage.useCopy":
    "The words and photos on this site are ours or used with permission. Please don't copy them without asking us first.",
  "termsPage.pricesTitle": "Prices and bookings",
  "termsPage.prices":
    "Prices on this site are a guide and can change. We confirm the price, and any terms that apply, before you book or buy.",
  "termsPage.linksTitle": "Links to other sites",
  "termsPage.links":
    "Where this site links to other websites, we don't control them and aren't responsible for what they say.",
  "termsPage.changesTitle": "Changes to these terms",
  "termsPage.changes":
    "We may update these terms from time to time. The version on this page is the one that applies.",
  "termsPage.contactTitle": "Contact us",
  "termsPage.contactEmail": "If you have a question about these terms, email us at {email}.",
  "termsPage.contactPhone": "If you have a question about these terms, call us on {phone}.",
  "termsPage.contactOther":
    "If you have a question about these terms, contact us using the details on this site.",
  // The cookie policy *Add Page › Cookie Policy Page* adds while Google Analytics is on (#866).
  "cookiePage.title": "Cookies",
  "cookiePage.description": "The cookies this site uses, and how to change your choice.",
  "cookiePage.whatTitle": "What cookies are",
  "cookiePage.what":
    "Cookies are small files a website keeps in your browser, so it can recognise your browser when you come back.",
  "cookiePage.oursTitle": "The cookies this site uses",
  "cookiePage.analyticsConsent":
    "If you agree when this site asks, Google Analytics sets cookies named _ga and _ga_ followed by a code, so we can count visits and see which pages people read. They last up to two years. If you don't agree, it sets none.",
  "cookiePage.analyticsCookieless":
    "Google Analytics counts visits to this site without cookies. This site doesn't set any cookies of its own.",
  "cookiePage.none": "This site doesn't set any cookies.",
  "cookiePage.choiceKept":
    "Your browser remembers your choice, so this site doesn't ask on every page. It isn't sent to us.",
  "cookiePage.embedsTitle": "Videos and maps",
  "cookiePage.embedsConsent":
    "Videos and maps from other sites, such as YouTube, Vimeo and Google Maps, load only when you click them, or when you choose {acceptAll} when this site asks. Those sites may then set their own cookies.",
  "cookiePage.embedsClick":
    "Videos and maps from other sites, such as YouTube, Vimeo and Google Maps, load only when you click them. Those sites may then set their own cookies.",
  "cookiePage.changeTitle": "Changing your choice",
  "cookiePage.changeSettings": "To change your choice, click {settings} at the bottom of any page.",
  "cookiePage.changeBrowser": "You can also see and delete cookies in your browser's settings.",
  "cookiePage.contactTitle": "Contact us",
  "cookiePage.contactEmail": "If you have a question about cookies, email us at {email}.",
  "cookiePage.contactOther":
    "If you have a question about cookies, contact us using the details on this site.",
  // The New Site dialog (LF-11).
  "newSite.title": "New Site",
  "newSite.description":
    "Name your site, choose a theme, and start from scratch or from a template.",
  "newSite.name": "Site name",
  "newSite.theme": "Theme",
  "newSite.blankHeading": "Start from scratch",
  "newSite.blank": "Blank site",
  "newSite.blankDescription": "Home, About and Contact pages, ready for your words",
  "newSite.templatesHeading": "Templates",
  "newSite.categories": "Business type",
  "newSite.category.all": "All",
  "newSite.sort": "Sort",
  "newSite.sort.name": "Name",
  "newSite.sort.category": "Business type",
  // A template's size: plural("newSite.pages", n).
  "newSite.pages.one": "{count} page",
  "newSite.pages.other": "{count} pages",
  "newSite.details": "Details",
  "newSite.detailsOf": "Details of “{name}”",
  "newSite.useTemplate": "Use This Template",
  "newSite.create": "Create",
  // Why Create is off, while the site has no name (#1451).
  "newSite.create.noName": "No name yet: type the site's name first.",
  // While main makes the site (#3162): beside the buttons.
  "newSite.making": "Making your site…",
  // Why each button is off meanwhile; the last two are beside them too.
  "newSite.making.wait": "Your site is being made: wait for it to finish.",
  "newSite.making.save":
    "The Save window is open: choose where to save your site there. It may be behind this window.",
  "newSite.making.unsaved":
    "Your open site has unsaved changes: answer the question about them. It may be behind this window.",
  "newSite.cancel": "Cancel",
  "newSite.noTemplates": "No templates of this type yet. Choose another type.",
  // In New Site and Start a Site, where only a blank site can be chosen (#3138).
  "newSite.templatesFailed":
    "The templates couldn't be listed. Close this and open it again, or start with a blank site.",
  // The quick start (QS-1, 3.11b): four steps, each optional, then the site.
  "quickStart.title": "Start a Site",
  "quickStart.description":
    "A few questions, each one optional. You can change every answer later.",
  "quickStart.steps": "Steps",
  "quickStart.step.business": "Your business",
  "quickStart.step.look": "A look",
  "quickStart.step.pages": "Pages",
  "quickStart.step.details": "Colours and details",
  "quickStart.stepOf": "Step {step} of {total}",
  "quickStart.back": "Back",
  "quickStart.next": "Next",
  "quickStart.create": "Create Site",
  "quickStart.cancel": "Cancel",
  "quickStart.chooseTemplate": "Choose a Template Yourself",
  // Your business.
  "quickStart.businessType": "What kind of business is it?",
  "quickStart.name": "Business or site name",
  // Under the name field, which has no placeholder: one would read as a name typed in (#1453).
  "quickStart.nameHint": "Leave it empty to call it “{name}”. You can rename it any time.",
  "quickStart.whatYouDo": "What you do",
  "quickStart.whatYouDoHint":
    "One line, such as “Bread and cakes, baked every morning”. Search engines show it under your site's name.",
  "quickStart.about": "Tell us about your business",
  "quickStart.aboutHint":
    "A few sentences: what you offer, who for, and what makes you different. Once your site opens, the assistant writes its home and About pages' words from this, for you to check. It's kept as your site's style brief, which the assistant and AI apps read before they style it: change or clear it in Site Settings.",
  // The language the assistant writes in and the site is made in (#3150), asked with the above.
  "quickStart.language": "Site language",
  // Under it, for any but English, which the templates are in. The assistant writes every text of
  // those two pages (#3155), and nothing else of the site.
  "quickStart.languageNote":
    "Once your site opens, the assistant writes your home and About pages' words in this language. The other pages, the menu, the header and the footer stay in English until you change them.",
  "quickStart.languageNoteEmpty":
    "Your site starts with the template's English words. Tell us about your business above, and the assistant writes your home and About pages' words in this language.",
  // And for Arabic, Hebrew, Persian and Urdu.
  "quickStart.languageLeftToRight": "The layout stays left to right.",
  // A look.
  "quickStart.templates": "Templates",
  "quickStart.templatesFor": "Templates for {type}",
  // A template's name is a name, in quotes (T7); Blank site is the app's own word, so it goes bare.
  "quickStart.exampleText":
    "Want to look around first? Open “{name}”, a finished site, to explore.",
  "quickStart.tryExample": "Try an Example",
  "quickStart.theme": "Theme",
  // Pages.
  "quickStart.layout": "How your site is laid out",
  "quickStart.layout.pages": "Separate pages",
  "quickStart.layout.pagesHint": "Each page has its own address, and a link in the menu.",
  "quickStart.layout.onePage": "One page",
  "quickStart.layout.onePageHint":
    "Everything on your home page, one section after another. The menu scrolls to each.",
  "quickStart.pagesText":
    "Untick a page to leave it out. You can add pages later in the Pages panel.",
  "quickStart.onePageText":
    "Untick a page to leave it out. Each page you keep becomes a section of your home page, in this order, with a link to it in the menu.",
  // The same, for a template with a privacy page still ticked (#1634).
  "quickStart.onePageTextPrivacy":
    "Untick a page to leave it out. Each page you keep becomes a section of your home page, in this order, with a link to it in the menu. Your privacy page stays a page of its own.",
  "quickStart.templatePages": "Pages in “{name}”",
  "quickStart.blankTemplatePages": "Pages in a Blank site",
  "quickStart.blankPages": "A Blank site has Home, About and Contact pages.",
  "quickStart.homePage": "{title} (home page)",
  // Why its box can't be unticked (#2801).
  "quickStart.homePage.stays": "Every site needs its home page.",
  "quickStart.suggested": "More pages for {type}",
  "quickStart.noType": "Choose a business type on the first step to see pages suggested for it.",
  // Colours and details.
  "quickStart.colours": "Colours",
  "quickStart.colours.theme": "The theme's own",
  "quickStart.colours.logo": "From My Logo…",
  "quickStart.colours.logoChosen": "From my logo",
  "quickStart.colours.logoHint":
    "Colours are taken from the image on this computer. The image isn't added to the site.",
  "quickStart.colours.unreadable": "That image couldn't be read. Try a PNG, JPEG or WebP file.",
  "quickStart.colours.noColours": "No colours could be found in that image. Try another one.",
  "quickStart.colours.colour": "My brand colour",
  // Over the contact details, only when an AI app's brief gave one (AS-1, #2773).
  "quickStart.styleBriefHint":
    "The AI app wrote this: how your site should look and feel. AI apps and the assistant read it before they style your site. It's kept with your site and never published. Change or clear it here, or later in Site Settings.",
  "quickStart.details": "Contact details",
  // Each field says it may be left empty (UR-4, #1757), and the dialog's subtitle that every
  // question is optional: this says only what an empty one does.
  "quickStart.detailsText":
    "Anything left empty keeps the template's sample, which Site Check points out before you publish.",
  "quickStart.searchNote":
    "{appName} writes these details into the site so search engines can show them. With the web address, it adds a sitemap too.",
  // The business types templates are grouped by (UX-29).
  "template.category.food": "Food and drink",
  "template.category.beauty": "Beauty",
  "template.category.trades": "Trades",
  "template.category.services": "Services",
  "template.category.creative": "Creative",
  "template.category.shop": "Shop",
  "template.category.personal": "Personal",
  // The page recipes each business type offers (QS-3, 3.11a): Add Page's suggestions, and the
  // quick start's Pages step. Each names the page its recipe makes.
  "recipe.food-events": "Events",
  "recipe.food-private-hire": "Private hire",
  "recipe.food-reviews": "Reviews",
  "recipe.beauty-prices": "Prices",
  "recipe.beauty-reviews": "Reviews",
  "recipe.beauty-gift-vouchers": "Gift vouchers",
  "recipe.trades-reviews": "Reviews",
  "recipe.trades-areas": "Areas we cover",
  "recipe.trades-faq": "FAQ",
  "recipe.services-how-we-work": "How we work",
  "recipe.services-client-stories": "Client stories",
  "recipe.services-faq": "FAQ",
  "recipe.creative-kind-words": "Kind words",
  "recipe.creative-workshops": "Workshops",
  "recipe.creative-faq": "FAQ",
  "recipe.shop-delivery": "Delivery and returns",
  "recipe.shop-reviews": "Reviews",
  "recipe.shop-faq": "FAQ",
  "recipe.personal-services": "Services",
  "recipe.personal-kind-words": "Kind words",
  // The templates, by id (packages/templates).
  "template.consultant.name": "Consultant",
  "template.consultant.description":
    "An adviser's site: what they help with, what clients say, services and prices with questions answered, their story and a contact form.",
  "template.photographer.name": "Photographer / Portfolio",
  "template.photographer.description":
    "A photographer's site: a full-width image, recent work, a portfolio gallery, sessions and prices, their story and a contact form.",
  "template.shop.name": "Shop",
  "template.shop.description":
    "A small shop's site: bestsellers with Buy buttons, why to buy, a page of products, the makers' story, opening hours and a contact form.",
  "template.personal.name": "Personal / CV",
  "template.personal.description":
    "A freelancer's site: a portrait, what they do and what clients say, their experience, a gallery of work and a contact form.",
  "template.cafe.name": "Café",
  "template.cafe.description":
    "A café's site: an image, why people come back, food from the counter, what regulars say, the menu with prices, its story and how to find it.",
  "template.salon.name": "Salon / Beauty",
  "template.salon.description":
    "A salon's site: what it does, recent work and kind words, treatments and prices with questions answered, the team and a booking form.",
  "template.trades.name": "Trades",
  "template.trades.description":
    "A tradesperson's site: why choose them, what they do with fixed prices, a gallery of jobs, the team and a form for a free quote.",
  "template.repair.name": "Repair",
  "template.repair.description":
    "A tech repair shop's site: what they fix, how a repair works, prices given once they've seen it, questions answered and a form to book.",
  "template.restaurant.name": "Restaurant",
  "template.restaurant.description":
    "An evening restaurant's site: a full-width image, a taste of the menu, what guests say, the menu, its story and a form to ask for a table.",
  "template.launch.name": "Launch",
  "template.launch.description":
    "For a new app, service or product: screenshots, how it works, plans and a waiting list to join.",
  "template.blank.name": "Blank site",
  "template.blank.description":
    "Home, About and Contact pages, each a heading and a line of text to replace.",
  // The theme presets, by their names (packages/themes).
  "theme.preset.light": "Light",
  "theme.preset.dark": "Dark",
  "theme.preset.high-contrast-rounded": "High contrast",
  "theme.preset.bistro": "Bistro",
  "theme.preset.atelier": "Atelier",
  "theme.preset.workshop": "Workshop",
  "theme.preset.clarity": "Clarity",
  "theme.preset.meridian": "Meridian",
  "theme.preset.darkroom": "Darkroom",
  "theme.preset.market": "Market",
  "theme.preset.gazette": "Gazette",
  "theme.preset.harbour": "Harbour",
  "theme.preset.linen": "Linen",
  "theme.preset.studio": "Studio",
  "theme.preset.playground": "Playground",
  "theme.preset.neon": "Neon",
  "theme.preset.ember": "Ember",
  "theme.preset.pop": "Pop",
  // What each is like and who it suits (#2109), at most 70 characters: under its name where a person
  // chooses it, on the help page word for word, and what an AI chooses by.
  "theme.preset.light.about": "Plain and bright, a neutral start for any business",
  "theme.preset.dark.about": "Plain and dark, a neutral start for any business",
  "theme.preset.high-contrast-rounded.about":
    "Strong contrast and large, round buttons, for easy reading",
  "theme.preset.bistro.about": "Warm and earthy, for cafés, restaurants, pubs and bakeries",
  "theme.preset.atelier.about": "Dark and refined, for salons, spas and beauty studios",
  "theme.preset.workshop.about": "Bold and direct, for builders, electricians and other trades",
  "theme.preset.clarity.about": "Clean and exact, for consultants, accountants and law firms",
  "theme.preset.meridian.about":
    "Calm and trustworthy, for consultants, coaches and small practices",
  "theme.preset.darkroom.about": "Quiet and dark, for photographers, filmmakers and portfolios",
  "theme.preset.market.about": "Bright and handmade, for shops, market stalls and makers",
  "theme.preset.gazette.about":
    "Bold and editorial, for boutiques, jewellers, bookshops and magazines",
  "theme.preset.harbour.about": "Dark and calm, for bars, coastal cafés, guesthouses and studios",
  "theme.preset.linen.about": "Quiet and refined, for florists, weddings, homeware and boutiques",
  "theme.preset.studio.about": "Stark and modern, for CVs, designers and architects",
  "theme.preset.playground.about":
    "Bright and friendly, for nurseries, children's clubs and parties",
  "theme.preset.neon.about": "Dark and electric, for repair shops, games cafés and DJs",
  "theme.preset.ember.about": "Dark and warm, for evening restaurants, wine bars and supper clubs",
  "theme.preset.pop.about": "Loud and playful, for ice-cream parlours and games cafés",
} as const;
