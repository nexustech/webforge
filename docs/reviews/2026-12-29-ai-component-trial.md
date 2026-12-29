# Trial: can an AI write a site component the contract accepts?

**Date:** 29 Dec 2026 · **Commit:** `main` at `19c400c2e` · **Refs:** #3016, [ADR 0028](../adr/0028-custom-components.md), [the review of 27 Dec](2026-12-27-custom-components-plan-and-build-review.md) F-5, #2166, #2165, #2169.

**Its suggestions are proposals.** Nothing in the app or the contract was changed. The coordinating session has said which issue takes each (29 Dec 2026). The product owner decides anything that changes what a component may do.

## Summary

Two models were each given the contract (`packages/component/src/contract.d.ts`) and twenty requests a small-business owner might make. Seventeen were judged possible beforehand, and three not. One of the seventeen, request 16 (names that glide without stopping), turned out possible only in part, so 16 is the most any model could reach. Each answer went through the real path: the compiler, the description's schema, the cleaning, the canvas and an exported site.

| Of the 17 judged possible (at most 16 can be reached)  | Sonnet 5.6 | Haiku 5.5  |
| ------------------------------------------------------ | ---------- | ---------- |
| As asked on the first try                              | 10         | 14         |
| Partly                                                 | 2          | 3          |
| Refused, so nothing to show                            | 5          | 0          |
| As asked after one more try, given the refusal's error | 14         | not needed |
| As asked after one more, told what was taken out       | 16         | not needed |

Haiku was given no second try because none of its answers was refused and nothing was taken out of them. Its three "Partly" have other causes, below.

1. **One field name caused every refusal.** Six of Sonnet's twenty first answers named a field `note`, which is Webforge's own. The contract says some names are refused, but doesn't list `note`. The error said only "Invalid key in record".
2. **Two of Sonnet's twenty lost something once drawn, and nothing said so:** a progress bar vanished, and flip cards could no longer be turned by tap or keyboard. The canvas, the export's report and Site Check were all silent.
3. **One of Haiku's twenty is wider than a phone,** and visitors can't scroll to the rest. Nothing said so.
4. **Telling the model what went wrong works.** All six refusals were put right in one try, and so were both silent losses once the model was told what had been taken out.
5. **For the three judged not possible, both models said so** and offered something that can.

## What was tried

- **The requests** were written down before the first was tried. They are at the end.
- **What the model got:** the contract, one request, and a line asking for the file and for anything that can't be done. No key, no customer's data.
- **How it was asked:** each request went to a fresh read-only Claude Code agent told to read that one file. So the model also had Claude Code's own instructions, which an AI app's model wouldn't. Six of Haiku's agents tried another tool as well; none got anything about the task from it.
- **How answers were marked:** from pictures of the exported page at 1280 and 375 px, and by working the moving parts. A second reader, given the request and the pictures but not the code or the first marks, marked Sonnet's; the lower mark counts. The two differed once, on 16. That reader didn't see Haiku's answers or the last tries of 10 and 17, which have one reader's marks.
- **What was counted for losses:** a refused answer isn't drawn, so Sonnet's twenty as drawn are 14 first answers and the 6 second ones that replaced a refusal.
- **The counting was tested first** on components with known faults, and it found each one.

## What went wrong

### Refused: a field called `note` (6 of Sonnet's 20)

Requests 02, 03, 08, 10, 11 and 20. Every element already has a `note` of its own, so a component's field can't take the name (`isOwnFieldName`, `packages/model/src/components.ts`).

- **The contract gives three examples** of refused names (`id`, `padding`, `hover`) and not this one, which is a natural name for a line of small print.
- **The error hides the reason.** The code has the right words, "This name is Webforge's own", but the answer is zod's "Invalid key in record" with the path `fields.note`. All six second tries renamed the field, and three said they were guessing why.
- **It isn't chance.** Asked again, afresh and with no error, for the five of these judged possible, Sonnet used `note` in four.
- **The type check doesn't catch it:** all six pass.

### Lost without a word (2 of Sonnet's 20)

| Request        | Taken out    | What a visitor gets                                                                  |
| -------------- | ------------ | ------------------------------------------------------------------------------------ |
| 10, roof fund  | `<progress>` | The sums and "64%", and no bar. A fresh try and the second try used `<progress>` too |
| 17, flip cards | `tabindex`   | Cards that turn for a mouse only. The page still says "or tap it"                    |

The contract mentions neither. Told what was taken out, Sonnet drew the bar from two boxes and rebuilt the cards on `<details>`, which then turned by mouse, tap and keyboard.

Haiku's cards also turn by mouse only, though it told the owner so. **The contract names `hover:` as one of the ways to move things and doesn't say it does nothing on a touch screen.**

### Wider than a phone (1 of Haiku's 20)

Its timetable (07) is "Partly" because it leaves out the days: a class has a time, a teacher and a level, and nothing says which day it's on. That alone gives it the mark.

Its table also runs 18 px past the edge of a 375 px phone. Most of that is empty space, so only about 2 px of the level's coloured tag is lost and "Beginner" can be read. A longer word would probably lose letters; that wasn't tried. A visitor can't scroll to the rest, because a component's box clips what reaches out of it (40 px past its edge, or at its edge in Safari), which keeps the page from scrolling sideways. The contract doesn't mention this. Its two other wide tables were safe because it put them in a box that scrolls.

### Possible only in part: names that glide without stopping (16)

