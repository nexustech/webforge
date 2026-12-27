# Review: the custom-components plan and what is built of it

**Date:** 27 Dec 2026 · **Commit:** `main` at `37c5a8c` · **Refs:** [ADR 0028](../adr/0028-custom-components.md), [the security review](2026-12-07-custom-components-security-review.md), [product/33](../../research/product/33-motion-and-ai.md) §8, [the plan of 7 Dec](2026-12-07-motion-and-ai-plan.md), `spec/02` §7 items 87, 88 and 105, issues #2158–#2174, #2803, #2853, #2937, #2942, #2975.

**Scope.** A read of the specs, ADRs, research note and the closed and open issues, then of the code for C1 to C3, C4's limits and messages, and main's side of the part of C5 that has merged. Nothing was run, nothing was changed, and no issue was filed. Its statements were then checked against the ADRs, the code and the issues, and corrected where they didn't hold. **Its suggestions are proposals: none has been decided, and none changes the plan or the order of work.** Each finding is labelled **Observed** (read in the repository or an issue), **Computed** (my arithmetic from what is written) or **Hypothesis** (a judgement to test).

## Summary

The engineering is careful and unusually well evidenced: a trial on three systems before the ADR, a security review before the build, plans critiqued before code, and a real hostile-component test for each limit. **Nothing here says the design is unsafe.** The concerns are about whether the plan is spending its effort on the right things, and in what order.

The five that matter most:

