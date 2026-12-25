# Theme Studio, if we built it again

**Status:** ✅ Decided 2026-12-07 ([§9](#9-decisions)): Theme Studio v2 is a view of the editor, its foundation (TS-17, TS-20, TS-23) comes before v1.0 and the rest after; TS-4 is not adopted for now. Recorded in `spec/02` §7 item 87; not yet in the plan (`spec/04`). [§5](#5-one-way-of-styling-and-no-modes) is a second pass that would replace TS-1, TS-2 and TS-8. [§6](#6-theme-panel-v2-and-theme-studio-v2) is a third: Theme panel v2 and Theme Studio v2, with a value of your own for any setting and fonts of your own. [§7](#7-theme-studio-as-a-view-of-the-editor) is a fourth, of 27 Nov: Theme Studio v2 as a view of the editor in place of a window, with what the canvas code allows and what other builders do.

**Date:** 2026-11-21

**The question,** from the product owner: imagine Theme Studio had to be built from scratch. What would change?

**The short answer:** keep the model underneath, and rebuild how a person meets it. Colours as roles, contrast checked where a colour is chosen, themes to start from and one undo step per change are the strongest part of Webforge's styling ([Onlook comparison §8](../competitors/04-onlook.md#8-addendum-colour-picker-theming-and-styling)). What a person sees is a window of settings, shown on a page that isn't theirs.

## 1. How this was reached

From the help page [Themes](../../docs/help/themes.md), the code (`apps/desktop/src/renderer/theme/studio/`, `packages/model/src/theme.ts`), the notes on [component theming](11-component-theming.md) and [theme colours](18-theme-colours-and-code-editing.md), and the [trial of Webforge's own website](../../docs/testing/own-website-with-claude-code.md), whose log is on [#1230](https://github.com/nexustech/webforge/issues/1230). Theme Studio was not sat down with and used end to end for this note, so the proposals are a view to test, not findings.

## 2. What stays

- **Colours are roles** (ADR 0009), so a change reaches every page and a contrast check can reach every colour.
- **Fifteen themes to start from,** and "your own version" saved unasked on the first change.
- **Contrast checked where the colour is chosen,** with a colour suggested.
- **Every change is one undo step,** and a site carries its own copy of its theme.
- **No free values as the main path.** Per-element spacing and raw values are why sites made in designer tools drift and can't be given a new theme. [§6](#6-theme-panel-v2-and-theme-studio-v2) changes this for the theme's own settings only: a value of your own, within limits, that still reaches every page.

## 3. What is in the way today

| #   | Today                                                                                                                                                                      | Why it gets in the way                                                                                                              |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Colours, Text and Styles are previewed on a **sample page** (`samplePageOf`, `ThemeStudio.tsx`)                                                                            | The only question a person has is "does my Home page look right", and the window doesn't show it                                    |
| 2   | **Two places, two ways of applying:** the Theme panel and Theme Studio hold overlapping settings; most apply at once, but Components keeps a draft until **Apply Changes** | The person has to learn which is which                                                                                              |
| 3   | **The list is of settings:** corners, shadows, border width, room around things                                                                                            | An owner thinks "more modern" or "warmer", not "border width"                                                                       |
| 4   | **Colours from an Image…** is one button in the Colours tab                                                                                                                | The logo is where most businesses' colours start; it should be the way in                                                           |
| 5   | **A theme is light or dark** (`scheme`), with a second set of colours for reversed sections                                                                                | The trial's dark look took hand work: a black Surface forced the third surface nearly as dark, and white on the brand colour failed |
| 6   | **Contrast warns after the choice**                                                                                                                                        | The person picks, is told no, and picks again                                                                                       |
| 7   | **A size for each heading level,** from a list that ends at `6xl`, and three steps of letter spacing                                                                       | A scale goes out of proportion by hand, and the trial's large headline wasn't reachable                                             |
| 8   | **Components are chosen from a list** of kinds                                                                                                                             | The person has to know what the thing is called                                                                                     |
| 9   | **Your own themes stay on the computer**                                                                                                                                   | A theme can't be handed to someone else or carried to another computer, except inside a site                                        |

**Seen in a demo** (reported by the product owner, 7 Dec 2026): shown to a person new to Webforge, Theme Studio seemed too much to take in. One person and one showing, with nothing measured, but it is the first time v1 has been put in front of someone, and it agrees with rows 2, 3 and 8.

It also raises what this note leaves out: an AI as the simple way in. Described once, a look could be offered as two or three to choose from on the person's own page (AS-3 of [product/24](24-styling-with-ai.md), with TS-28's **Keep** and **Go Back**), with Theme Studio kept for those who want its controls. Theme Studio has no AI in it today; an AI app or the assistant reads the theme and sets its values from outside (`theme`, `setThemeTokens`), and [product/24](24-styling-with-ai.md) says why that works poorly. TS-17's one description of every theme setting is what an AI would read too.

## 4. Proposals

Sizes are rough ideal days. Each says what it builds on, so nothing already planned is proposed twice.

| #        | Proposal                                                                                                                                                                                                                                                                                                           | Builds on                                                        | Size   |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- | ------ |
| **TS-1** | **The preview is your own site.** Theme Studio shows the site's pages, with a page to choose and Desktop and Mobile, as the theme changes. The sample page stays for a site with nothing on it                                                                                                                     | CT-11's preview; a theme colour live on the canvas (OL-18, 5.30) | 2      |
| **TS-2** | **One way of applying, everywhere.** Components changes show live as the other tabs' do, with **Before** and **After** to compare and Undo to take back; the draft bar goes. The Theme panel and Theme Studio draw the same controls from one list, so a setting is never in one and not the other                 | LF-15 (a change applies at once with Undo)                       | 2.5    |
| **TS-3** | **Start with the feel.** A first tab of four choices that each move several settings together: _plain to bold_, _tight to airy_, _sharp to soft_, _quiet to colourful_. Each shows its effect on the preview; the settings they move stay one level down, as now                                                   | The theme's tokens; nothing new in the model                     | 3      |
| **TS-4** | **Start from your logo.** Choose the logo; Webforge suggests the Brand colour, three whole sets of colours that pass the contrast checks, and a font pairing for each. One click takes a set. The logo goes to Site Settings for the Header (HF-1)                                                                 | Colours from an Image (PG-2); your colours (TC-1a, 5.27)         | 2      |
| **TS-5** | **Every theme has a light and a dark side,** made from the same roles and each checked, with one switch in Theme Studio to see either. This is a note for 6.11's design, not an item: dark mode for visitors (CC-5, [#1036](https://github.com/nexustech/webforge/issues/1036)) already needs both sets of colours | 6.11, v1.1                                                       | a note |
| **TS-6** | **Contrast is a limit, not a warning.** The colour picker marks the part of its area that passes for the colour's use, and the colours Webforge derives (text on a button, borders, the third surface) are kept passing by themselves. A person can still insist, and is told                                      | Webforge's own colour picker (OL-19, 5.26)                       | 2      |
| **TS-7** | **A scale for text.** A base size and a ratio (_Compact_, _Balanced_, _Dramatic_) set every level together; a level can still be set by hand. One more size above the largest, for a display headline, and finer steps of letter spacing                                                                           | The Text tab; trial log row 12                                   | 2      |
| **TS-8** | **Click it to change every one like it.** In Theme Studio's preview, clicking a button, a card or a heading opens that kind's look, in place of choosing the kind from a list. The list stays as the other way in                                                                                                  | **Style This…** and CT-1's look for each kind                    | 1.5    |
| **TS-9** | **A theme is a file you can share.** **Export Theme…** and **Import Theme…** in Themes, checked on the way in like any file Webforge reads                                                                                                                                                                         | Your own themes                                                  | 1.5    |

About 16.5 days for all of it, without TS-5.

**If only three:** TS-1, TS-3 and TS-5's note. Your own site in the preview, the feel before the settings, and two sides to every theme change what Theme Studio is; the rest tidies what is there. **Cheapest for what they give:** TS-8 and TS-7.

**Order matters for some.** TS-6 needs the colour picker of 5.26. TS-4 is better after your colours (5.27, 5.28). TS-1 and TS-2 are best done together, since both rebuild how the preview and the applying work.

## 5. One way of styling, and no modes

A second pass, the same day, after the product owner read §4:

> "There should be one consistent way of styling, if it means that the Theme Panel only has basic settings and Theme Studio is the more comprehensive design surface then this should be consistent. We also have Simple and Advanced mode and this potentially adds more friction to the user. It should be obvious in the UI whether we are in Simple, Design or Content mode"

and, on whether one panel could hold everything: "Panels should be collapsible, then the width of the panel doesn't matter". TS-12 reads that as the groups inside a panel folding; that the columns themselves collapse and change width is in [§6.4](#64-parity-with-v1).

### 5.1 What is inconsistent today

Read from the help pages ([Themes](../../docs/help/themes.md), [Styling](../../docs/help/styling.md), [The Edit panel](../../docs/help/edit-panel.md), [The editor](../../docs/help/the-editor.md)), not from using the app.

|                    | Quick, in the right column | A window that fills the editor |
| ------------------ | -------------------------- | ------------------------------ |
| **The whole site** | Theme panel                | Theme Studio                   |
| **One item**       | The Edit panel's Style tab | Style This…                    |

- **The Theme panel isn't the basic one.** It lists nearly every setting of the theme (a text size for each level, shadows, border width, card style), so Theme Studio mostly repeats it and adds shades, reversed colours and Components.
- **Three ways of applying.** The Theme panel and the Style tab apply at once; Components keeps a draft until **Apply Changes**; Style This has **Cancel** and **Apply**.
- **Two windows do one job.** Style This's _Make it the theme's look for Button_ and Theme Studio's Components both set the look of every Button.
- **A person chooses where a change belongs before making it:** the theme, or the item.
- **Two switches, one of them out of sight.** **Design | Content** is in the title bar and kept with the site (F-ED-10); Simple and Advanced is in the View menu and Settings and kept with the person (F-ED-11). That makes four states, one of which means nothing (Content with Advanced).

### 5.2 Proposals

Sizes are rough ideal days, and rougher than §4's: none of this was tried in the app.

| #         | Proposal                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Changes or builds on                                                                                           | Size |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---- |
| **TS-10** | **One Design panel, at three scopes.** The Edit panel's Style tab becomes **Design**, with the scope at its top: _Whole site › Every Button › This Button_. Clicking the page itself shows _Whole site_, which holds what the Theme panel holds today. The same controls, with the same names in the same order, at every scope                                                                                                                                         | The Theme panel, the Style tab, Components (CT-1), the "where a value comes from" line. Replaces TS-2 and TS-8 | 5    |
| **TS-11** | **Change it first, say how far afterwards.** A change lands on the selected item. The message that follows offers **Make Every Button Like This**, beside **Undo**. Widening a look to other pages still asks first, as now                                                                                                                                                                                                                                             | LF-15's message; Style This's **Where it applies**                                                             | 1.5  |
| **TS-12** | **Every setting in a group that folds.** The panel needs no width of its own: the person sets the column's, as now ([§6.4](#64-parity-with-v1)). An **Essentials** group is open at the top of each scope (for the whole site: the colours, the font pairing and TS-3's feel); the rest are folded under it. Theme Studio's tabs and Style This's sections become groups. A control that needs room (a gradient, each corner, a colour's shades) opens from its own row | The Edit panel's groups, their highlighted titles and **Search options**, which exist                          | 3    |
| **TS-13** | **The page is the preview.** With everything in the panel, the canvas shows each change on the site's own pages and devices, and the Theme Studio and Style This windows go. A window stays for one job, choosing a theme, where fifteen need comparing side by side                                                                                                                                                                                                    | Replaces TS-1. Changes CT's _Style this_ dialog and Theme Studio                                               | 1.5  |
| **TS-14** | **One way of applying.** Every change applies at once and is one undo step, at every scope. The draft bar and **Cancel** and **Apply** go; **Before** and **After** stay as a way to compare                                                                                                                                                                                                                                                                            | LF-15                                                                                                          | 1    |
| **TS-15** | **A lock, in place of Content mode.** **Site › Lock the Design** shows a padlock and tints the title bar, with **Unlock** beside it; while it is on, only words, pictures and links can change. The **Design \| Content** switch goes. Kept with the site, as now                                                                                                                                                                                                       | F-ED-10 (M3)                                                                                                   | 1    |
| **TS-16** | **Code tools, in place of Advanced mode.** **Show code tools** in Settings adds a **Code** tab and Custom Code; the tab being there is the sign. It only ever adds, and never changes what is already shown. An option that needs it says so, with a link that turns it on. Kept with the person, as now                                                                                                                                                                | F-ED-11 (T2); LF-16                                                                                            | 1    |

About 14 days. Taking TS-10 to TS-14 drops TS-1, TS-2 and TS-8 (6 days), which leaves about 24.5 days for everything in this note without TS-5. TS-3, TS-4, TS-6, TS-7 and TS-9 stand as they are.

**The cautious version,** if one panel is too far: keep the four surfaces and make them consistent. Each panel is a short list drawn from its window's list, so it never holds a setting the window lacks; the two windows become one with a scope at its top; and one switch of three steps (_Content_, _Design_, _Code_) sits in the title bar. It costs less and leaves the modes in place.

### 5.3 What isn't known

- **A long panel.** A Button has few groups; a Hero has many. One panel leans on search and the highlighted titles to stay findable, and that hasn't been tried with anyone.
- **What Style This gives up.** Its settings sit in columns under two previews. In a column 300 px wide they become one long list.
- **Decisions this would change:** the Design and Content switch (F-ED-10), Simple and Advanced mode (F-ED-11), the _Style this_ dialog (CT-1…CT-9), what Simple mode's Theme tab shows (LF-16) and the Site menu's Theme… and Theme Studio… ([#1016](https://github.com/nexustech/webforge/issues/1016)). Each needs reading again before any of this is planned.
- **Two sketches** were drawn in the conversation and aren't kept in the repository: a café page with two buttons, the panel at its three scopes, the groups folding, and the lock.

## 6. Theme panel v2 and Theme Studio v2

A third pass, the same day. The product owner:

> "Lets think about how the Theme panel and Theme Studio work together, we should be consistent so if we make UX/UI changes to the Theme Panel then the Theme Studio should not look out of place"

and, to tell the new from what ships: "Call the new concepts Theme Studio v2 and Theme Panel v2 so we can distinguish it easily from what we offer now which is v1".

|                  | v1, what ships today                                                      | v2, proposed here                                                                            |
| ---------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **Theme panel**  | A list in the right column, built as Edit panel fields (`ThemePanel.tsx`) | The same panel with every theme setting in a group that folds (TS-12), the same for everyone |
| **Theme Studio** | A window of five tabs with its own rows (`studio/`), over a sample page   | Theme panel v2 itself, beside a large preview of the site's own pages                        |

Theme panel v2 is the _Whole site_ scope of TS-10's Design panel if that is taken, and the Theme panel with TS-12's folding groups if it isn't.

**v1 has moved since this section was written** (checked 27 Nov against `main`):

- **Settings on the left, previews on the right** in Theme Studio and Style This (PR 1506, H3): the settings run the window's full height, and under 640 px of height one preview shows at a time, with a **Desktop** and **Mobile** switch.
- **Components applies at once** (PR 1522, M1): its draft, **Discard** and **Apply Changes**, and **Theme now** and **With your changes** are gone; each change is one undo step with a notice and **Undo**. This is TS-14 done for v1's Theme Studio.
- **One line says where a look applies** in Style This, "Applies to: This Hero only · Change" (PR 1506).
- **Planned:** Components' reset at the top, with what you changed marked (#1517).

### 6.1 Why v1's two can drift

- **The list is only half shared.** `theme-controls.ts` builds one list (`TOKEN_CONTROLS`) that both read, but it leaves out the colours, the fonts and the text sizes (`DRAWN_OWN_WAY`). Each surface builds those itself, and they are the settings people use most.
- **The two belong to different families.** The Theme panel is drawn with the Edit panel's fields, so it matches the Edit panel. Theme Studio shares its frame with Style This (`StylingFrame.tsx`), so the two windows match each other. A change to the panels doesn't reach the windows.
- **It has happened once already.** Your colours (TC-1b, 5.28) are drawn in Theme Studio's Colours tab only (`studio/StudioOwnColours.tsx`); the Theme panel doesn't list them.

### 6.2 What v1 offers beyond its presets

Read from the help pages ([Themes](../../docs/help/themes.md), [Styling](../../docs/help/styling.md), [The Stylesheet panel](../../docs/help/stylesheet.md), [Custom Code](../../docs/help/custom-code.md)), not from using each one.

| What                                                    | Where                                              | Limits                                                                                              |
| ------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Any colour for the theme's five colours                 | Both                                               | The colour picker takes a typed code in either mode (5.26); Simple mode's rows show no code (LF-16) |
| Colours from an image                                   | Theme Studio › Colours                             |                                                                                                     |
| A size for each heading level, body text and small text | Theme Studio › Text; the panel in Advanced mode    | From a list of sizes; Simple mode's panel has _Smaller_, _Standard_ and _Larger_                    |
| Weight and line spacing for each kind of text           | Theme Studio only                                  |                                                                                                     |
| Any font for Headings, Body text and Accent             | The Theme tab only, until 5.60                     | Only the fonts Webforge offers: "You can't add font files of your own yet"                          |
| The look of every item of a kind, with gradients        | Theme Studio › Components                          | Applied at once, each change one undo step (PR 1522)                                                |
| Your own named themes                                   | Saved on the first change; managed in Theme Studio | Kept on this computer                                                                               |
| A Custom colour on one item                             | The Style tab's colour fields                      | Advanced mode only, until 5.29                                                                      |
| CSS of your own (`custom.css`)                          | The Stylesheet panel, and Custom Code in Settings  | Advanced mode only. Theme Studio has no CSS and doesn't point to it                                 |

Corners, shadows, spacing, border width, button shape and card style are each a short list. No value of your own can be given.

**Already decided, so not proposed again:** colours of your own in the theme (TC-1a, 5.27, built; TC-1b, 5.28), any colour in Simple mode (TC-2, 5.29), and "Add to your colours" (TC-3, 5.31). TC-2's decision says "Spacing, sizes and corners stay tokens in Simple mode"; TS-19 would change that.

### 6.3 Proposals

Sizes are rough ideal days. The product owner's answer on values and code, which TS-19 to TS-21 follow: "Custom values for everyone, CSS only with code tools". And on fonts: "Not being able to use your own fonts looks like an obvious gap in our current offering".

| #         | Proposal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Changes or builds on                                                                                                      | Size |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ---- |
| **TS-17** | **One description of every theme setting.** The list both surfaces read gains the colours, the fonts and the text sizes, and says for each setting its group, its kind and whether it is an essential. The panel, Theme Studio, the help page and the words an AI app is given are all made from it, so a setting is never in one and not another                                                                                                                                                                                                                               | `TOKEN_CONTROLS` (`theme-controls.ts`); AS-2 and AS-7 ([product/24](24-styling-with-ai.md))                               | 2    |
| **TS-18** | **Theme Studio v2 is Theme panel v2, beside a large preview.** Opening it keeps the panel, with the same rows and folds, made wider or narrower and collapsed as a side column is, and gives the rest of the window to the site's own pages on Desktop and Mobile, **Before** and **After**, the themes to choose from, and examples for the open group. The Components tab becomes the scope at the top of the panel (_Whole site › Every Button_). Style This follows the same pattern for one item. A change to the panel shows in Theme Studio because it is the same panel | Takes in TS-1. In place of TS-13, which removes the window. `StylingFrame.tsx`                                            | 3.5  |
| **TS-19** | **A value of your own on every setting with presets.** Each such row ends in **Custom…**, which turns it into a slider with a number, starting from the preset it had; **Back to Rounded** returns to the preset. Each slider has limits, so a value can't break a layout, and nobody types a unit. An AI app can give the same values, which reaches what the trial couldn't (log row 12)                                                                                                                                                                                      | The theme's tokens, which hold a preset's name today. Changes TC-2's "stay tokens in Simple mode" and [§2](#2-what-stays) | 4    |
| **TS-20** | **Every theme setting, for everyone.** A colour's code and a size for each kind of text are in the panel whatever the mode, in groups that start folded; the colour rows themselves stay without codes, as LF-16 decided. With TC-2, nothing in the theme differs between Simple and Advanced mode                                                                                                                                                                                                                                                                              | Changes LF-16 (Simple mode's Theme tab shows no codes) to "none on the rows"; TS-16                                       | 1    |
| **TS-21** | **CSS only with code tools.** With **Show code tools** on, the panel adds **Open Stylesheet** at its foot, each setting's variable (`var(--color-primary)`) with a button to copy it, and **Move This Look to CSS** where it is today. With it off, the panel never mentions CSS                                                                                                                                                                                                                                                                                                | The Stylesheet panel; TS-16                                                                                               | 1    |
| **TS-22** | **Fonts of your own.** **Add Your Own Font…** in **Choose a Font** takes WOFF2, WOFF, TTF or OTF files, reads each one's family, weight and style, and lists the family under **Your fonts**, drawn in itself. The files are kept with the site, as its pictures are, and the exported site carries them like any other font. The panel and Site Check say which weights the theme uses and the font lacks, and when a file is heavy. The person is told once that the licence is theirs to check. An AI app can choose one of your fonts and can't add one                     | `faces.ts` and the font catalogue, which know only Fontsource's packages; the export's `assets/fonts/`                    | 5    |
| **TS-23** | **What v1 has, v2 keeps.** The five things [§6.4](#64-parity-with-v1) finds v2 would lose: the sample page as a page to choose in the preview, **Undo Everything Since You Opened Theme Studio**, the page's colours and the reversed ones side by side, each choice drawn as a small picture in its row, and the list of kinds in the scope line                                                                                                                                                                                                                               | The product owner's rule of parity; TS-18, TS-10, TS-14                                                                   | 2    |

About 18.5 days. TS-18 is in place of TS-13 (1.5 days), which leaves about 41.5 days for everything in this note without TS-5.

**A theme switch,** the product owner's rule: "added colours stay and custom values on preset rows are replaced by the new themes". So:

- **The question switching already asks says both halves,** such as "Your corners and spacing will change to Bistro's. Your colours Sale and Gold stay."
- **Colours of your own already stay.** TC-1a is built (5.27, PR 1284): at a switch, `switchPreset` (`theme-edits.ts`) copies the site's own colours into the new theme. What is new is the wording only: the question asked today (`theme.preset.confirmDescription`) doesn't say they stay.
- **A font of your own follows the rule for preset rows:** the new theme's fonts replace it, and it stays under **Your fonts** to choose again.
- **A clash, today:** own colours are matched by id, not by name. When the new theme brings a colour with the same id, the theme's wins, and the site's are kept only for ids the theme doesn't bring. A view, which would change that: the site's is kept. Whether two colours of the same name and different ids matter at all is a separate question.

**What I'd take first:** TS-17 and TS-18. They are what stops the two drifting, and they are the least reversible to do later, since every setting added to v1 is added twice. TS-22 stands alone and needs none of the others.

### 6.4 Parity with v1

The product owner: "We need to ensure we have feature parity with what is offered in v1 unless there is a good reason". Checked against the help pages [Themes](../../docs/help/themes.md) and [Styling](../../docs/help/styling.md) only; before anything is planned, the same check is owed against v1's tests (`ThemePanel.test.tsx`, `ThemeStudio.test.tsx`, `StyleDialog.test.tsx`), which cover what the pages don't describe.

**What v2 as written would lose, and how it is kept (TS-23):**

| v1 offers                                                              | Why v2 would lose it                                                                   | How it is kept                                                                                       |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| A sample page that shows every kind of item at once                    | v2 previews the site's own pages, which may have no form, card or pricing table        | **Sample page** is one of the pages to choose in the preview                                         |
| **Discard** in Components: try several changes and throw them all away | v1 itself dropped it on 27 Nov (PR 1522), for a notice with **Undo** after each change | **Undo Everything Since You Opened Theme Studio**, one button, which gives back more than v1 now has |
| The page's colours and the reversed ones, side by side                 | One column has no room for two sets                                                    | Opened from the Colours row at a wider size; the preview shows a reversed section                    |
| Styles drawn as examples                                               | A row in a panel shows names                                                           | Each choice is drawn as a small picture in its row                                                   |
| Choosing a kind that isn't on the page in view (Components' list)      | Clicking the preview reaches only what is on that page                                 | The list of kinds stays in the scope line                                                            |

**To be said, so none is dropped by accident:**

- **Themes:** **New Theme…** from any theme; renaming and deleting your own; "your own version" saved on the first change.
- **Colours:** **Colours from an Image…**; **Use a darker shade**; the message that says how many pages changed, with **Undo**.
- **How far off a colour is,** such as "4.19:1, needs 4.5:1", which only Advanced mode shows today, in the panel and in Theme Studio: for everyone, in the warning's detail (TS-20).
- **Where a look applies:** the four reaches (this one, every one on this page, every one on the site, the theme's look for the kind), each with its count. TS-11's **Make Every Button Like This** offers all four.
- **Different on each device,** and **Copy Style** and **Paste Style**, as the Style tab has them.
- **The preview's size** can be dragged, or changed with the arrow keys.
- **The side columns can be made wider or narrower, and collapsed,** as [The editor](../../docs/help/the-editor.md) has them today: drag the edge between columns, and a width you've chosen stays; a column's button in the title bar collapses it to a strip of panel icons; in a small window the two take turns. The product owner, asked whether this was noted: the right and left panels "should be resizeable and collapsible". Theme panel v2 keeps all of it. In Theme Studio v2 the panel beside the preview does the same, and collapsing it gives the preview the whole window.
- **The ways in:** **Site › Show Theme Tab** (_Theme…_ when this was written), **Site › Theme Studio…** and **Open Theme Studio**.

**What v2 drops, and the reason:**

| Dropped                                      | Reason                                                                              |
| -------------------------------------------- | ----------------------------------------------------------------------------------- |
| Theme Studio's five tabs                     | They become the panel's groups, so the panel and Theme Studio are one thing (TS-18) |
| The draft bar in Components                  | Already gone from v1 (PR 1522); the undo-everything button keeps the way out        |
| Settings spread in columns across the window | The room goes to the preview of the site's own pages                                |
| What only Advanced mode's Theme panel shows  | Every theme setting is for everyone (TS-20); code tools only add code (TS-21)       |

### 6.5 What isn't known

- **How much code assumes a preset's name.** TS-19's size is the least certain here: the theme's CSS, the font plan and the tests were not read for it.
- **What Theme Studio v2 gives up.** v1 spreads its settings in columns across the window. Beside a preview they are one column. Not tried with anyone.
- **Which side the panel sits on** in Theme Studio v2. v1's window now has its settings on the left (PR 1506); as a view ([§7](#7-theme-studio-as-a-view-of-the-editor)) the panel is the right column's. Whether changes apply at once is settled for v1 (PR 1522).
- **Converting a font to WOFF2** on the way in would make sites lighter and needs a library with a permissive licence. None was looked for.
- **Where a font of your own is kept for other sites.** A downloaded font is kept on the computer for all of them; whether your own are offered there too is open.
- **A sketch** of Theme Studio v2 was drawn in the conversation and isn't kept in the repository: the same panel in the editor and in Theme Studio, with Desktop and Mobile, **Before** and **After** and the themes to choose from.

## 7. Theme Studio as a view of the editor

A fourth pass, on 27 Nov 2026, from a review of §6 with the product owner, who chose to take further "Studio as a view". It refines TS-18: Theme Studio v2 stays a named place you enter and leave, and stops being a window.

### 7.1 What the view is

**Opening it:**

- **The left column and the bottom panel fold** to their strips, and one click brings either back.
- **The right column shows Theme panel v2,** at the width the person last gave it.
- **A Theme Studio bar takes the canvas toolbar's place:** a page to choose, the tabs **Desktop**, **Mobile** and **Every kind**, **Before** and **After**, **Themes**, **Undo all** with a count of the changes since the view opened, and **Done**.
- **The title bar says "Theme Studio".** **Done** or Esc puts the columns back as they were.

**The product owner's directions, 27 Nov:** "Maybe mobile view should be a separate tab?", then "Tabs over the page, theme changes apply to every device". So Desktop and Mobile are tabs over the page, one showing at a time, and showing both at once is dropped. A tab is a way of looking: a theme change made on the Mobile tab is for every device.

**What it gains over the window:**

- **More room in a small window.** At 960 × 600 the window's preview column is 395 px and draws the page at 0.30 of its size (PR 1506's measurements). With the left column folded and a 300 px panel, the canvas has roughly 600 px. That figure is arithmetic from the column widths, not a measurement.
- **One panel by construction.** There is no second set of rows to keep in step ([§6.1](#61-why-v1s-two-can-drift)).
- **No dialog to fit.** Two of the 25 Nov review's findings are about dialogs and wouldn't arise in a view: Esc or a click outside throwing work away (H2, #1439), and too little room for the controls (H3, #1440, which PR 1506 eased by moving the previews beside them).
- **Site › Theme… beside Site › Theme Studio…** (L7, #1457) gets a plain answer: one opens the panel, the other the view around it.

### 7.2 What the code allows

Read on 27 Nov by a search of the renderer and `packages/engine`; nothing was run.

| Part of the view               | What is there today                                                                                                                                                                                       | So                                                                                                                                                                          |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One device at a time           | The canvas is one Puck iframe whose width is set (`canvas-view.ts`, `canvas-size.ts`: Tablet 768, Mobile 375). `Viewport` holds one value                                                                 | Tabs fit the code. Both at once would need a second canvas                                                                                                                  |
| A change showing as it is made | A dragged colour is laid over the page as its own style element (`previewTheme`, `applyThemePreviewCss` in `site-styles.ts`), with no rebuild of the site's CSS                                           | Trying a theme's values, and **Before**, can go the same way. A theme that changes fonts or classes may need the rebuild, which waits 300 ms (`site-css.ts`). Not confirmed |
| A click on the page            | Puck selects the item (`canvas-selection.ts`). Nothing intercepts a click or makes the canvas read-only; Content mode works through Puck's permissions                                                    | "A click picks the kind" has nothing to build on. A click that selects as usual, with the panel following, has                                                              |
| The sample page                | Drawn as static HTML in an iframe that takes no clicks (`createItemPreviews`, `item-preview.tsx`; `samplePageOf` in `ThemeStudio.tsx`). The previews never draw one of the site's pages                   | **Every kind** can't be the live canvas. Its items taking a click is new work                                                                                               |
| Folding the columns            | Sizes are saved as the person's own layout (`Preferences.panelLayout`), and "collapsed" is read from a saved size. Nothing changes several panels at once; Design and Content is a lock each area follows | The view must fold and restore without writing over the saved layout. This is the newest part                                                                               |
| Before                         | The colour picker keeps the value it opened with. Theme Studio's **Theme now** went with PR 1522                                                                                                          | The view keeps the theme as it was on opening                                                                                                                               |

### 7.3 What other builders do

From each product's help pages on 27 Nov, not from using them. Patterns only: no wording, layout files or pictures are taken.

| Product         | How the theme is edited                                                                                                                                                                                             | Worth noting                                                                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Squarespace     | A [Site Styles](https://support.squarespace.com/hc/articles/205815788) panel beside the live page                                                                                                                   | Clicking an area of the page shows the settings for that area and hides the rest                                                                                                                      |
| Shopify         | [Theme settings](https://help.shopify.com/en/manual/online-store/themes/theme-structure/theme-settings) in a sidebar beside the live shop                                                                           | Clicking the page loads the matching settings; Desktop and Mobile are a switch, one at a time                                                                                                         |
| WordPress       | A [Styles](https://wordpress.org/support/article/styles-overview/) panel beside the page, and a [Style Book](https://developer.wordpress.org/news/2023/06/the-style-book-a-one-stop-shop-for-styling-block-themes/) | The Style Book shows every kind of block at once. A theme's colours or its fonts can be taken [without the rest](https://developer.wordpress.org/themes/global-settings-and-styles/style-variations/) |
| Wix Studio      | A [Site Styles](https://support.wix.com/en/article/studio-editor-about-site-styles) panel                                                                                                                           | Fixed sets: 9 text styles, at most 25 site colours                                                                                                                                                    |
| Webflow, Framer | Variables and saved styles                                                                                                                                                                                          | For designers. Nothing here for this audience                                                                                                                                                         |

None of the four builders opens a separate window for the theme: each puts a panel beside the live page. The view is the common pattern, and what would be Webforge's own is trying a change before keeping it (TS-28).

### 7.4 Proposals

Sizes are rough ideal days, and rougher than the earlier sections': no part of the view has been tried.

| #         | Proposal                                                                                                                                                                                                                                                                                                                       | Changes or builds on                                                                                                | Size |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | ---- |
| **TS-24** | **Theme Studio v2 is a view of the editor.** As [§7.1](#71-what-the-view-is): the columns fold, the right column shows Theme panel v2, a bar takes the canvas toolbar's place, and **Done** restores the layout. Unavailable while the design is locked. The window goes once the panel holds everything it has                | In place of TS-18's window; needs TS-17. `ShellLayout.tsx`, `panels.ts`; H2, H3, L7                                 | 5    |
| **TS-25** | **Desktop and Mobile are tabs over the page,** each keeping its place on the page, and a theme change is for every device whichever shows. The product owner's direction                                                                                                                                                       | The canvas's one viewport. Drops v1's two previews together: at 960 × 600 there is room for one (PR 1506)           | 1    |
| **TS-26** | **A third tab, Every kind:** one of each kind of item in the theme, which is v1's sample page given a home. A click on one narrows the panel as on a page (TS-27)                                                                                                                                                              | WordPress's Style Book. In place of TS-23's "sample page as a page to choose". `samplePageOf`, `createItemPreviews` | 2    |
| **TS-27** | **A click selects as usual and narrows the panel.** Click a button and the panel shows what affects every Button, with **Show Everything** to go back. The page behaves as it does in the editor; only what the panel offers differs                                                                                           | Squarespace and Shopify. In place of TS-18's scope line as the way to a kind; the list of kinds stays (TS-23)       | 1.5  |
| **TS-28** | **Try it before keeping it.** A change that moves more than one setting is shown on the page first, with **Keep** and **Go Back**: a theme, colours from an image, a start from the logo (TS-4), a feel (TS-3), what an AI app proposes ([product/24](24-styling-with-ai.md)). A change to one setting applies at once, as now | The live preview of a dragged colour (OL-18, 5.30). Changes a theme switch, which asks first today                  | 3    |
| **TS-29** | **A theme's colours only, or its fonts only.** Each theme in **Themes** offers **Whole Theme**, **Colours Only** and **Fonts Only**                                                                                                                                                                                            | WordPress's colour and typography variations. `switchPreset`                                                        | 1.5  |
| **TS-30** | **The view opens on your page with the themes showing,** and the panel says to click anything on the page to change every one like it, over the essentials. The folded groups are for those who go looking                                                                                                                     | TS-3's "the feel before the settings", without its sliders                                                          | 1    |

About 15 days. TS-24 is in place of TS-18 (3.5 days), which leaves about 53 days for everything in this note without TS-5.

**Looked at and not proposed:**

- **A mark on the tab that isn't showing,** to say a change needs a look on Mobile. The hidden device isn't drawn anywhere, so there is nothing to check.
- **Where a colour is used.** Wix Studio's users [ask for it](https://support.wix.com/en/article/studio-editor-request-tracking-typography-theme-usage-in-the-site-styles-panel) for text styles. v1 already counts the uses of colours outside the theme and goes to a colour's use ([Themes](../../docs/help/themes.md)), so this is parity to keep, not a proposal.
- **Desktop and Mobile together.** Dropped by TS-25.

**What I'd take first:** the panel gaining everything the window holds (TS-17, and [§6.4](#64-parity-with-v1)). It is needed whichever shape is chosen. The view (TS-24, TS-25) then replaces the window as a second step, and TS-26 to TS-30 follow in any order.

### 7.5 What isn't known

- **Nothing here has been tried with anyone,** beyond one demo of v1 ([§3](#3-what-is-in-the-way-today), 7 Dec 2026). The 25 Nov review proposes a test task (change the brand colour, and one section's look with Style This); run on v1 first, it would say which of these matter.
- **Whether folding the columns on entry feels like help or like losing your place.**
- **Long lists in a 300 px column:** up to 200 of your colours, the shades, and the page's colours beside the reversed ones. It works only if widening the column is obvious.
- **Fifteen themes and your own in a row over the page.** The sketch showed four. A row that scrolls, or one that opens wider, isn't settled.
- **Style This.** The same argument makes it a view too. Its tabs would look like Theme Studio's and mean something else, since there a change on Mobile is for Mobile only, so its **Applies to** line would have to say so.
- **TS-28 and one undo step.** Whether **Keep** is the step, and what **Undo all** counts.
- **A sketch** was drawn in the conversation and isn't kept in the repository: the view with its bar, a click on the page changing what the panel applies to (not yet narrowing it, as TS-27 would), **Before** and **After**, and a theme tried with **Keep** and **Go back**. It was drawn at the conversation's width, not at 960 × 600.

## 8. What this note does not propose

- Free values or spacing for one element, or raw CSS as a main path ([§2](#2-what-stays)). TS-19's value of your own is for a setting of the theme, so it still reaches every page.
- Fonts loaded from another website, such as a font service's.
- Animated or generated themes, or a marketplace of themes.
- Anything already decided: your colours and any colour in Simple mode (TC-1a…TC-4), the colour picker and live theme colours (OL-18, OL-19), dark mode for visitors (6.11), the code editors (TC-5, TC-6).

## 9. Decisions

Product owner, 2026-12-07, asked in three rounds after a demo in which Theme Studio seemed too much for a new person ([§3](#3-what-is-in-the-way-today)). Recorded in `spec/02` §7 item 87, and planned as PH5-7 (below). Sizes are the proposals' rough days.

| #                              | Decision                                                                                                                                                                                                  |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TS-17, TS-20, TS-23            | ✅ **Before v1.0:** the foundation. One description of every theme setting, every theme setting for everyone, and what v1 has kept. About 5 days. TS-17 is also what AS-2's words for an AI are made from |
| TS-24, TS-25                   | ✅ **After v1.0:** Theme Studio v2 is a view of the editor, with Desktop and Mobile as tabs over the page. About 6 days                                                                                   |
| TS-10, TS-11, TS-12, TS-14     | ✅ **After v1.0:** one Design panel at three scopes, change first and widen afterwards, every setting in a group that folds, one way of applying. About 10.5 days                                         |
| TS-15, TS-16                   | ✅ **After v1.0:** a lock in place of Content mode, and code tools in place of Advanced mode                                                                                                              |
| TS-26, TS-27, TS-29, TS-30     | ✅ **After v1.0:** the _Every kind_ tab, a click that narrows the panel, a theme's colours or fonts only, and the view opening on your page with the themes showing                                       |
| TS-28                          | ✅ **After v1.0:** try it before keeping it, designed with AS-3 of [product/24](24-styling-with-ai.md)                                                                                                    |
| TS-3, TS-6, TS-7               | ✅ **After v1.0:** start with the feel, contrast as a limit, a scale for text                                                                                                                             |
| TS-9, TS-19, TS-21, TS-22      | ✅ **After v1.0:** a theme as a file, a value of your own, CSS only with code tools, fonts of your own                                                                                                    |
| TS-4                           | ❌ **Not adopted for now:** start from your logo. It can be put again                                                                                                                                     |
| TS-1, TS-2, TS-8, TS-13, TS-18 | Replaced by later proposals in this note (TS-13 by TS-18, and TS-18 by TS-24; TS-1, TS-2 and TS-8 by TS-10 to TS-12 and TS-14)                                                                            |
| TS-5                           | A note for 6.11's design, as proposed                                                                                                                                                                     |

**Added the same day,** after the code was read for every group:

- **The foundation is PH5-7's** 5.57 [#2111](https://github.com/nexustech/webforge/issues/2111) (TS-17), 5.58 [#2112](https://github.com/nexustech/webforge/issues/2112) (TS-20), 5.59 [#2113](https://github.com/nexustech/webforge/issues/2113) (the help and an AI's words, from TS-17) and 5.60 [#2114](https://github.com/nexustech/webforge/issues/2114) (TS-23), in [`spec/04` §3](../../spec/04-implementation-plan.md#3-timeline): 7.5 days, where this note's rough days came to 5.
- **TS-20:** codes and sizes sit in groups that start folded, in both modes, and UI rule §8.3 ("no codes or units in Simple mode") is amended to match.
- **TS-23, before the view exists,** means the Theme tab and Theme Studio offer the same settings, in both directions. If the beta is ready to start before the foundation is done, it moves to after v1.0.
- **After v1.0, one issue for each group,** in Phase 8, split when it is planned: the view [#2116](https://github.com/nexustech/webforge/issues/2116), one Design panel [#2117](https://github.com/nexustech/webforge/issues/2117), the lock and code tools [#2118](https://github.com/nexustech/webforge/issues/2118), the view's extras [#2119](https://github.com/nexustech/webforge/issues/2119), TS-28 [#2120](https://github.com/nexustech/webforge/issues/2120), the feel, contrast as a limit and a text scale [#2122](https://github.com/nexustech/webforge/issues/2122), and a theme file, a value of your own, CSS with code tools and fonts of your own [#2123](https://github.com/nexustech/webforge/issues/2123). Read against the code they come to about 60 to 67 days, where this note's rough days came to about 46: TS-16 touches about 45 files, and TS-7, TS-19 and TS-22 each change what is stored.
- **Three statements above that the code contradicted,** corrected with 5.60: fonts are in the Theme tab only, not in both ([§6.2](#62-what-v1-offers-beyond-its-presets)); Theme Studio shows how far off a colour is in Advanced mode too ([§6.4](#64-parity-with-v1)); and _Site › Theme…_ is now _Site › Show Theme Tab_.

"After v1.0" is a placing, not an order: the note's own order stands (the view after the foundation, its extras after the view), and each is placed when that phase is planned.

**Before this,** nothing was decided. Product owner, 2026-11-21: "Theme Studio write note but do not plan anything yet"; and, the same day, of §5: "Write it into the Theme Studio note as proposals"; and of §6: "Add it to the Theme Studio note with v2". The owner's answer in §6 ("Custom values for everyone, CSS only with code tools") is the direction TS-19 to TS-21 are written to; it has no decision ID, and none of them is planned. The same holds for the owner's rules of the theme switch ([§6.3](#63-proposals)) and of parity with v1 ([§6.4](#64-parity-with-v1)). Product owner, 2026-11-27, of §7: "Studio as a view"; "Tabs over the page, theme changes apply to every device" (TS-25 is written to it); "Compare with what competitors are doing see if there are any good ideas we can use"; and "Add to the note". None of §7 has a decision ID or is planned.
