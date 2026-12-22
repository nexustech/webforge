# Movement on a site, and asking an AI for it

**Status:** ✅ Decided 2026-12-07 ([§11](#11-decisions)), except MO-8, kept open. Recorded in `spec/02` §7 items 87 and 88; planned in `spec/04` §3 as PH5-7 and, for the custom-components build, PH5-8. The product owner's direction of 6 Dec 2026 is custom components (MO-7, planned in section 8).

**Date:** 2026-12-06

**The question,** from the product owner: a possible beta tester tried Webforge on 6 Dec 2026, and their first question was whether an AI could add transitions and effects, as the sites AI tools make have them and they impress people who aren't technical. What do competitors offer, desktop builders above all, with RapidWeaver Elements as the main rival?

**The short answer:** the gap is smaller than the question suggests. Of ten desktop builders, only Sitely says an AI can set its animations, and no page of Elements' that could be read says its assistant does. The expectation comes from hosted builders and prompt-to-site tools, whose sites move without being asked. Webforge has entrance animations and hover effects already, but no template uses an entrance and its AI is told nothing about movement. A site-wide setting and a few lines of guidance answer the tester at low cost. Components of a person's own, which an AI can write, are the larger answer and the product owner's direction: section 8 plans them, written in React and exported as HTML, with the code drawn outside the editor's page.

## 1. How this was reached

- **Elements:** Realmac's forum threads on its AI (19 Mar, 11 Jun and 4 Sep 2026), its product page, the MotionForge add-on's page and a third-party component's thread, read on 6 Dec 2026. Its docs pages on AI and on the animations control returned "not found", and its release notes didn't load.
- **Nine other desktop builders:** each one's home page and its AI and animation pages where they loaded (Bootstrap Studio, Pinegrow, Blocs, Mobirise, Nicepage, Sitely, WebSite X5, EverWeb, WYSIWYG Web Builder). None was run.
- **Hosted builders and site generators:** help pages, changelogs and product pages of Framer, Wix, Squarespace, Hostinger, Webflow, Durable, 10Web, GoDaddy, Canva, Lovable, Bolt and v0, with third-party articles where a vendor says nothing. Several Webflow pages and 10Web's help article didn't load; what is said of them comes from search summaries.
- **For section 8:** Elements' guide to building a site with AI and its two sister guides; Onlook's `v1` branch and `onlook-dev/desktop`, with its `main` again; the component pages of Framer, Webflow, Plasmic, Builder.io, Puck and Elements; and Webforge's component contract, registry, canvas, export, Custom Code, file format, AI tools and security settings.
- **Webforge:** the entrance and hover fields (`packages/site-components/src/motion.ts`), the templates (`packages/templates/src`), the catalogue an AI reads (`catalogue-data.json`) and what an AI is told (`apps/desktop/src/main/mcp-prompts.ts`, `packages/i18n/src/en/ai.ts`).

No AI was asked to add movement to a Webforge site for this note (section 9).

## 2. RapidWeaver Elements

- **Its AI:** an AI Assistant on the person's own OpenAI or Anthropic key, and an MCP server for outside AI apps, announced on 4 Sep 2026 and in 3.0 (out of beta on 15 Sep). An AI Writing Assistant from March 2026 runs on Realmac's servers and uses credits from the subscription.
- **Where its striking effects come from:** the assistant writes custom components in code, with Inspector controls it makes for them. Realmac's examples are an effect that follows the pointer and 3D objects. Custom components are in its Plus and Pro plans, not Base.
- **Movement without AI:** fade, slide and stagger on scroll; scale, rotate and lift on hover; 3D transforms.
- **An add-on:** MotionForge, by a third party, $99: a suite built on GSAP with timelines, scroll triggers, dragging and text animation. Its page doesn't say an AI can use it.
- **AI and movement:** no page read says the assistant sets scroll or hover effects. The nearest is a third-party scroll component sold as "AI-ready": each option has a description in plain words, so a person asks for "a slower, softer scroll" and the AI sets the values.
- **Its guide to building a site with AI** (12 Nov 2026) puts Elements between AI site generators, where the site stays with the platform, and AI that writes code a person must host and look after: the AI builds pages the person can see, mend by hand and publish anywhere. Both routes are on every plan. One example asks for "a reusable testimonial component with controls for the quote, name, role and photo". Each project has an _AI Memory_ of its purpose, tone and design decisions. The guide names no approval step, undo or history, and no animations.
- **What its users talk about:** in the AI threads, what it costs and whether they can use an AI account they already pay for. Movement comes up once, in a sample prompt.

## 3. Other desktop builders

| Product                  | AI                                                       | Movement built in                                   | Can an AI set it?                                    |
| ------------------------ | -------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------- |
| Sitely 8                 | A site generator; an MCP server (Mac)                    | Keyframes, timelines, animated text, parallax       | **Yes:** animations and timelines, not animated text |
| Bootstrap Studio         | A chat assistant, own key                                | Scroll, hover and load presets                      | Not stated                                           |
| Pinegrow 10.1            | An assistant, an MCP server; own key or Pinegrow credits | Interactions add-on ($50 a year): scenes, timelines | Not stated                                           |
| WYSIWYG Web Builder 21.5 | A site from text or a picture, own key                   | Over 150 presets, a keyframe manager                | Not stated; its AI writes code snippets              |
| Blocs 7                  | An MCP server (beta, 26 Nov 2026)                        | Custom interactions                                 | Not stated                                           |
| Nicepage                 | AI page, block and text builders                         | Scroll and hover presets                            | Not stated                                           |
| WebSite X5               | An assistant that makes a whole project                  | Scroll, parallax and small animations               | Not stated                                           |
| Mobirise                 | A site generator with changes by chat                    | None found                                          | Not stated                                           |
| EverWeb 4.6              | None found                                               | None found                                          | –                                                    |

"Not stated" means the pages read don't say; none of these was run to find out.

## 4. Where the expectation comes from

- **Framer:** its agent applies appear, scroll, hover and text effects in a live project; page transitions are built in.
- **Webflow:** its AI site builder says a new site comes with a baseline set of animations, and since 21 Sep 2026 an outside AI app can create interactions through its MCP server.
- **Hostinger:** one animation for the whole site, chosen in the site's styles (fade, slide, scale, blur in, rise), or one per element; a logo strip that runs, running text and shimmering text since July 2026.
- **Wix and Squarespace:** entrance, loop, scroll and pointer effects, set by hand. No page read says their AI applies them.
- **Lovable, Bolt, v0:** third-party guides say their sites get hover transitions unasked, and scroll reveals and staggered cards when asked.

**The effects seen most often:** fade or slide up on scroll; cards arriving one after another; a lift on hover; a strip of logos that runs; moving gradients and shimmer; a headline revealed word by word; numbers that count up; transitions between pages. This list is a reading of feature lists and articles, not a count.

## 5. The case against too much of it

- **Criticism of AI-made sites:** two Y Combinator partners named pointless hover effects, sections that fade in and out, and lights that follow the pointer among the marks of an AI-built site (May 2026).
- **Reading:** Nielsen Norman Group found that text revealed on scroll slowed readers and was taken for a slow page. Its advice: move secondary content only, once.
- **Speed:** a browser doesn't count an invisible element as the page's largest content, so a hero that fades in scores as slow.
- **Accessibility:** WCAG 2.3.3 asks that movement started by scrolling can be turned off; honouring the visitor's reduced-motion setting meets it. Webforge does so already.

**No evidence was found** that owners choose a builder by its effects: no forum thread, review or study. The case rests on one tester and on what the market ships.

## 6. Where Webforge stands

- **It has:** an _Entrance animation_ on every section and on 14 elements, among them the Heading, Text, Image, Button, Icon, List and Columns (Fade, three slides, Zoom, with a delay); a _Hover effect_ on the Button, Image, Icon and cards (Lift, Grow, Tilt, Lift and shadow, Shadow, Darken, Underline, with speed and easing). Both are CSS with one small observer, stop for visitors who prefer less motion, and work from disk (F-DS-5).
- **No template uses an entrance.** A hover effect is set in six places across them. A new site stands still until its owner finds the setting, section by section.
- **Its AI is told nothing about movement.** The fields are in the catalogue an AI reads, so an AI can set them; nothing suggests that it should, or how much.
- **It lacks:** one setting for the whole site, cards that arrive one after another, blur in, a running strip, numbers that count up, a headline revealed by word, and transitions between pages.

## 7. Proposals

Sizes are rough ideal days.

| #        | Proposal                                                                                                                                                                                                                                                                  | Builds on, or needs                                        | Size |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ---- |
| **MO-1** | **Movement for the whole site, in the theme.** One setting, such as _Off_, _Subtle_ and _Lively_: every section gets an entrance and its cards arrive one after another. A section's or element's own setting wins. One click for a person, and one theme value for an AI | F-DS-5's fields and observer; the theme's values           | 3    |
| **MO-2** | **Templates start on _Subtle_,** so a new site moves on its first preview                                                                                                                                                                                                 | Needs MO-1                                                 | 0.5  |
| **MO-3** | **Movement in what the AI is told:** a few lines in DG-1's text (set the site's movement, not each section; none on the hero's main heading or picture; less is more), and an example in _Things you can ask_                                                             | DG-1 of [product/32](32-design-guidance-for-ai.md); 5.21   | 0.5  |
| **MO-4** | **_More movement_ and _Calmer_ among the nudges** after a styling change                                                                                                                                                                                                  | Needs MO-1 and AS-9 of [product/24](24-styling-with-ai.md) | 0.5  |
| **MO-5** | **A few more presets:** blur in; numbers that count up, on Stats; a strip of logos that runs; a headline revealed word by word. CSS with the same observer, none of it on the page's largest element                                                                      | F-DS-5; the Stats and Logos sections                       | 4    |
| **MO-6** | **Transitions between pages,** with the browser's own view transitions. A trial first: whether they work between two files opened from disk isn't known, and Firefox's support is partial. Where they don't work, the page simply loads                                   | The exported-site E2E suite                                | 1.5  |
| **MO-7** | **Custom components,** written by a person or an AI (section 8)                                                                                                                                                                                                           | S19; ADR 0023; a trial first (MO-12)                       | –    |
| **MO-8** | **Not adopted: timelines and keyframes** (what MotionForge, Sitely and Pinegrow's add-on offer). A designer's tool; presets cover what an owner asks for                                                                                                                  | –                                                          | 0    |

About 10 days for MO-1 to MO-6.

**What I'd take first:** MO-1 with MO-2 and MO-3. Together they answer the tester's question: a new site moves, and "add some movement" is one request an AI can meet in one step.

### 7.1 MO-7: components a person or an AI makes

The product owner's direction, 6 Dec 2026: Webforge as a website builder made for AI whose result a person can still edit by hand, with custom components as the feature that carries it. Section 8 is the plan. It replaces this note's first recommendation ("not now"), and four decisions in it are the product owner's (MO-9 to MO-11, and MO-13).

## 8. Custom components: the plan

**What was asked for:** a person makes a component of their own. It is written in React, and what it declares shows in the Edit panel. The person can read its code and edit it by hand, with a check that it is correct. An AI can be asked for one: a hero with three buttons and a carousel of pictures, or a card that flips when the pointer is over it. A component can be saved to a library and used on other sites. Some checks stop outside resources being added; they read the code and can't catch every case.

### 8.1 What Webforge has to build on, and what stands in the way

Read from the code on 6 Dec 2026.

**In its favour:**

- **Built-in components are React already.** Each is a definition with fields, defaults and a `render` that returns React (`packages/site-components/src/library.ts`, `define.ts`). A custom component can use the same contract, and the Edit panel is drawn from the fields as it is today.
- **New Tailwind classes get their CSS.** The site's stylesheet is compiled for each site from the classes in the drawn HTML, on the canvas and in the export (ADR 0005).
- **A way to approve code exists:** Custom Code's trusted code (ADR 0019), where code builds only once its owner wrote or confirmed it.
- **CodeMirror is in the app,** for the stylesheet editor (6.8).
- **A carousel script exists** (`behaviours/carousel.js`), among fourteen behaviours.

**In the way:**

| Constraint                              | What it means                                                                                                                                                                                              |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The exported site has no React**      | A page is drawn once to HTML (`renderToStaticMarkup`); what moves afterwards is a behaviour script. A component's React state and event handlers would not run on the published site                       |
| **Nothing can compile or run new code** | The editor's window forbids evaluating code (`script-src 'self'`), no compiler ships with the app, and ADR 0023 says no script of the site's or the person's ever runs in the canvas or the editor's page  |
| **The list of components is fixed**     | `siteLibrary` is built with the app and read by the editor, the export worker, the canvas's CSS and, as `catalogue-data.json`, by AI tools and Site Check. A site's own component has to reach all of them |
| **Field kinds are a closed list**       | A custom component's fields must be kinds Webforge has (text, rich text, choice, switch, slider, colour, spacing, picture, link, icon, list and so on)                                                     |
| **AI is kept from code**                | S19 and R10: AI tools can't see, add or change anything with a code field                                                                                                                                  |
| **The file format**                     | An unknown component type shows a placeholder on the canvas and fails the export. A new stored shape is a new format version with a migration (ADR 0012)                                                   |
| **Earlier decisions**                   | "No runtime plugin loader" (plan item 2.19); a plugin API is long-term (GA4); a code editor for components was judged too technical ([product/06](06-editor-ui-ux-parity.md))                              |

### 8.2 The design

**One file for each component,** in TypeScript and React, exporting what a built-in component's definition has: a label, its fields, their defaults and a `render`. Fields carry a line in plain words for an AI, as Puck's and Elements' do.

**Written in React, exported as HTML,** as built-in components are. What moves on the published site comes in three tiers:

| Tier                       | What it covers                                                                      | What ships                                                           |
| -------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| **1. CSS only**            | The card that flips, gradients, shimmer, a running strip, reveals on scroll         | HTML and CSS. No script                                              |
| **2. Webforge's scripts**  | The hero's carousel, tabs, a lightbox: the component declares the behaviour it uses | The script Webforge already ships and tests                          |
| **3. A script of its own** | Anything else                                                                       | A classic script, Advanced only, through trusted code. A later phase |

**Where the code runs.** ADR 0023 and the window's rule against evaluating code both stay:

- it is **compiled** in the background worker, by a compiler written in JavaScript, so there is no program to package for each system;
- it is **drawn** in a hidden view of its own: sandboxed, its own partition, no preload, no network. Only the HTML comes back, and the canvas shows that HTML;
- the cost: a short wait after each change, as the canvas's CSS has now, and no elements dropped inside a custom component at first. A list of items is fine.

**The check,** before a component reaches the canvas or the library:

1. it parses and compiles;
2. it imports nothing but React and Webforge's own helpers;
3. a read of the code finds no web addresses, no network calls and no script written into the page;
4. its fields are valid kinds, each with a default;
5. it draws once with its defaults, and the HTML passes Site Check's outside-resources rule.

The check reads code and can't see every case. What protects the editor is the hidden view, not the check; and tiers 1 and 2 put no new script on the published site.

**AI.** Two tools, to create a component and to change one. Each takes the whole file and answers with the check's errors, so the AI corrects it and tries again, up to a limit. It is one undo step, with a review card that shows the component drawn, and the code counts as untrusted until the owner keeps it. S19 is amended narrowly: custom components yes, Custom Code still no. A component's code is sent to the model, so the consent wording changes.

**Editing by hand.** A code view on CodeMirror with the check's errors beside the line, in Advanced mode. In Simple mode an owner asks an AI and uses the Edit panel.

**Where components are kept.** In two places; the site's copy is the one that counts.

- **In the site's file.** Each component's source is a new part of the site in the `.wforge` file, beside the theme, Media and Custom Code. The site still stands alone: a backup, Version History, undo and a copy sent to someone all carry its components. It is a new format version with a migration (ADR 0012).
- **In _My components_, on the computer.** A folder in the app's own data, one file for each component: its source, its name and description, a thumbnail and a version.

**Sharing between sites.**

- **_Save to My components_** in a site puts a copy in the library. **_Add from My components_** copies it into another site.
- **A copy, not a link** (MO-13): a change in one site never reaches another without its owner knowing.
- **Updates are offered.** When the library's copy is newer than a site's, the site shows that an update is there and the owner chooses; _Save changes back to My components_ is the same the other way.
- **Between computers and people:** a component is exported as one file and imported elsewhere. An imported component is untrusted code: it passes the check, and the owner confirms it before it is drawn, as with Custom Code (ADR 0019).
- **A name of its own:** a custom component's type is kept apart from the built-in types and from another site's component of the same name.
- **App upgrades:** each component records the version of the component contract it was written for, so a later Webforge can migrate it or say it can't.
- **Not planned:** a gallery or marketplace online. It needs a server, and it is long-term (GA4).

**Reaching every reader.** The site's components are added to the built-in list for the editor, the export worker and the canvas's CSS, and to the catalogue for AI tools and Site Check.

### 8.3 Phases

Sizes are guesses until the trial.

| Phase | What                                                                                                                                                                    | Size      |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| 0     | **A trial, an ADR and a security review** (MO-12): the hidden view, the compiler, and a site's components reaching the editor, the export, the catalogue and Site Check | 3–4       |
| 1     | Components written by hand, tiers 1 and 2, from the file to the exported page                                                                                           | Not sized |
| 2     | The check and the code view                                                                                                                                             | Not sized |
| 3     | The AI's two tools and the review card                                                                                                                                  | Not sized |
| 4     | _My components_, across sites                                                                                                                                           | Not sized |
| 5     | A script of its own (tier 3); elements inside a component                                                                                                               | Later     |

Phases 1 to 4: perhaps 30 to 45 days. The trial sizes them.

### 8.4 What others do

- **Onlook** ([competitors/04](../competitors/04-onlook.md), and its `v1` branch and `onlook-dev/desktop`, read again for this). Its first desktop app listed a project's components by scanning files, and read an instance's properties from what was written on it, so a property not yet set was invisible. Its present app has no component panel; what it reuses is an _Artifact_, one HTML document in a library, refused whole if it has a module, an outside address or a dynamic import, and drawn in an isolated page with no network.
- **Framer, Webflow, Plasmic, Builder.io and Puck** all have the code declare its properties (`addPropertyControls`, `declareComponent`, `registerComponent`, `fields`), with a default for each, a condition for showing each, and a description.
- **Webflow** gives each code component its own React root in a shadow DOM, which cuts it off from the site's styles, and a component its AI makes can't be edited visually or exported.
- **Puck's** paid AI service has a mode that makes new component types while the editor runs, kept in the page's data. The licence rule keeps it out of Webforge; it shows Puck's list of components can grow while it runs.
- **Elements:** a component is a folder with a properties file (groups of controls, each with a default, a format such as a Tailwind class, a condition and a note for AI), templates in its own template language, and a script run at build time.

**To take:**

- the properties declared in the code, never read from use, with a line for AI on each;
- a narrow rule for what a component may bring, refusing the whole component;
- one strip for errors with a _Fix_ button that sends the error to the AI;
- _Restore to here_ for each of the AI's turns, which `HistoryManager` gives;
- a warning when a hand edit and an AI's edit meet;
- telling the AI the site's theme, and asking for theme colours over fixed ones.

**To avoid:**

- a development server or package manager for the person's code: Onlook's main support cost on the desktop, and the reason it left for the web and came back;
- a second model to merge an AI's edit into a file, Onlook's least reliable step. A whole file and the check is simpler;
- marks written into the code to find an element, kept safe by telling the AI not to touch them;
- a shadow DOM for each component;
- a library whose copies are the same thing, with no history.

### 8.5 The direction

Elements' guide of 12 Nov 2026 sells this position: an AI builds pages a person can see, mend by hand and publish anywhere. Webforge's differences from what that guide describes are Windows, one undo step and a review card for every AI change, and output that is checked.

The risk is the audience. Code is the furthest thing from an owner who isn't technical, and the beta hasn't yet shown how many would ask for a component of their own.

### 8.6 For the product owner

| #         | Decision                                                                                                             | Recommendation                                                                                           |
| --------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **MO-9**  | **Exported as HTML, or with React.** React on the published site would let a component keep state and handlers there | HTML. React there breaks "no framework" and "works from disk"                                            |
| **MO-10** | **An AI may write a custom component's code,** amending S19 for custom components only                               | Yes, with the check, the hidden view, the review card and trusted code. Without it the feature has no AI |
| **MO-11** | **Before or after the beta**                                                                                         | The trial now; the build after the first beta sessions                                                   |
| **MO-12** | **The trial of phase 0**                                                                                             | Take it: it sizes the rest and answers section 9's questions about it                                    |
| **MO-13** | **A copy or a link,** for a component used on several sites. A link changes every site at once                       | A copy, with updates offered. Onlook's library links, with no history                                    |

Adopting MO-7 also replaces "no runtime plugin loader" (2.19) and brings GA4's long-term plugin API forward in a narrower form; both would be recorded with the decision.

## 9. What isn't known

- **Whether an AI sets Webforge's entrance and hover fields well today,** or at all without being told. Nothing was run.
- **What Elements' assistant does when asked for an animation.** Its docs didn't load, and Elements wasn't run.
- **Whether sites from Wix, Squarespace, Hostinger or Framer move by default** when an AI makes them. No vendor says.
- **Whether owners choose by effects.** One tester asked first; the beta's sessions can count how many do.
- **Whether view transitions work between files opened from disk** (MO-6's trial).
- **What movement costs a real template's speed score.** MO-2 should measure one before and after.
- **Whether the hidden view can draw a component fast enough** to feel live on the canvas, and how its HTML comes back with no preload. MO-12's trial.
- **Which compiler,** and whether it runs in the worker of the packaged app. MO-12's trial.
- **Whether a custom component can use a built-in behaviour** such as the carousel: the scripts read `data-wf-*` attributes, which only Webforge's components write today.
- **How text in a custom component is edited:** on the canvas, as built-in text is, or in the Edit panel only.
- **How many owners would ask for a component of their own.** The beta's sessions.
- **What happens to a component's sample pictures** when it is saved or sent: carried in its file and copied into the site's Media when it is added, or left as placeholders.
- **Whether _My components_ is safe in a folder that syncs** (OneDrive, iCloud), as a site's file is warned about (1.5).

## 10. What this note does not propose

- Movement that ignores a visitor's reduced-motion setting, or that hides content from a page without JavaScript.
- A library from outside (GSAP, AOS, Animate.css) in the exported site.
- Parallax or effects that take over scrolling.
- React, or any framework, in the exported site (MO-9's recommendation).
- A development server, a package manager or packages from outside for a component's code.
- An AI that can reach Custom Code: S19 stays for it.

## 11. Decisions

Product owner, 2026-12-07, asked in two rounds. Recorded in `spec/02` §7 items 87 and 88; planned in `spec/04` §3 as PH5-7 and, for the custom-components build, PH5-8. The issues are in [the implementation plan](../../docs/reviews/2026-12-07-motion-and-ai-plan.md#8-the-issues).

| #     | Decision                                                                                                                                                                                                                                                                                            |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MO-1  | ✅ **Before v1.0:** movement for the whole site, in the theme                                                                                                                                                                                                                                       |
| MO-2  | ✅ **Before v1.0:** templates start on _Subtle_                                                                                                                                                                                                                                                     |
| MO-3  | ✅ **Before v1.0:** movement in what the AI is told. It was proposed as lines in DG-1's text; DG-1 was adopted the same day, and the two go together (below)                                                                                                                                        |
| MO-4  | ✅ **Adopted:** _More movement_ and _Calmer_ among the nudges. It needs AS-9, which is undecided, so it waits for that decision                                                                                                                                                                     |
| MO-5  | ✅ **Adopted,** proposed for v1.1: the further presets                                                                                                                                                                                                                                              |
| MO-6  | ✅ **Adopted,** proposed for v1.1: transitions between pages, with its trial first                                                                                                                                                                                                                  |
| MO-7  | ✅ **Adopted as the direction:** custom components, as section 8 plans them. Built after the first beta sessions (MO-11); before the beta since 22 Dec 2026 (PH6-22)                                                                                                                                |
| MO-8  | ⏳ **Kept open:** timelines and keyframes. Looked at again after the beta                                                                                                                                                                                                                           |
| MO-9  | ✅ **Static HTML.** A custom component is written in React and exported as HTML; no React in the exported site                                                                                                                                                                                      |
| MO-10 | ✅ **Yes, with the safeguards:** an AI may write a custom component's code, behind the check, the hidden view, the review card and trusted code. S19 is amended for custom components only; Custom Code stays out of an AI's reach                                                                  |
| MO-11 | ✅ **The trial now, the build after the first beta sessions.** Planned as PH5-8 (7 Dec 2026): F1 in Phase 5 after the first beta sessions, C1–C16 in Phase 9 ([ADR 0028](../../docs/adr/0028-custom-components.md)). Amended 22 Dec 2026 (PH6-22): F1 and C1–C13 before the beta starts, in Phase 5 |
| MO-12 | ✅ **Adopted:** the trial, the ADR and the security review of phase 0, 3–4 days                                                                                                                                                                                                                     |
| MO-13 | ✅ **A copy, with updates offered**                                                                                                                                                                                                                                                                 |

MO-4 to MO-6 were chosen from a list that proposed v1.1 for MO-5 and MO-6; where each goes is settled when they are planned.

**Added the same day,** from the [implementation plan](../../docs/reviews/2026-12-07-motion-and-ai-plan.md)'s questions:

- **MO-1's setting is called Animations** (Off, Subtle, Lively); _Movement_ stays the hover's label.
- **MO-2 covers every template but Blank, and _Try an example_ sites.** It is set where a new site is made, as a new site doesn't use its template's stored theme.
- **MO-5 is without the numbers that count up:** CC-11 stands. Its logo strip is BS9-6 and MO-6 is BS9-9, both decided for v1.1 before this note; each is one item.
- **MO-3's text goes with DG-1,** adopted for before v1.0.
- **MO-5 and MO-6 are placed after v1.0,** in Phase 8, not in v1.1 as first proposed. Their sizes in the plan differ from this note's: MO-5 is 3.5 days without the count-up, and MO-12's trial is 4.5 with the type check and the ADR.
- **The animation items merge before the beta starts;** during it, nothing merges that changes the file format.
- **A type check is tried with the trial** (TypeScript 6, half a day).
- **Planned as PH5-7** in [`spec/04` §3](../../spec/04-implementation-plan.md#3-timeline): MO-1 is 5.44 to 5.46, MO-2 is 5.47, MO-3 is 5.48, the trial is 5.50 to 5.52 and the format floor is 5.53.
- **An optional setting with a safe default is not a change of format** for the rule above (product owner, 7 Dec 2026). MO-1's value still takes a version step, as an older build would otherwise refuse the file; it merges before the beta starts.
- **A format floor** just before the beta starts: formats older than the beta's are no longer read, as only the product owner has sites made with the prereleases.

**Decided from the trial** (7 Dec 2026, [ADR 0028](../../docs/adr/0028-custom-components.md), from the results on [#2088](https://github.com/nexustech/webforge/issues/2088) and [#2089](https://github.com/nexustech/webforge/issues/2089)). Architecture decisions, recorded in the ADR rather than given product decision IDs:

- **sucrase compiles,** in the export worker: 0.7–1 ms a component, against 2.6–4.7 ms for TypeScript 6's `transpileModule`, and 519 kB against 9 MB in the worker.
- **The way back is a request to the hidden view's own scheme,** read up to 2 MB. Not the debugger, which holds a result of any size in main's memory.
- **No draw holds up start-up or the opening of a site.** Each component's label, fields and defaults are kept in the site file, and a placeholder shows until it is drawn. As first built, one hostile component held up the editor's start for 6.7 s on Windows and 50 s on macOS.
- **The draw timeout and a memory limit for each view bound a component,** not the renderer, which let one allocate for 3 minutes on Linux. A component whose draw fails is drawn again alone, and marked failing, not drawn again, only if it fails there too.
- **Type errors from TypeScript 6,** in a process of its own that starts with the code view, worded for people.
- **The build (section 8.3's phases 1 to 4) is proposed at about 37 days with F1,** after the first beta sessions (item 87), for the product owner to decide (decided: item 88, PH5-8). Its new part of the site file can't merge during the beta.

## Sources

- **Elements:** [AI is coming to Elements](https://forums.realmacsoftware.com/t/ai-is-coming-to-elements/56621) · [AI custom components](https://forums.realmacsoftware.com/t/build-anything-with-ai-custom-components-coming-soon/57521) · [AI Writing Assistant](https://forums.realmacsoftware.com/t/introducing-elements-ai-writing-assistant/55201) · [product page](https://www.realmacsoftware.com/rapidweaver/) · [MotionForge](https://www.realmacsoftware.com/rapidweaver/add-ons/motionforge/) · [Custom Scroll](https://forums.realmacsoftware.com/t/custom-scroll-speed-inertia-and-navigation-response/56254)
- **Desktop builders:** [Sitely's agent](https://sitely.app/docs/agent.html) · Bootstrap Studio's [AI Assistant](https://bootstrapstudio.io/docs/ai-assistant.html) and [animations](https://bootstrapstudio.io/docs/animations.html) · [Pinegrow's AI assistant](https://pinegrow.com/docs/ai-assistant/) · WYSIWYG Web Builder's [AI](https://www.wysiwygwebbuilder.com/aiwebsite.html) and [animations](https://www.wysiwygwebbuilder.com/animation.html) · [Blocs' release notes](https://blocsapp.com/release-notes/) · [Nicepage's features](https://nicepage.com/features) · [WebSite X5](https://www.websitex5.com/) · [Mobirise AI](https://ai.mobirise.com/) · [EverWeb](https://www.everwebapp.com/)
- **Hosted builders and generators:** Framer's [animations](https://www.framer.com/academy/lessons/framer-animations-overview) and [page effects](https://www.framer.com/academy/lessons/page-effects) · Webflow's [MCP changelog](https://developers.webflow.com/home/changelog/2026/9/21) and [AI site builder](https://webflow.com/updates/ai-site-builder-evolved) · Hostinger's [animations](https://www.hostinger.com/support/6463358-hostinger-ai-builder-manual-mode-how-to-add-animations/) and [changelog](https://www.hostinger.com/changelog/new-animations-and-interactive-elements-for-website-builder) · [Wix's animations](https://support.wix.com/en/article/wix-harmony-editor-adding-and-customizing-an-animation) · [Squarespace's Finish Layer](https://www.squarespace.com/blog/finish-layer-website-design-tools) · [Motion in Lovable](https://till-freitag.com/en/blog/framer-motion-in-lovable)
- **Custom components:** Elements' [guide to building with AI](https://www.realmacsoftware.com/rapidweaver/guides/how-to-build-a-website-with-ai/) and [components reference](https://docs.realmacsoftware.com/elements/api-reference/components.md) · [Onlook](https://github.com/onlook-dev/onlook) · [Framer's property controls](https://www.framer.com/developers/property-controls) · [Webflow's code components](https://developers.webflow.com/code-components/define-code-component) · [Plasmic's code components](https://docs.plasmic.app/learn/code-components-ref/) · [Builder.io's custom components](https://www.builder.io/c/docs/custom-components-setup) · Puck's [component config](https://puckeditor.com/docs/api-reference/configuration/component-config) and [AI design mode](https://puckeditor.com/docs/cloud/ai/design-mode)
- **Against too much:** [Search Engine Journal](https://searchenginejournal.com/7-common-ai-website-mistakes-that-are-easy-to-avoid/574196/) · [Nielsen Norman Group](https://www.nngroup.com/articles/scroll-animations/) · [WCAG 2.3.3](https://www.w3.org/WAI/WCAG21/Understanding/animation-from-interactions) · [Shopify on the largest content and animations](https://shopify.dev/docs/storefronts/themes/best-practices/performance/dont-hide-lcp-image-behind-animations) · [view transitions between pages](https://developer.chrome.com/docs/web-platform/view-transitions/cross-document)