1. **The feature has no user, and the plan reaches one late.** Six items, 17.5 days, are merged, and the first time a person can add a component is C7 (#2165), with five open items ahead of it (#2163, #2937, #2853, #2942 and #2164). Nobody has yet shown that the audience wants it (product/33 §8.5, §9), and the decision to build before the beta removed the chance to find out first. (F-1)
2. **Finished items took 1.23× the ADR's estimates (1.35× with the foundation issue added since), and C5 has doubled.** The ADR's "about 37 days" is no longer a safe figure. (F-2)
3. **The sandbox is a deny-list of a browser's ambient authority.** Fifteen mitigations were needed (listed in F-3), some found only by testing, and each Electron upgrade can reopen one. A runtime with no ambient authority was never recorded as an alternative. (F-3)
4. **The order puts "confirm this code" (C7) before "check this code" (C8) and "read this code" (C10),** so the owner is asked to confirm what they can't read. (F-4)
5. **Nothing measures whether an AI can write a component this contract accepts,** yet the contract takes several things out of a drawing without a word on the canvas, and the AI is the way in for Simple-mode owners. (F-5)

---

## 1. Findings on the plan

### F-1. Plumbing first, no user and no evidence of demand · **Observed** · high

- C1 to C4 and F1 are merged: the file part, the compiler, the hidden view, the canvas and the site's own list. C5 is half in. **A person still cannot add a component.** `e2e/app/own-components.ts` writes one into a site's file and calls `trust.trust` by hand. The help (`elements.md`, "A section or element made for your site") says what one is and why one may not show, and not how to add one.
- Issue #2853 says it outright: C7 is "the first time a person can add a custom component".
- Product/33 §8.5 names the risk: "Code is the furthest thing from an owner who isn't technical, and the beta hasn't yet shown how many would ask for a component of their own." §9 lists "How many owners would ask for a component of their own" as unknown. MO-11's original answer was to build after the first beta sessions. PH6-22 (22 Dec) reversed that, and the stated reason was priority ("AI and custom components are more important now"), not new evidence on demand.
- The beta starts on 19 March 2027 (#2942). If the build lands before it, the beta can measure demand, but only if the beta's testers can reach the feature. A plan that ends the "written by hand, tiers 1 and 2" phase at C7 gives them an import button and a text file, not a reason to want one.

**Suggestion.** Cut a thin vertical slice and put it in front of the first beta sessions, even if rough: one built-in "example component" a person can add, see in the Edit panel, and publish, built from the same path. Add an explicit demand measure to the beta's script (#82 or #83), so the 18 days of C8–C16 (12 of them planned before the beta) aren't decided blind. Decide before C10 whether the code view belongs in the beta at all.

### F-2. Estimates are drifting, and the raise-at-plan practice hides it · **Computed** · medium

| Item                                 | ADR 0028 estimate | Actual / current estimate                                |
| ------------------------------------ | ----------------: | -------------------------------------------------------- |
| F1 (#2158)                           |                 4 | 4 actual (estimate raised to 4.5 at plan)                |
| C1 (#2159)                           |                 2 | 3.5 actual (raised to 3 at plan)                         |
| C2 (#2160)                           |               1.5 | 2.5 actual (raised to 2 at plan)                         |
| #2803 (contract, new foundation)     |                 – | 1.5 actual                                               |
| C3 (#2161)                           |                 3 | 3.5 actual (raised to 3.5 at plan)                       |
| C4 (#2162)                           |               2.5 | 2.5 actual                                               |
| **Done**                             |            **13** | **17.5 with the foundation (1.35×)**                     |
| C5 (#2163) + #2937                   |                 3 | 6 estimated (4.5 + 1.5), still open                      |
| #2853 rich text, #2942 list pictures |                 – | 2.5 + 3.5 = 6 new, found in #2803's review and C5's plan |
| C6–C13                               |                15 | not yet re-estimated                                     |
| C14–C16                              |                 6 | not yet re-estimated                                     |

- Like for like, without #2803, the five of the ADR's items that are done took 16 days against 13 (1.23×).
- The ADR says "about 37 days with F1, inside product/33's guess of 30 to 45". At 1.35×, 37 days is **about 50**, and #2853 and #2942 add 6 more. That is outside the guess the product owner decided on.
- Each issue's estimate is raised when its plan is posted, which is good practice, and `spec/04` carries most of the raises (C3's and C5's not yet), but the ADR's table and `spec/02` keep "about 37 days", and no place sets the estimates beside the actual days, so the drift never shows in one place. The weekly look back should carry a running "custom components: ADR estimate vs actual vs remaining" line.
- Remaining stream B work to C10 is roughly 19 days at today's estimates (what is left of #2163, then #2937, #2853, #2942 and C6–C10). At 1.35× that is about 26, and stream B also carries other items (#2948, and #1223, which C10 needs). The beta date is not out of reach, but there is little slack. **Hypothesis:** C9 (type check, a second hidden process) and C10 (code view) are the ones most likely to grow, as C3 did.

### F-3. The sandbox is a long deny-list, and the alternative was never written down · **Observed (the list), Hypothesis (the alternative)** · medium

- The hidden view is a Chromium window, which has ambient authority over the network, DNS, WebRTC, blobs, workers, storage, speech, the GPU and more. Closing it took, by ADR 0028's 24 Dec amendment: the page policy, a request filter, `setWebRTCIPHandlingPolicy`, an **undocumented** Blink switch (`dnsPrefetchingEnabled`), a dead-end proxy, a null-origin sandbox, taking `fetch`, `sendBeacon`, `Blob`, `File`, `MediaRecorder`, `toBlob` and `navigator.gpu` off the page, plus per-job request counts and a main-memory watch. The trial's first design let packets out; the amendment found WebRTC and DNS by testing, not by design.
- Each is a **deny-list item**: the next Chromium feature that talks to the outside is open until someone thinks of it. The ADR accepts "Electron kept current" as the defence, which is also what makes this list need re-checking on each upgrade. Nothing schedules that (the E2E test reads Chromium's network log, which is good, but it only tries what it was written to try).
- The memory, time and blame machinery is a consequence of the same choice. `shared-view.ts` is a 319-line state machine (`sharing`, `doubted`, `late`, `afresh`, `marks`, `HEARD_LATE`, `LATE_MAX`, `IN_A_ROW_MAX`, three timeouts), and `drawOwnComponents` has a four-pass fixed-point loop on top. Its tests exist, but no property test (fast-check is already the project's tool for undo invariants) explores the interleavings.
- **ADR 0028 does not record that a runtime with no ambient authority was considered.** A JavaScript engine compiled to WebAssembly (QuickJS, MIT, with `quickjs-emscripten`) has no network, DNS, blobs or storage to close, a built-in interrupt handler for CPU time and a hard memory limit, and runs in an ordinary utility process. `renderToStaticMarkup` needs no DOM. It would also remove "which component is to blame" for shared realms (one context per component is cheap). The costs are real: slower execution, fewer built-ins, a React SSR bundle to prove in it. I have not tried it, so this is a hypothesis, but it is the obvious alternative, and the ADR's "Consequences" should say why it lost.

**Suggestion.** A half-day spike (the trial's own hostile components, three systems) and a paragraph in the ADR. If it fails, record why; if it works, it removes C3's largest cost and the ongoing Electron-upgrade check. At minimum write down that an Electron upgrade has the view's isolation looked at again: there is no list of what to check on one today.

### F-4. Confirm before check, confirm before read · **Observed** · medium

- Order in ADR 0028: C7 (import, untrusted until confirmed) → C8 (the check's five steps, errors for people) → C9 (type check) → C10 (code view).
- C7's confirmation is ADR 0019's (`codeTrust`). Its prompt lists each piece, a component's as "The code in “{name}”", with _Review_, _Leave It Out_ and _Keep the Code_; it doesn't show the code. For Custom Code, _Review_ opens the element's code field. With no code view (C10), a component has nothing like it to open, and with no check (C8) nothing has told the owner whether it even compiles.
- The security review's S1 and S6 rely on this confirmation step. A confirmation that carries no information is a weak control. It's strongest where C7 ships last of the three.

**Suggestion.** Either move C8 ahead of C7 (#2166 depends only on #2160 and #2161, both merged, and the compile's refusal list is already part of the check), or have C7 ship behind Advanced mode only until C10, with the confirm dialog showing the code. Say which in the C7 plan.

### F-5. Nobody has measured whether an AI can write a component this contract accepts · **Observed (the contract), Hypothesis (the failure rate)** · medium

- The contract in `packages/component/src/contract.d.ts` lists, in prose, what is **taken out** of a drawing: any `<a href>` but `mailto:`, `tel:` and `#…`; an `<img>` that isn't a `data:` PNG, JPEG, GIF, WebP or AVIF; `<clipPath>` and `<use>`; HTML inside `<svg>`; classes that name an address, style the page, hold `{ } ; \` or a comment, or use `theme(…)`. Nothing on the canvas says so. `<button>` is out until C6; `<form>` and `<input>` are taken out too, and no item adds them. The contract's page names none of these three.
- Three other limits stop the whole drawing, and the canvas does say why: more than 400 different classes, and a loose `<li>` or table part, each by name (`canvas.own.*`). More than 100,000 characters of HTML gives only "can’t be shown with what’s in it now", which doesn't name the length.
- A model writing a "hero with three buttons and a carousel" (product/33's own example) will hit several of these on the first try. The plan's answer is the check's errors going back to the AI (C8, C11). But as built, **what is taken out is not an error**: the drawing is cleaned and shown with the offending part gone, and what would say so is still unbuilt. C7 has part of it: #2165's criteria have the component's own error name each class that was refused and why. C8's check (#2166) is to name a web address in the code, which covers most links and pictures, and a comment there asks it to name clips. Nothing planned names a relative link, an SVG picture, or the other tags that are taken out.
- The product/33 trial that would measure this (#2177, "a site from a description") is a different question (whole sites, not components).
- Tier 1's examples (product/33's "the card that flips, gradients, shimmer, a running strip") need `@keyframes`. A component can't write its own (no `<style>`, and the class gate takes classes by what each compiles to), so only Tailwind's and daisyUI's own animations exist. **Hypothesis:** a running strip or shimmer cannot be authored today. I did not try one.

**Suggestion.** Before C11 (the AI's tools), run a short measured trial: 20 prompts a small-business owner would give, the contract's `.d.ts` as the only guide, count how many produce a component that draws what was asked with nothing silently dropped. That number decides how much weight C8's wording and C11's retry loop must carry. Give what C7 and C8 don't cover (the tags, a relative link, an SVG picture) a message too, so that every silent drop has a named, visible one.

### F-6. Format churn for a feature nobody uses yet · **Observed** · medium

- C1 took format 26. #2942 (list items with pictures and links) is another format version, "has to merge before the beta starts" and "in contract version 1, which #2165 closes". So one component contract and its file shape are changed twice in a fortnight, and each step needs a migration, a fixture and the **templates stored again** (`pnpm templates-upgrade`).
- `StoredComponent.kept` (`packages/model/src/components.ts`) is a flag a hostile file can set to anything. It is a label on purpose, and never trust: the code's comment and ADR 0028 point 2 both say so, and a build never gets it. Its one reader for display, `isUnkeptDraft`, waits for C12's review card; the _Keep_ step sets it. So today it does nothing a person sees: a draft left on its review card, once the site is reopened, is "a component to confirm" regardless. **Observed:** the ADR itself says a draft's `kept: false` and a hostile file's `kept: true` "are all untrusted code". The question is only whether the label earns its place in a format whose fields are hard to take back: if C12 can tell a draft from the session, it needn't be in the file.
- The descriptor is stored beside the source "so the editor learns a component's shape without running its code", but the view then has to catch every case where the source's own description disagrees with the stored one (`faultOf` in `shared-view.ts`, which answers `"definition"`). The two copies are written "in the same history step" (point 4), which means C10's code edit must draw in the hidden view, and succeed, **inside** a `HistoryManager` step. #2168 says that saving with errors keeps the last good version drawn, but not what the undo step then holds. This is the least specified part of C10.

**Suggestion.** Settle `kept` and the edit-while-undo flow in C1's follow-up or C10's plan, before a second format step is cut. Fold #2942's format change into one step with anything else that touches the part.

### F-7. Complexity of the drawing's cleaning, against what it protects · **Observed (size), Hypothesis (value)** · low–medium

- A drawing's HTML passes: the sanitiser (`cleanOwnHtml`, stricter than Custom Code's), the class name rules, `OwnClassGate` (each class compiled alone by Tailwind and refused by what it styles, 286 lines), `parse5` containment (a second check in the build worker), a 400-class limit, a 500,000-character limit, a 3,000/800-class canvas budget, a post-draw token fill, and id rewriting. Each was added for a real case (a crafted SVG clip hanging Chromium; a variant that styles the page), and each has a security test.
- But the components that reach this code are **only those the owner trusts** (ADR 0019): untrusted code is not drawn at all. So the gate defends a trusted owner against their own (or their AI's) component styling the page around it. That is a correctness check, not a boundary, and **#2975 shows how such a list falls short**: Custom Code's sanitiser, which came first, lets through an SVG picture with the clips that PR #2962 took out of an inline `<svg>`. A site's own components already refuse these (PR #2969). Custom Code is published as written, so there a visitor's browser meets the same hang, which no canvas-side rule fixes.
- **Hypothesis:** the hard refusals that protect the editor (script, handlers, `javascript:`, anything loading from the web) are the ones worth being strict about. The "styles outside itself" and "clips" rules could be warnings rather than silent removal, which would also help F-5. I would keep the 2 MB, class-count and size limits, which bound work.

### F-8. Two behaviours worth adding to the security review's checklist · **Hypothesis** · low

- **C6 (tier 2) lets `data-wf-*` and `<button>` through, for Webforge's own behaviour scripts to read.** Those scripts have only ever read attributes Webforge's own components write. Component HTML is now an input to them. The security review's S22 covers the sanitiser's side ("`data-wf-*` with a script"); nothing in the checklist asks that each behaviour treat its attributes as untrusted (no `innerHTML`, no URL use). Add that to C6's acceptance criteria.
- **Trust is by project id and the SHA-256 of the source** (`code-trust.ts`), and what a copied site does follows from its id. A copy of the `.wforge` file keeps its project id, so on the same computer it trusts only what was already trusted (ADR 0019). A site opened from a ZIP, or from a version as a site of its own, gets a new id (ADR 0018), so every component in it asks again, as does any site on another computer. The prompt lists all the pieces at once, so that is one answer, not one for each. **Not tried** with custom components: worth a test in C7.

### F-9. Resource footprint on small computers · **Observed (figures), Hypothesis (impact)** · low

- Helper processes at rest, from the ADR: the hidden view 83–112 MB, the compiler 98–142 MB, and C9's type check 248–268 MB. A person writing in the code view could hold all three, plus Chromium's editor, plus the export worker. Limits allow a view to grow to 512 MB, a second view for an AI draft (C12) to the same, and the compiler's thread 256 MB.
- The view and the compiler stop after two idle minutes, and the type check is to stop when the code view closes, which helps. The ADR measured CI runners, not a 4 or 8 GB Windows laptop, which is a plausible customer. **Suggestion:** add a combined-peak measurement (editor + view + compiler + type check, a code-view session) on a constrained machine to C9's acceptance criteria.

---

## 2. Findings on documents

### D-1. ADR 0028 is now six layers deep and hard to read as a manual

**Observed.** The ADR is 67 KB with six dated amendments. Most of the points above them carry a dated note, and the 27 Dec amendment on pictures, links and rich text wins where point 7 differs. But the replaced text stays in place beside its note, so a reader has to work out what still holds. Examples:

- Point 1: the compile "runs in the canvas styles worker", with a note in the same bullet that since 24 Dec it doesn't.
- Point 3: a long section on the component search by memory stop, marked "(Replaced …)" but left in place; the 24 Dec "which component is to blame" is the current rule.
- Point 7: "Site Settings bindings: resolved before the draw". The note at the top of the point sends the reader to the 27 Dec amendment on pictures, links and rich text, which says Site Settings tokens are dropped until a field can be bound.
- _The build, proposed_: it says it is "the proposal as it was put", so its estimates and its order are the old ones on purpose. C5's "and Settings" has no note.

**Suggestion.** Move the current design into one maintained page beside `docs/components.md` (what the compiler, the view, the drawing's cleaning and the build's drawing do, with their limits), and leave the ADR as the decision and its reasoning. The ADR rule "record new decisions as ADRs" does not need the ADR to also be the manual. This also gives the help and extending docs one thing to point at.

### D-2. Issue bodies and the plan lag the decisions

- #2163's body still lists `withKeptCode` for a publish, and Site Settings tokens, and `<button>` (moved to #2164). Its estimate line is current; its scope text is not. Several issues carry long "Was: …" trails in `Planned:` lines.
- `spec/02` item 87 says the build is "after the first beta sessions", then amends it in brackets. Its later sub-point gives the old timing with no amendment, and item 88 amends it only at its end, so a reader can meet either answer.
- The help and `docs/extending.md` already cover a site's own components, except how to add one, which C7's PR brings with the Add panel's entry. The words aren't settled in `research/product/01-terminology.md`: the help says "made for your site", the code "own component" and the ADR "custom component". Settle the one an owner reads before C7.

---

## 3. What is working well

- **Evidence before decisions.** The trial's numbers on three systems (compile times, view start, memory, the hostile set) are in the ADR, and later amendments add their own measurements, including the discovery that Electron takes no memory limit on a utility process.
- **Plans catch design faults.** The compile job's plan found that a 101-character source takes five seconds (nested arrows); the critique asked for a start limit; the memory-limit trial moved the design to a utility process with a limited thread. These changed the build for the better and would have been production bugs.
- **Consistent handling of trust.** `createComponentDrawing` checks trust first, then the contract version, then the descriptor, then the values, and never logs a name or HTML (`standards §4`). `site-drawings.ts` retries once for a failure that may be a busy computer, and stops a publish rather than dropping a section silently.
- **Reuse over copies.** Limits (`COMPONENT_SOURCE_MAX`, `COMPILED_COMPONENT_MAX`), the descriptor schema and the drawing key live in `@webforge/model` and are used by main, the pipeline and the renderer, as the "written once" rule asks. The Biome rule that keeps `siteLibrary` and `CATALOGUE` out of app code is a good guard for F1.
- **Foundation issues.** #2803 pulled the contract out as its own item before the view, as "a shared piece is built once, first" says.

---

## 4. Suggested next steps, in order

1. Decide, before C7, whether the first beta sessions can reach a component at all (F-1), and add a demand measure to the beta's script.
2. Run the AI authoring trial against the contract (F-5) before C11, and the QuickJS spike (F-3), both small.
3. Resolve `kept`, the edit-inside-a-history-step flow and #2942's format step together (F-6), before another format version.
4. Re-sequence C7 behind C8 or Advanced mode (F-4).
5. Add a running estimate line for custom components to the look back (F-2), and re-estimate C6–C16 against the 1.35× seen so far.
6. Consolidate ADR 0028 into a current-state page (D-1); update the stale issue and spec text (D-2).
7. Add to the build's review checklist: behaviours' treatment of `data-wf-*`, a test of trust on a copied site, a combined-peak memory measurement (F-8, F-9).

## What this review did not do

- It ran nothing: no tests, no app, no trial. Every figure is from the ADR, the issues or the code as written.
- It read the code of C1 to C3, C4's limits and messages, and the main-side parts of C5 (`site-drawings.ts`, `own-class-gate.ts`' outline), not every file, and not the rest of the renderer's canvas side or the Edit panel.
- It did not read C6 onward beyond their issues, as none is built.
- The QuickJS suggestion, the AI failure rate, the keyframes limit and the small-computer footprint are hypotheses, flagged as such above.
