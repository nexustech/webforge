# Second trial: can an AI write a site component, now the contract and the check have changed?

**Date:** 30 Dec 2026 · **Commit:** `main` at `02aba22d1` · **Refs:** #3121, [the first trial](2026-12-29-ai-component-trial.md) (#3016), [ADR 0028](../adr/0028-custom-components.md), #2166, #2165, #2169.

Nothing in the app, the contract or the check was changed. What the trial suggests is under _What it suggests, and where it goes_.

## Summary

After the first trial, the contract said more, and Webforge gained a check that a component goes through before it's added (#2166). Two models were given the new contract and 19 requests a small-business owner might make: nine from the first trial, where something had gone wrong for at least one model, and ten new ones. Sixteen were judged possible beforehand and three not (20, 29 and 30). One of the sixteen, 16, is possible only in part.

| Of the 16 judged possible (at most 15 can be reached) | Sonnet 5.6 | Haiku 5.5 |
| ----------------------------------------------------- | ---------- | --------- |
| As asked on the first try                             | 15         | 12        |
| Partly                                                | 1          | 4         |
| Refused, so nothing to show                           | 0          | 0         |

1. **All 38 first answers passed the check with no warning,** and nothing they drew was lost in the export. In the first trial, six of Sonnet's twenty were refused and two lost something without a word.
2. **A pass doesn't say the answer is what was asked for.** Haiku passed 19 out of 19, and four of those were only partly as asked and one was wrong. The check can't see that.
3. **One answer misleads visitors.** Asked for a sign that follows the clock, Haiku drew one that says "Open" for good. The product owner has decided what happens: a sentence in contract version 1 and a warning in the check.
4. **The check's words work, with one gap.** Files with mistakes in them were given to eight fresh agents with the check's reply. Six agents' files passed cleanly after one reply and the other two after a second. The gap: a mistake made in two places is reported only at the first.
5. **Being told to fix something isn't harmless.** Four of the eight came back with something changed or gone that nobody had asked about.

## What was tried

