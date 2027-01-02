# 0031. One answer to what text is drawn on, and in what colour

- Status: Accepted
- Date: 2026-12-28
- Related: [#3026](https://github.com/nexustech/webforge/issues/3026), and the faults it follows: #670, #1641, #2935, #2965, #2974, #2979; [ADR 0009](0009-colour-refs.md) (how a colour is written)

## Context

A text's colour depends on everything it's drawn on: the page or a theme's stripe, a section's frame, a Background or a gradient (each maybe see-through), a picture and its overlay, a card's own fill. Three pieces of code worked that out, each for its own use:

- the drawing's, which chooses a text's, a button's and a mark's classes;
- the Edit panel's, which warns of a colour that's hard to read;
- Site Check's, which lists such colours.

They disagreed. A colour warned about could read well as drawn, and one that couldn't be read wasn't found: Site Check knew no stripes, no see-through grounds and no plain cards, and measured text in a Brand Background's colour as if it were the page's. Each fault was put right in one of the three, and came back in another.

## Decision

1. **One function answers, by name.** `textDownTo` (`packages/site-components/src/text-around.ts`) takes the items from a section down to an element and says the text's colour there, all that's behind it, and in which palette. What it says is `Ground` and `TextOn` (`packages/model/src/text-on.ts`): colour refs, never values. A see-through ground holds what's behind it, down to a solid one, to the other palette's page, or to a picture.
2. **The drawing takes the same steps.** A section draws from `textInSection`, and an element from `textInside`; `textDownTo` runs those two over the items. So a change to either changes what's drawn, warned about and found together.
3. **Only the theme knows values.** `seenBehind` (`packages/themes/src/ground-colours.ts`) turns a `Ground` into the colours a visitor sees: a stripe's and a card's in the theme's style, and a see-through colour laid over what's under it. A component never needs them, so the export's CSS stays by name. Over a picture there is no answer, and nothing is measured.
   - **On a see-through ground the theme works out the text's colour too** (#3017). The component gives it a name for the ground, down to a solid colour, and for the text it would have (`textOnName`: `on-accent-800-o80--from--base-content--over--section`); the theme's CSS gives that name the first to reach 4.5:1 of that text, the theme's Text or Surface, and black or white. `section` is the page's colour behind a section, which the theme may stripe, and `other` the other palette's page. Where what's behind an element changes as its section is hovered beside it, it has a name for each of the two (`wf-round-hovered:`), as a colour that reads on one may not on the other. Over a picture there's no name, and the text stays as it was. With boxes in boxes that each have a colour for when they're hovered, the pointer can be on some of them and not on those further in (#3078). Each such state has a name too: `wf-partly-hovered-1:` while only the outermost is hovered, and `wf-partly-hovered-2:` while the two outermost are. `text-sweep.test.ts` holds it: every combination of a section, an element and the pointer, in each theme, reads wherever it did before, with up to three such boxes round the text. A fourth shares the third's colour while the three round it are hovered and it isn't (`PARTLY_HOVERED_VARIANTS`).
4. **A component says what it draws itself on, as data.** `ownSurface` gains `box`: a fill of one of the page's surfaces, in the page's text colour. The library's tests draw each and compare.
5. **It has no React,** as Site Check runs in main and reads the catalogue as data. A dependency-cruiser rule (`catalogue-data-no-react`) keeps it so.
6. **What an item's colour values say is read in few places.** `background-values.ts` is for the answer and for what draws the Appearance group; a rule (`colour-values-through-the-answer`) names who may import it. Anything else asks the answer.
7. **A browser checks the answer against the page.** `e2e/export/text-there.spec.ts` draws every kind that writes a text on every kind of ground, in both palettes, odd and even, in four themes, and compares each text's colour and what's behind it with what's said.

## Consequences

- **Whether a text can be read is one question** (#2980): `textsByColour` says which chosen colour decides it, and Site Check's `hardToRead` measures it there, for its rows and for the Edit panel's warnings.
- **It's asked on each device** (#3031), as a Background, a Text colour and what's round them can each differ there. So can the size of a text, and so how much contrast it needs. A device on which none of those differs takes the computer's answer. A colour for when hovered is never measured on a phone, as the site's CSS has it for a pointer alone; a tablet counts as having one, as a computer's narrow window is that wide. Site Check lists the computer's faults, and a phone's or a tablet's only when they're other colours' (`rowsOf`); the Edit panel says what's wrong on the device shown, then what's wrong on others only (`saidOn`).
- **A section's title and subtitle with a colour of their own are measured on its colour when hovered** (#3065), as its text is.
- **A new way to draw a ground is added to the answer,** not to each of its users. A component that fills a box and doesn't say so fails the browser check.
- **A colour is measured in every place it's in.** A shared section or a Blog's design can be an even section, which a theme stripes, on some pages only. A change to it lands on them all, so the Edit panel and Site Check both take its places from `evenPlaces` and measure where it's hardest to read.
- **Warnings change.** Text that reads as drawn loses its warning; text on a stripe, a card or a see-through Background gains one where it can't be read.
- **Ticks and outlined buttons over a picture take the text's colour under a Page overlay too,** as they did under a Neutral one: the picture shows through either.
- **A site's own component** draws itself on something no one here knows, so its text counts as on what's round it.
- **Nor is a focus ring or a form field's edge** (#3087, #3093): the ring is a dark and a light line together, seen on anything, and the edge stands on the field's own fill, so neither needs to know what it's on.
- **What isn't asked of it:** which ground a section fills its own edges with (`section-ground.ts`); what a Header joined to a section is on, which the Edit panel and Site Check measure on the Header's own colour; and the _Overlay_ setting's own warning, which measures the worst a picture can be.
