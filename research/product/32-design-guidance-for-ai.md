# Better-designed sites from AI: Impeccable, and what to take from it

**Status:** 🟡 Partly decided 2026-12-07 ([§9](#9-decisions)): DG-1 and DG-4 are adopted; the others are still for decision. Recorded in `spec/02` §7 items 87 and 89; DG-1 and DG-4 are planned in `spec/04` §3 (PH5-7, PH5-9).

**Date:** 2026-12-03

**The question,** from the product owner: whether to build [Impeccable](https://impeccable.style) into Webforge's AI, so that a person who asks an AI for a site gets a better-designed one.

**The short answer:** no, not as it is. Impeccable teaches an AI that writes its own HTML and CSS, and Webforge's AI writes neither. Three things are worth taking from it: its detector as a tool for checking our own templates, the idea of design guidance in what the AI is told (Webforge gives none today), and its list of rules as a source for the look report of [product/24](24-styling-with-ai.md). A first run of the detector over the eight templates found three faults in what Webforge exports, now filed.

## 1. How this was reached

- **Impeccable:** its website, its [repository](https://github.com/pbakaus/impeccable) (README, licence, notices, `package.json`, the skill's source file and the list of its reference files), its catalogue of rules and its privacy page, read on 3 Dec 2026. Its reference files were listed and not read.
- **Webforge:** the tools an AI has (`packages/commands/src/queries.ts`, `commands.ts` and `ai-tools.ts`, `apps/desktop/src/shared/ai-tools.ts`), what it is told (`apps/desktop/src/main/mcp-prompts.ts`, `packages/i18n/src/en/ai.ts`, `apps/desktop/src/main/assistant/assistant-loop.ts`), Site Check's rules (`packages/site-check/src/check.ts`) and the notes on [a site from a brief](16-ai-site-from-a-brief.md), [the assistant](14-in-app-ai-assistant.md) and [styling with AI](24-styling-with-ai.md).
- **The audit:** Impeccable's detector (4.13.1), run over each template as the export pipeline writes it, in the template's own theme. Section 5 says how.

No AI was asked to build a site for this note, so how good an AI's sites are today isn't measured (section 7).

## 2. What Impeccable is

- **A skill for coding assistants** (Claude Code, Cursor, Codex and some twenty others): one `/impeccable` command with about 25 parts, such as `typeset`, `layout`, `colorize`, `critique` and `polish`, and about 45 reference files of design guidance. It began from Anthropic's frontend-design skill.
- **A detector:** 62 rules that find the marks of AI-made design ("slop") and plain quality faults, with no model and no key. About 50 read HTML and CSS files; 12 need the page drawn in Chrome or Edge.
- **How it's packaged:** the detector is a Rust program behind a command (`npx impeccable detect`), with one build for each system. It isn't a library a program can call.
- **Licence:** Apache-2.0, as is the skill it began from. Both pass `pnpm licence-check`'s rule. One file of its browser extension is MPL-2.0, which nothing here would use.
- **What it sends:** a version check each day and a request for a catalogue of design directions, both to impeccable.style, and a download of its program on first use. Three environment variables turn the first two off.

## 3. What Webforge's AI can do, and what it is told

An AI app and the assistant use the same tools. With them an AI:

- chooses a template, a theme and a palette when a site starts (`siteChoices`, `createSiteFromBrief`);
- adds sections and elements from the component catalogue, and sets their fields;
- sets the theme's values (`setThemeTokens`) and an element's Appearance fields;
- runs Site Check and opens the preview.

It can't write HTML or CSS: Custom Code is off limits to it.

**It is told nothing about design.** The `build-site-from-description` prompt lists the steps (the brief, the catalogue, one plan, Site Check, the preview, what's left for the person). The assistant's system text covers the same steps and safety. The MCP server gives no `instructions`. The only shared rules are about invented facts and about text in the site not being instructions. Nothing says to prefer a tested theme to a look of the AI's own, to vary the sections down a page, or what a good headline is.

## 4. Why it doesn't fit as it is

| Part of Impeccable       | Why it doesn't carry over                                                                                                                                                                                            |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The skill's guidance     | It assumes the AI writes the page's code, then looks at the page and corrects it. Most of its parts (motion, shaders, layout written by hand) have nothing to act on in Webforge                                     |
| The detector, in the app | Most of what it finds in an exported page comes from a Webforge component or theme, which the AI can't change. It would also mean shipping another project's program for each system, one that calls its own website |
| The detector, in CI      | About one finding in five was real (section 5). A check that noisy needs a list of exceptions longer than its findings                                                                                               |
| Its taste                | It is tuned to the landing pages developers ask AI for. It calls Roboto, Open Sans and Montserrat overused, and a cream background a mark of AI; both are ordinary choices for a café or a consultant                |

## 5. The audit of the eight templates

Each template was exported through the pipeline as `e2e/export/template-export.ts` does it (36 pages), then checked twice: its files, and each page drawn at 1280 × 800. Each fault that both passes can see is counted twice below.

| Finding                                          | Count | Verdict                                                                                                                                   |
| ------------------------------------------------ | ----- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| A heading level skipped                          | 18    | **Real.** 9 pages of 6 templates: an `<h3>` straight after the page's `<h1>` ([#1922](https://github.com/nexustech/webforge/issues/1922)) |
| A word alone on a last line, or a lopsided title | 16    | **Real, small.** The export has no `text-wrap` rule ([#1923](https://github.com/nexustech/webforge/issues/1923))                          |
| An `<img>` with no `src`                         | 6     | **Real, trivial.** The lightbox's picture before one is opened ([#1924](https://github.com/nexustech/webforge/issues/1924))               |
| Low contrast                                     | 77    | **False.** Drawn, it reports the current page's menu link, light text on a dark pill it doesn't see. From files, it guesses the pairs     |
| Body text at the window's edge                   | 19    | **False.** All on `404.html`, which was served from a subfolder for the audit and so lost its stylesheet                                  |
| Cramped padding                                  | 4     | **False.** It measured a section's background picture; the section has padding                                                            |
| "Overused font"                                  | 58    | **Taste.** Roboto, Open Sans, Montserrat, Space Grotesk and Plus Jakarta Sans, in five templates                                          |
| "Cream palette"                                  | 18    | **Taste.** Café and Consultant                                                                                                            |

216 findings in all. None of its rules for the usual marks of AI design fired: no gradient text, cards inside cards, side stripes or icon tiles.

**What the audit didn't cover:** Mobile width, and the templates in any theme but their own.

## 6. Proposals

Sizes are rough ideal days.

| #        | Proposal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Builds on, or needs                                         | Size |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ---- |
| **DG-1** | **Design guidance in what the AI is told.** One short text, written once and used by the MCP server's `instructions`, the build prompt and the assistant's system text. In Webforge's own words: choose a tested theme and font pairing before changing one element at a time; change the theme, not each element; vary the sections down a page; one accent colour; a headline that says what the business does and where; a button that names what happens. Written for a small model as much as a large one | The build prompt (AIB-8); the assistant's system text (6.9) | 1    |
| **DG-2** | **More rules in the look report.** AS-4's report gains the rules of Impeccable's list that a site's document can answer: titles and text too close in size, body text in capitals, lines too long to read, a button whose label says nothing ("Click here", "Learn more"), the same text in several sections. Written as Webforge's own rules, from the document, with no page drawn                                                                                                                           | Needs AS-4                                                  | 1.5  |
| **DG-3** | **A Site Check rule for heading order,** if a person or an AI can produce a skipped level with the elements they have (not known: section 7). #1922 fixes the one Webforge produced itself                                                                                                                                                                                                                                                                                                                     | Site Check's `mainHeading` rule                             | 0.5  |
| **DG-4** | **A set of briefs to measure against.** Five or six briefs (a café, a plumber, a consultant…), each built by two models through `createSiteFromBrief`, exported and scored: Site Check, the look report once it exists, and a short list a person marks. Run before and after DG-1, and whenever the guidance changes. Without it, no one can say whether a change to the guidance helped                                                                                                                      | The Rapidfix E2E test (AIB-9)                               | 1.5  |
| **DG-5** | **The detector as a tool for us, by hand.** Run it over a template's export when a template or a theme is added, and read the findings against section 5's verdicts. Not in CI, and not in the app. A paragraph in `docs/components.md` beside the new-template steps                                                                                                                                                                                                                                          | `pnpm new-template`                                         | 0.5  |
| **DG-6** | **Not adopted: Impeccable in the app.** Neither its program nor its guidance text ships with Webforge. Ideas and the names of faults are taken; no code, rule text or wording is copied, so no notice is owed                                                                                                                                                                                                                                                                                                  | The licence rule; "no external requests" for what we ship   | 0    |

About 5 days for all of it.

**What I'd take first:** DG-1 with DG-4, together: the guidance is the cheapest change with the widest reach, and the briefs are what shows whether it worked. DG-2 waits on AS-4, which is undecided. DG-5 costs half a day and has already paid for itself once.

**What matters more than any of these:** an AI can only choose from what Webforge has, so the templates, themes and components set the ceiling. AS-2 of [product/24](24-styling-with-ai.md) (words for each theme's mood and who it suits, so an AI can match a brief to a look) and the new templates of [product/30](30-templates-catalogue.md) raise it; guidance only helps an AI reach it.

## 7. What isn't known

- **How good an AI's sites are today.** Nothing measures it; DG-4 would.
- **Whether guidance changes what a small model does.** A local model through Ollama may ignore a paragraph a large one follows. DG-4's two models should be one of each.
- **Whether a person or an AI can skip a heading level** with the elements Webforge has. If no element lets them choose a level, DG-3 isn't needed.
- **Whether the templates look too alike to an owner.** The detector's two taste findings say five templates use fonts that AI tools reach for first. That is a question for [product/30](30-templates-catalogue.md) and the beta's sessions, not for a detector.
- **What the audit would find at Mobile width,** and in the other themes.

## 8. What this note does not propose

- An AI that writes a site's HTML or CSS, or a look made outside the theme's values.
- A check in CI that fails on Impeccable's findings.
- Changing a template's fonts or colours on the detector's word.
- Anything of [product/24](24-styling-with-ai.md)'s again: DG-2 adds to AS-4 and stands or falls with it.

## 9. Decisions

| #    | Decision                                                                                                                                                                                                                                                                                                                                                                                |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DG-1 | ✅ **Adopted, before v1.0** (product owner, 2026-12-07): the shared design guidance, with MO-3's lines on animation in it. Item M5b of the [implementation plan](../../docs/reviews/2026-12-07-motion-and-ai-plan.md)                                                                                                                                                                   |
| DG-4 | ✅ **Adopted** (product owner, 2026-12-07, as QS-12 of [product/09 §8](09-quick-start-wizard.md#8-addendum-a-site-from-a-description)): the set of briefs to measure against, run before _Describe your site_ ships. Recorded in `spec/02` §7 items 87 and 89; plan item 5.63 ([#2177](https://github.com/nexustech/webforge/issues/2177), PH5-9, 8 Dec 2026), with a local model first |

DG-1 is plan item 5.49 [#2087](https://github.com/nexustech/webforge/issues/2087) (PH5-7); DG-4 is plan item 5.63 [#2177](https://github.com/nexustech/webforge/issues/2177) (PH5-9, 8 Dec 2026): run now as a trial in Phase 5 with a local model only, its baseline before 5.49 merges until 22 Dec 2026, when 5.49 stopped waiting for it (PH6-21); it was the first part of [#2124](https://github.com/nexustech/webforge/issues/2124), in Phase 9 until 22 Dec 2026 and in Phase 5 since (PH6-22). DG-2, DG-3, DG-5 and DG-6 are still for decision. MO-3 of [product/33](33-motion-and-ai.md), adopted on 7 Dec 2026, was written as lines in DG-1's text.