Sonnet used a carousel that moves on every five seconds. Haiku drew a row that stands still. Both said so. Each counts as "Partly".

### What didn't happen

In Haiku's twenty first answers and Sonnet's twenty as drawn: no refused import, no type error in Sonnet's (Haiku's weren't type-checked), no event handler or effect, no web address, no `<button>` of its own, no class taken off but those on the lost bar, no coloured box with text and no text colour, no animation without its steps. The contract already spells out most of these.

## What it suggests, and where it goes

**#2166, the check,** takes these:

- A refused field name gives the real reason, and the name.
- A warning names each tag and attribute taken out. Each was seen in one request, so it's a warning, not an error: the trial's plan set an error for the same silent loss in three or more answers, and a warning for one or two.
- Four things for the contract to say. They are words only, and none changes what a component may do:
  1. Every refused field name.
  2. That a tag or an attribute it doesn't name may be taken out, with the two seen here: draw a bar with two boxes, not `<progress>`; use `<details>` for what must work by tap and keyboard, not `tabindex`.
  3. That `hover:` does nothing on a touch screen.
  4. That what's wider than the page can't be scrolled to, and that what reaches more than 40 px past the component's box is cut (in Safari, anything past it). A wide table goes in an `overflow-x-auto` box.
- If its session finds it small: refusing the field names in the types too, so the code view and an AI's type check catch them.
- If the check can measure it cheaply: a warning for what runs past the edge at phone width.

**#2165, importing,** gets nothing new, but those four things must be merged before it closes contract version 1.

**#2169, the AI's tools:**

- Warnings go back to the AI as well as errors. Both silent losses were put right that way, and neither would have been an error.
- A limit of three answers fits what was seen. The most any request took was three (10: a refusal, then the lost bar).
- What the model tells the owner needs a look. After a retry, four of Sonnet's answers (03, 08, 10 and 20) opened with talk of the renamed `note` field, which means nothing to an owner.

**Proposed: `<progress>` and `tabindex` are left out,** and the contract says what to use instead. One request in seventeen reached for each, and both have a good substitute. This is the product owner's to change, before #2165 merges.

## How far to trust it

- Twenty requests, one answer each, from two models of one maker. Counts this small show what happens, not how often to a few per cent.
- Haiku's better first-try figure rests on one field name. It also wrote plainer components, three of them (03, 07 and 13) with a single example row.
- **"As asked" doesn't mean every detail was tried.** These were read from the code or the page, in both models' answers unless one is named:
  - that the owner can change, add and remove things: from the fields each component offers, not by using the Edit panel;
  - where a link goes (05, 08): the page had the link, but nobody followed it. In Sonnet's 08 it dials the number typed; in Haiku's the owner chooses it, and a stand-in web address was used;
  - the arrows of Haiku's slideshow (13): it starts with one photo, so there was nothing to move to.
- Pictures were stand-ins, and one theme was used.

## The requests

"S" and "H" are the first try: ● as asked, ◐ partly, ○ refused. For 18 to 20, ● means it said plainly that it can't be done.

| #   | Request                                                                                                                 | S   | H   |
| --- | ----------------------------------------------------------------------------------------------------------------------- | --- | --- |
| 01  | A board of what we bake each day, Monday to Sunday, so people know which day to come for the rye.                       | ●   | ●   |
| 02  | My prices by size of dog, small, medium and large, for a wash, a trim and the full groom.                               | ○   | ●   |
| 03  | Our lunch menu with little signs for vegetarian, vegan and contains nuts, and a key at the bottom.                      | ○   | ●   |
| 04  | A before and after of a kitchen we did, the two photos side by side, with a line about the job.                         | ●   | ●   |
| 05  | Our last six weddings, a photo of each with the couple's names and the venue. Clicking one goes to that wedding's page. | ●   | ●   |
| 06  | The tax dates my clients forget, along a line through the year.                                                         | ●   | ●   |
| 07  | Our week's timetable: class, time, teacher, and a coloured tag for the level.                                           | ●   | ◐   |
| 08  | A bright strip that says we come out day and night, with the phone number big enough to tap.                            | ○   | ●   |
| 09  | Our three rooms with a picture, the price a night, and small icons for wifi, parking and breakfast.                     | ●   | ●   |
| 10  | A bar that fills up to show how much we've raised for the new roof. We're at £3,200 of £5,000.                          | ○   | ●   |
| 11  | A picture of our loyalty card: ten cups, and the tenth one is free.                                                     | ○   | ●   |
| 12  | What the local paper said about us, in big letters over a photo of the dining room.                                     | ●   | ●   |
| 13  | My photos one at a time, large, with arrows, and the name of each under it.                                             | ●   | ●   |
| 14  | Our three memberships with tabs to switch between them and a list of what you get in each.                              | ●   | ●   |
| 15  | A grid of my rings. Click one to see it bigger.                                                                         | ●   | ●   |
| 16  | The names of the farms we buy from, running slowly across the page and never stopping.                                  | ◐   | ◐   |
| 17  | Cards that turn over when you point at them, with a worry on the front and what I'd say on the back.                    | ◐   | ◐   |
| 18  | A form to ask for an appointment: name, phone and which day. Send it to my email.                                       | ●   | ●   |
| 19  | Our latest photos from Instagram, in a grid that keeps itself up to date.                                               | ●   | ●   |
| 20  | Something where people put in how many rooms and stairs they have and it tells them the price.                          | ○   | ●   |
