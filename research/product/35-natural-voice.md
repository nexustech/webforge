# Natural voice: copy that sounds like the business, not like an AI

**Status:** ✅ Decided 2026-12-29 ([§8](#8-decisions)). Recorded in `spec/02` §7 item 125; filed as [#3110](https://github.com/nexustech/webforge/issues/3110) to [#3115](https://github.com/nexustech/webforge/issues/3115), out of plan.

**Date:** 2026-12-29

**The question,** from the product owner: a feature that looks at copy written by an LLM, flags the patterns that give it away (em dashes and other "Claudisms"), and suggests how to reword it in a natural voice.

**The short answer:** build it as writing help, not as an AI detector. Tell every AI that writes for a site how to sound natural, add one Site Check tip for wording that sounds generic, and add _More natural_ to Rewrite. Never tell a person that their words look AI-written: it can't be known, and it would often be wrong. Rules must earn their place on real copy first, as two of the obvious ones (em dashes, groups of three) turn out to be weak.

## 1. How this was reached

- **Webforge's code** at `main` `f2b1dbbdb`: what AIs are told (`packages/commands/src/ai-tools.ts`), the drafts' prompts (`apps/desktop/src/main/assistant/drafts.ts`), Rewrite (`RewriteDialog.tsx`, `packages/engine/src/puck/text-rewrite.ts`) and Site Check (`packages/site-check`).
- **The ten templates' text,** searched for five patterns (section 4).
- **Outside sources,** read on 29 Dec 2026: Liang and others' [study of AI detectors](https://arxiv.org/abs/2304.02819) (2023); Wikipedia's [Signs of AI writing](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing), its opening read in full and its later sections only as a summary; Google's [guidance on AI content](https://developers.google.com/search/docs/fundamentals/using-gen-ai-content).

No AI was asked to write copy for this note, and no competitor was looked at.

## 2. Why it shouldn't say "AI-written"

- **It would accuse people wrongly.** The study ran seven detectors over 91 essays written by people whose first language isn't English. On average they called 61% of them AI-generated, and 89 of the 91 were flagged by at least one. The same detectors were near-perfect on US school essays. The detectors are from 2023, and newer ones may do better, but many small-business owners write in a second language.
- **The signs aren't proof.** Wikipedia's editors, who wrote the best-known list, say that "not all text featuring these indicators is AI-generated", and warn against relying on detection tools alone.
- **Webforge doesn't know either.** No record was found in the site's file of who wrote a text.
- **Google doesn't ask.** AI-written text isn't against its rules in itself; many pages made without adding value for people may be. So the feature must never be sold as a way to avoid a penalty.
- **It misses the owner's problem.** Copy that could belong to any business is weak whoever wrote it. "Say what you're known for" helps; "this looks like AI" doesn't.

## 3. What Webforge has already

| Piece                          | What it does                                                                                                     | What's missing                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`DESIGN_GUIDANCE`** (DG-1)   | One text on design, given to the assistant and to AI apps                                                        | Its only lines on words are for the main heading and for buttons                                                                                                                                                                                                                                                                                                     |
| **The drafts' prompts** (6.9d) | Rewrite, page descriptions, alt text and the quick start's copy                                                  | They don't include `DESIGN_GUIDANCE`, and say nothing on voice                                                                                                                                                                                                                                                                                                       |
| **Rewrite…**                   | _Friendlier_, _Shorter_, _Fix spelling and grammar_ on selected text, with the original beside the suggestion    | No _More natural_. Bold, italic, colours and links are lost, and the dialog says so. Lists, alignment and line breaks are lost without a word, and the words either side of a line break join ([#3111](https://github.com/nexustech/webforge/issues/3111)). It works only in rich text, so a plain field, such as a Heading's text or a Hero's title, has no Rewrite |
| **Site Check** (ADR 0016)      | Rules that read the site as it changes, jump to the element and can be ignored. They need no AI and send nothing | No rule reads for style, and none reads the site's language                                                                                                                                                                                                                                                                                                          |
| **Marks for examples** (WN-3)  | Invented facts are marked until the owner checks them                                                            | The assistant, AI apps and the quick start's drafts are told the rule (`EXAMPLES_RULE`). Rewrite, page descriptions and alt text aren't, and their drafts can't mark an example                                                                                                                                                                                      |

## 4. Which patterns are worth flagging

A search of the ten templates' stored text, which is copy we're happy with:

| Pattern                                                              | Found in the templates                                        | What that says                                                                 |
| -------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Stock phrases ("nestled", "seamless", "look no further", "bespoke"…) | 0                                                             | Good candidates                                                                |
| "Not just X, but Y", "more than just", "X rather than Y"             | 0                                                             | Good candidates, though "rather than" alone is ordinary English                |
| "Whether you're…"                                                    | 0                                                             | Fine once; worth flagging when repeated                                        |
| Em dashes                                                            | 0                                                             | Weak: people use them, and AIs do so less than they did                        |
| Groups of three ("Breakfast, lunch and cake")                        | 56 of single words, in nine templates; more with longer items | **Not usable.** Those read are nearly all plain lists of what a business sells |

- **Em dashes are dating already.** Wikipedia's list now has them under its historical signs, as "2022–September 2026". They're still worth a mention when a short text has several, as they make it hard to read, but they can't be the heart of the feature.
- **The list will keep moving.** The same page says its examples may not match current models. The phrases must be data, apart from the rule, so that changing one is a small edit.
- **Claims with no detail** ("quality service you can trust") are the most useful thing to catch and the hardest. A few fixed phrases can be listed; the rest needs a model, so it belongs in Rewrite.

The templates show only what a rule would flag wrongly in copy like ours. They don't show how often it catches an AI's copy: NV-5 measures that.

## 5. Proposals

Sizes are rough ideal days, to be checked against the code when each is planned.

| #        | Proposal                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Builds on, or needs            | Size |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ---- |
| **NV-1** | **Never say a text is AI-written,** in the app, the help or on the website. The feature speaks of wording that is generic or could be more natural, the same for everyone's text                                                                                                                                                                                                                                                                               | –                              | 0    |
| **NV-2** | **Voice rules in what every AI is told.** One short text, written once: plain words, the business's own details before praise, no stock phrases, no "not just X, but Y", few dashes, and never a made-up fact to sound specific. Used by the assistant, AI apps, the quick start's copy, page descriptions, and Rewrite's _Friendlier_ and _Shorter_; not by _Fix spelling and grammar_, which changes nothing else, nor by alt text, which describes an image | DG-1; the drafts' prompts      | 1    |
| **NV-3** | **A Site Check tip: "Wording that could be more natural".** On by default, always a tip and never a reason not to publish. At most one finding for each text, naming the words and why. It leaves out testimonials, as they're a customer's words. English sites only at first                                                                                                                                                                                 | Site Check's registry; NV-5    | 2    |
| **NV-4** | **_More natural_ in Rewrite,** and a way to it from the tip while the assistant is on. The suggestion goes through NV-3's rules before it's shown, and is asked for once more if it fails. With the assistant off, the tip says what to change. 2.5 rather than the 1.5 first given, as Rewrite can't reach plain fields, where many titles are                                                                                                                | Rewrite (6.9d); NV-2, NV-3     | 2.5  |
| **NV-5** | **Copy to measure against, before NV-3 is built.** Texts by people and by two models, one of them local. A rule stays only if it seldom flags the people's. Suggested bar: at most one of their texts in twenty, for all the rules together                                                                                                                                                                                                                    | DG-4's briefs, for the AI side | 1    |
| **NV-6** | **Rewrite keeps bold and links,** and lists and alignment too. Two issues: the joined words and the missing warning first (0.5), then keeping the formatting (2). Useful alone, and more so once a tip sends people there                                                                                                                                                                                                                                      | Rewrite                        | 2.5  |

About 9 days for all of it, 6.5 without NV-6. (It was 5.5 without NV-6 when the product owner decided; NV-4 has grown by a day since.)

**What I'd take first:** NV-1 and NV-2 before the beta starts on 19 March 2027. They change no format, add nothing to the interface and reach every text an AI writes. NV-5, NV-3 and NV-4 after v1.0, in that order, as the beta will show what owners' copy looks like.

## 6. How it would look

A café's page says: "Nestled in the heart of Leeds, we're not just a café, but a destination."

> **Wording that could be more natural**
> "Nestled in the heart of" is used by many businesses. Say where you are: the street, or what's nearby.

_Go to it_ takes the person to the element, or to the field of a list's item: a finding can't point at the words themselves, so it quotes them. While the assistant is on, a button beside it opens the review the person knows from Rewrite, with the original beside the suggestion. A good suggestion is "We're a café in Leeds." It's shorter because no more is known, and it adds no street or dish that nobody gave it.

The wording here is a sketch. The glossary and `docs/ui-rules.md` settle it when it's planned.

## 7. Risks, and what isn't known

- **Nagging.** Site Check already shows tips. One that's often wrong teaches people to skip them all, so NV-5 comes before NV-3.
- **Invented facts.** Asking a model to be specific invites it to make things up. The examples rule must apply to every rewrite, and doesn't yet: NV-2 tells a rewrite never to make up a fact, with a test that it's told ([#3110](https://github.com/nexustech/webforge/issues/3110)), and NV-4 has to add the rule itself.
- **A rewrite is an AI's text too,** and may swap one habit for another; so NV-4 checks its own suggestions.
- **Whether guidance changes what a small model writes.** NV-5's local model would show it, as DG-4 would for design.
- **Where people's copy for NV-5 comes from.** Other businesses' websites can't be copied into the repository. Beta testers' text needs their agreement.
- **Other languages.** The patterns are English. NV-2 and NV-4 work in any language the model writes; NV-3 needs a list for each, checked by a native speaker.
- **Overlap with DG-2** ([product/32](32-design-guidance-for-ai.md)), still undecided: vague button labels and the same text in several sections. It adds to AS-4 ([product/24](24-styling-with-ai.md)), undecided too, and stands or falls with it. Settle both before NV-3 is planned, so that two checks don't flag one text.
- **What an AI would do with the tip.** Site Check runs by itself after the assistant changes a site, and the assistant is given what it finds, tips included; AI apps can ask for it. The tip might have them correct their own copy, or spend a reply on it. Not tried.

## 8. Decisions

All six were adopted as recommended (product owner, 2026-12-29: "Accept all six"). Recorded in `spec/02` §7 item 125.

| #    | Decision                                                                                                                                                                                                                                                         |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NV-1 | ✅ **Adopted:** the app, its help and its website never say that a text looks AI-written                                                                                                                                                                         |
| NV-2 | ✅ **Before the beta** (19 March 2027): one set of voice rules for every AI that writes for a site ([#3110](https://github.com/nexustech/webforge/issues/3110))                                                                                                  |
| NV-3 | ✅ **After v1.0:** the Site Check tip, on by default and never a reason not to publish ([#3113](https://github.com/nexustech/webforge/issues/3113))                                                                                                              |
| NV-4 | ✅ **After v1.0, with NV-3:** _More natural_ in Rewrite ([#3114](https://github.com/nexustech/webforge/issues/3114))                                                                                                                                             |
| NV-5 | ✅ **Before NV-3 is built:** its rules are measured on people's copy, and may flag at most one text in twenty ([#3112](https://github.com/nexustech/webforge/issues/3112))                                                                                       |
| NV-6 | ✅ **Adopted, now as two issues:** what a rewrite loses without saying so, before v1.0 ([#3111](https://github.com/nexustech/webforge/issues/3111)), then keeping bold, links and lists, in Phase 6 ([#3115](https://github.com/nexustech/webforge/issues/3115)) |

All are out of plan, so `spec/04` has none of them. DG-2 of [product/32](32-design-guidance-for-ai.md) is still for decision.
