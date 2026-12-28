# The Repair template and the Neon theme

**Status:** ✅ Decided (RP-1…RP-8)
**Date:** 2026-12-28 (research of 27 Nov 2026)
**Question:** Every template Webforge ships is calm: light, or dark in muted colours. What would a bold, bright starting site look like, and for whom? ([#1556](https://github.com/nexustech/webforge/issues/1556))

**Short answer:** A phone, laptop and console repair shop, in a theme of its own: near-black pages, hot magenta and cyan, square corners and wide headings.

## What One Page Love showed (27 Nov 2026)

Searches for "cyberpunk" and "neon" return nothing. The look is filed under its _futuristic_, _glitch_ and _gradients_ styles and its _magenta_ colour. Patterns only, never wording or artwork:

| Pattern                                                      | Seen in                                                                                                          | In Repair                                                       |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| A glow behind the hero on a near-black page                  | [Lovro Podobnik](https://onepagelove.com/lovro-podobnik/), [Screen Movie](https://onepagelove.com/screen-movie/) | A diagonal gradient from the page's colour to Brand at 20%      |
| Small monospace labels, thin outlined boxes, one loud button | [Builders Table](https://onepagelove.com/builders-table/)                                                        | The line above the title in Space Mono, outlined cards          |
| Headline words in different colours                          | [PixelPass](https://onepagelove.com/pixelpass/)                                                                  | One colour for the whole title: words of their own are #1520    |
| Bold bands of colour                                         | [Experience.Lab](https://onepagelove.com/experience-lab/)                                                        | Sections in alternating shades, with Reversed ones between them |
| Outlined price cards                                         | [RiACT](https://onepagelove.com/riact/)                                                                          | Pricing, its highlighted plan _Reversed_                        |
| Steps as numbered rows                                       | [Flashform](https://onepagelove.com/flashform/)                                                                  | Steps                                                           |

## Decisions

| ID   | Decision                                                                                                                                                                                                                                                                   | By                                |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| RP-1 | **No prices.** The price list's cards say "Get a quote", so nobody publishes made-up prices by mistake (was "Quoted once we've seen it", then "Ask for a quote"; changed on 28 Dec 2026 after seeing them at the price's size, as this one fits on one line at most sizes) | Product owner, 27 Dec 2026        |
| RP-2 | **"Dark and vivid" is a style of its own,** apart from "dark and muted", when a batch's themes are kept different (amends PH2-15). Vivid is a Brand chroma of 0.17 or more. Font pairings may be 12 to 17 (amends F-DS-2; was 12 to 15)                                    | Product owner, 27 Dec 2026        |
| RP-3 | **Placeholders until photos are chosen,** at most 1.5 MB, and nothing may imply that they're the shop's own. So the gallery's page is _What we fix_, not _Our work_, and the team has no pictures ([shortlist](../content/template-photos-d.md))                           | Product owner, 27 Dec 2026        |
| RP-4 | **No other made-up claims:** no Stats, no before and after, no warranty, turnaround or free diagnosis                                                                                                                                                                      | Coordinating session, 27 Dec 2026 |
| RP-5 | **Trades stays first.** A template named after its business type comes before the type's others, as the quick start and an AI app's brief start from the first. A test names the first of each type that has several                                                       | Coordinating session, 27 Dec 2026 |
| RP-6 | **The gradient ends in Brand at 20%.** Ending in a dark Brand shade, the page's text can't be read in 11 of the 16 built-in themes, and a site can start from Repair in any of them                                                                                        | The plan, 27 Dec 2026             |
| RP-7 | **No text names a place** that filling in the business's details doesn't replace: the footer says what the shop fixes, not where. A test exports a site made from Repair for another business and looks for the sample's name, yard, town and postcode                     | Coordinating session, 28 Dec 2026 |
| RP-8 | **Search engines are told it's a `LocalBusiness`,** not Trades' own `HomeAndConstructionBusiness`. The kind is now offered under Trades, last in _More precisely_, for a shop none of the others fits. Trades' default stays                                               | Coordinating session, 28 Dec 2026 |