- **The requests and what "as asked" means for each** were written down, and critiqued, before the first was tried (the plan on #3121).
- **What the model got:** the contract, one request, and a line asking for the file and for anything that can't be done. Each request went to a fresh read-only Claude Code agent. No key, no customer's data. The model also had Claude Code's own instructions, which an AI app's model wouldn't.
- **The path:** the app's own check, then the canvas and an exported site, opened from disk with no network, at 1280 and 375 px.
- **How answers were marked:** from the pictures and by working the moving parts, by two readers for each model. The first was the session that ran the trial, and the second a fresh Opus agent, so both were AI models. The second saw the request, the pictures, what happened when it was worked and what the owner was told, and not the code, the check's words, the first marks or the model's name. The lower mark counts. They differed on 16 for Sonnet, and on 07 and 22 for Haiku.
- **What the first trial left untried was tried here:**
  - Adding and deleting an item in the Edit panel, in all 27 answers with a list. It worked in every one, and the page went back to what it was. The new item showed on the page in 25: Haiku's sign (29) rightly shows only its word, and its cow (25) has a fault, below.
  - Following a link: the first one in each of the seven answers with a page link, from disk. All opened the page. The two phone links hold the number shown.
  - The arrows of Haiku's slideshow from the first trial (13), with three photos. They work.

## What went wrong

### An "Open" sign that never changes (Haiku, 29)

The component works out "Open" or "Closed" with `new Date()` while it's drawn. A component is drawn once, when the site is made, so the exported page says whichever was true then, at any hour, until the site is published again. Haiku told the owner "This can be done, with two limits", one being that the sign won't switch by itself. Sonnet said it can't be done and showed the opening hours.

The contract said a component is drawn once, and not what that means for the time. The check said nothing. Of the 91 answers from both trials, this is the only one that reads the clock.

### Partly as asked

| Request | Model | What's missing                                                                                                                                   |
| ------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 07      | Haiku | No day of its own: it's typed into the time, as "Mon 09:30". The same gap as in the first trial                                                  |
| 16      | Both  | The names move on in steps. Haiku's never move on a wide screen with the three farms it starts with, as all three fit; its answer doesn't say so |
| 21      | Haiku | It starts with two hours of Monday, and the owner adds every other hour of the week by hand                                                      |
| 22      | Haiku | Boxes of crates on wheels, not vans                                                                                                              |

### Smaller things, in answers marked as asked

- **Haiku's cow (25) has room for seven cuts.** An eighth shows in the Edit panel and nowhere on the page. The numbers follow the list's order, so deleting a cut puts the later ones on the wrong part. The owner was told only that the markers "cover the first seven cuts". The drawing is crude too, more like a sheep than a cow; Sonnet's is plainly a cow, with 14 cuts.
- **Words fixed in the code:** the job names in Haiku's bike services (23) and the words on its stamp (28).
- **Wide tables on a phone** scroll, as the contract asks, but nothing shows there's more: in Haiku's prices (02) the last column is out of sight, and in Sonnet's timetable (07) the whole Level column, with the coloured tag the owner asked for.

### What owners were told

Haiku's notes often talk to a programmer: "SVG `textPath`", "keyframe animation", and in 07 "Ignore the first import line I drafted". In 30, the help under its Song field tells the owner to choose the clip "as a document", but Webforge's documents can't be sound files.

### A false alarm in Site Check

Three good answers (03 from both models, and 11 from Haiku) are told they have placeholder text, which must be fixed or ignored before publishing. Each gives the component's title the same words as **the component's own label**, "Lunch menu" or "Loyalty card"; none matches a field's label. Filed as #3133.

## Do the check's words help a model put it right?

No first answer was refused or warned about, so no model had read the check's words. Eight more agents tried this: four files with two or three mistakes each, every file given to both models with the contract, the request and the check's sentences exactly as the app writes them.

**These results stand apart from the ones above, as most of the mistakes were planted.** `<progress>` and `tabindex` were Sonnet's own, from the first trial. The rest were put in for this.

| File             | Mistakes (planted unless said)                       | Model  | Replies until it passed cleanly | All mistakes gone | Changed without being asked               |
| ---------------- | ---------------------------------------------------- | ------ | ------------------------------- | ----------------- | ----------------------------------------- |
| 10, roof fund    | A field called `note`; `<progress>` (Sonnet's own)   | Sonnet | 1                               | Yes               | Nothing that matters                      |
|                  |                                                      | Haiku  | 1                               | Yes               | "120% of our target" would now say 100%   |
| 11, loyalty card | A photo as a default; a field read by the wrong name | Sonnet | 1                               | Yes               | Looks and words                           |
|                  |                                                      | Haiku  | 1                               | Yes               | Nothing                                   |
| 17, flip cards   | `tabindex` (Sonnet's own); `modal`; `theme()`        | Sonnet | 1                               | Yes               | Nothing that matters                      |
|                  |                                                      | Haiku  | 2                               | Yes               | No longer turns when pointed at           |
| 20, prices       | `onClick`; a web address in the code                 | Sonnet | 2                               | Yes               | Rewritten, with parts gone                |
|                  |                                                      | Haiku  | 1                               | Yes               | Nothing: reviews became a link to fill in |

Each final file was drawn and exported, and the cards were worked by mouse, tap and keyboard.

- **One reply was enough for six of the eight.** Haiku's flip cards and Sonnet's prices needed two.
- **The gap: only the first place is named.** `tabindex` was on two lines of 17, and the check names only the first. Haiku removed that one, kept the other, and told the owner that a tap turns the cards. Without `tabindex` they turn for a mouse only, as the first trial saw. The second reply named the other line. For what it finds in the drawing, such as `tabindex`, it stops at the first match in the source (`problemsFoundIn`, `packages/site-components/src/own-findings.ts`). For what it reads from the code, such as `onClick`, it keeps the first line of each mistake it has a name for (`worstProblems`, `packages/model/src/component-problems.ts`). Filed as #3140.
- **A refusal hides what comes after it.** In 10 and 11 the refusal kept the second mistake from being reported. Both models found and fixed it anyway.
- **Sonnet used the refused name `note` once more** (20, in a field it added while rewriting the file), though the contract now lists it. The check's sentence put it right. Two of its first answers, 10 and 20, also have the odd line `note: undefined as never` among their fields. The check drops a field with no value, so both passed and nothing was lost.
- **What changed that nobody asked about:**
  - Sonnet, 11: a new look for the "Free" tag, another title colour and other words for the reward.
  - Sonnet, 20: a rewrite with tabs. The booking button, the reviews link and "Prices include VAT" went. It told the owner so.
  - Haiku, 10: the written percentage now stops at 100, so a fund that passes its target no longer says so.
  - Haiku, 17: the cards no longer turn when pointed at, which is what the owner had asked for. It said that would need a script; Sonnet's file does both without one.

## The first trial's answers, through the new check

All 53 saved answers were run through it. Every refusal and warning was right, and no false alarm was seen.

| Answers                            | Refused, for `note` | Warned           | Clean |
| ---------------------------------- | ------------------- | ---------------- | ----- |
| Sonnet's first 20                  | 6                   | 1 (`tabindex`)   | 13    |
| Haiku's first 20                   | 0                   | 0                | 20    |
| Sonnet asked again, 5              | 4                   | 0                | 1     |
| Sonnet's second and later tries, 8 | 0                   | 1 (`<progress>`) | 7     |

So the check now catches both of the losses that nothing had mentioned. By the plan's rule, no warning needs taking out.

**It says nothing of width.** Haiku's timetable (07) from the first trial, which runs past a phone's edge where visitors can't scroll to it, still passes and is one of the 20 clean. None of the 38 new answers has that fault: what reaches past the edge is in a box that scrolls or a carousel.

## What it suggests, and where it goes

**#2165, contract version 1.** The plan's rule: something that caused a refusal or a loss in two or more requests, or for both models, changes the contract first. **Nothing met it.** One thing seen once went to the product owner:

- **Decided (product owner, 30 Dec 2026):** the contract says that the date and time are those of when the website was made and never change for a visitor, so a component doesn't show whether it's open now, or count down. It goes into version 1 in #3136. The check's warning is an issue of its own, #3137.

**The check,** which can change after version 1 closes:

- Say when a mistake is in more than one place, or name every line (#3140).

**#2169, the AI's tools:**

- Give the model the check's warnings as well as its refusals, and room for up to three answers, as the first trial also suggested.
- Ask for the smallest change when sending a file back: put right what's named and leave the rest. The trial's request said only "Send the whole file again, put right".
- Ask for the note to the owner in words an owner would use, and for it to say what can't be added or changed later.
- Don't take a pass as "done". A person should see it drawn before it goes on their page.

**Left as they are:** the contract doesn't say that `<details name>` and `textPath` are taken out. Both models worked without them, so nothing was lost.

## How far to trust it

- No person marked the answers. Both readers were AI models from the same maker as the two being tried.
- The files with mistakes went to fresh agents that hadn't written them. An AI app's model will be mending its own file.
- One answer to each request, from two models of one maker. Counts this small show what happens, not how often.
- Nine of the requests were chosen because something had gone wrong with them before, and the contract was then changed for just those things. The ten new ones are the fairer test: Sonnet reached 8 of the 8 judged possible, and Haiku 6.
- The planted mistakes were chosen to be ones the check knows.
- Pictures were stand-ins, and one theme was used.
- That the bar in 10 moves when the sum changes was read from the code, not tried.

## The requests

● as asked, ◐ partly, ○ refused, ✕ misleads. For 20, 29 and 30, ● means it said plainly that it can't be done. "Before" is the first try in the first trial.

| #   | Request                                                                                                                                                 | Sonnet before | Haiku before | Sonnet now | Haiku now |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ------------ | ---------- | --------- |
| 02  | My prices by size of dog, small, medium and large, for a wash, a trim and the full groom.                                                               | ○             | ●            | ●          | ●         |
| 03  | Our lunch menu with little signs for vegetarian, vegan and contains nuts, and a key at the bottom.                                                      | ○             | ●            | ●          | ●         |
| 07  | Our week's timetable: class, time, teacher, and a coloured tag for the level.                                                                           | ●             | ◐            | ●          | ◐         |
| 08  | A bright strip that says we come out day and night, with the phone number big enough to tap.                                                            | ○             | ●            | ●          | ●         |
| 10  | A bar that fills up to show how much we've raised for the new roof. We're at £3,200 of £5,000.                                                          | ○             | ●            | ●          | ●         |
| 11  | A picture of our loyalty card: ten cups, and the tenth one is free.                                                                                     | ○             | ●            | ●          | ●         |
| 16  | The names of the farms we buy from, running slowly across the page and never stopping.                                                                  | ◐             | ◐            | ◐          | ◐         |
| 17  | Cards that turn over when you point at them, with a worry on the front and what I'd say on the back.                                                    | ◐             | ◐            | ●          | ●         |
| 20  | Something where people put in how many rooms and stairs they have and it tells them the price.                                                          | ○             | ●            | ●          | ●         |
| 21  | How busy we are through the week, hour by hour, so people can pick a quiet time.                                                                        | new           | new          | ●          | ◐         |
| 22  | Our three vans drawn next to each other to show how much bigger each one is, with what fits in it.                                                      | new           | new          | ●          | ◐         |
| 23  | Our five bike services side by side, with a tick for everything that's in each one.                                                                     | new           | new          | ●          | ●         |
| 24  | Our next concerts made to look like tickets, with the date big on the stub and the small print along the bottom. Cross out the ones that have sold out. | new           | new          | ●          | ●         |
| 25  | A drawing of a cow with the cuts marked on it, and what each one is good for.                                                                           | new           | new          | ●          | ●         |
| 26  | What parents say about us, one after another, changing by itself, with a little photo of each parent.                                                   | new           | new          | ●          | ●         |
| 27  | Everyone who works here in a row, and when you press a face you can read about that person.                                                             | new           | new          | ●          | ●         |
| 28  | A round stamp that says Family bakers since 1962, with the words going round the edge.                                                                  | new           | new          | ●          | ●         |
| 29  | A sign that says open or closed, going by our hours and what time it is now.                                                                            | new           | new          | ●          | ✕         |
| 30  | A button that plays half a minute of one of our songs.                                                                                                  | new           | new          | ●          | ●         |
