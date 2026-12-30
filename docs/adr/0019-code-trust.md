# 0019. Code trust: the owner confirms code from someone else's site file

- Status: Accepted
- Date: 2026-10-31
- Related: #649, [security review](../reviews/2026-10-30-security-review.md) (S1, S6), [ADR 0017](0017-site-code-in-the-export.md), [ADR 0018](0018-publishing-from-a-version.md), [architecture §9](../../spec/01-architecture.md), C7, F-ED-15

## Context

A `.wforge` file is checked for integrity (ADR 0003), but not for the code inside it. That code is:

- Settings' Custom Code: Head, End of page and Script;
- each Custom Code element;
- the addresses Settings allow.

An export wrote it as it stood, and Preview ran it in the owner's everyday browser from `127.0.0.1`. A "starter site" from a freelancer or a forum could skim every visitor's form under the owner's domain. In Simple mode the owner never sees Custom Code, and Site Check passed it (S1, S6). The file can't vouch for itself, so whatever records trust must live outside it.

## Decision

- **Code is trusted per site and per piece, on this computer only.**
  - Main keeps `code-trust.json` in the app's user data (`main/code-trust.ts`).
  - Each site's entry is keyed by its project id and holds the SHA-256 of each trusted piece's text, never the text, with what kind of piece it was (_Amendment, 30 Dec 2026_, below), at most 1,000 per site (the oldest go first).
  - A copy of a site that keeps its project id matches only pieces its owner already trusted, which are the same code.
  - A damaged file is read as empty: the owner is asked again.
- **A piece becomes trusted in two ways:**
  - **The owner writes it here.** Only the fields code is written in say so, through `EditorSession.codeWritten(before, after)`: a Custom Code element's code field in the Edit panel, and Settings' Head, End of page, Script and allowed addresses. What they wrote is trusted once the owner stops writing, if the site still has it (`renderer/editor/code-trust.ts`).
    - Once the owner stops, or the site or window closes first. A running Preview builds again whenever more code is trusted (`codeTrust.onTrusted`), so what was just written shows there.
    - It's trusted only when the piece was the owner's before the edit: trusted already, or blank. A fix to a line of someone else's script, or an address added to their list, leaves the whole piece to the prompt.
    - Nothing else trusts code, whatever step it records: a paste, Copy Style or an option group's paste, Apply Look, showing a hidden element, an added section, Undo, Redo, opening a file. The trust step doesn't read history steps at all.
  - **The owner confirms it.** Before an export, a Preview or a Preview on Phone, the window lists the pieces main doesn't trust:
    - _Keep the code_ trusts them.
    - _Leave it out_ builds without them, this time only.
    - _Review_ opens the first piece and stops.
      The wording was approved by the product owner on 31 Oct 2026.
- **Main builds only trusted code, whatever the renderer sends.** It filters the snapshot an export or a preview is built from (`withTrustedCode`, through `withRunnableCode` in the pipeline). When the record can't be read, none of the site's code goes in.
  - A pipeline preview run with no `runsCode` runs none of the site's code. An export or publish run runs all of it.
  - CSS isn't code that runs, and is always built.
- **Site Check applies the allow-list only once it is confirmed** (`allowListConfirmed`, ADR 0017). The export checks the site without the code the owner leaves out.
- **Paste in Simple mode leaves out Custom Code** (`advancedOnly` elements), with a toast.
- **Alternatives:**
  - _A flag in the site file._ The file would vouch for itself.
  - _Trust a whole site at once._ One edit by the owner would launder a stranger's script in the same site.
  - _Strip code on open._ That would destroy code the owner wrote elsewhere and moved here, and every legitimate starter template's widgets.

## Consequences

- An owner who opens their own site on a new computer is asked once, and keeps it with one click.
- **4.5 (publish):** its job carries a `SiteDoc` (ADR 0018 §3). Main must filter it with `withKeptCode` and the site's `trusted` predicate before the job, and the renderer must ask through `codeTrust.confirm` before publishing, as the export does.
- **4.6 (Version History):** a restore must not call `codeWritten`, so the code a version brings back is asked about like any other the owner hasn't confirmed. Whatever kind of step it records, it trusts nothing.
- The Site Check panel shows the allow-list as unconfirmed until main answers, a moment after the site opens.

## Amendment, 7 Dec 2026 (ADR 0028): a custom component's source

- **A custom component's source is a piece of code, trusted or not,** like a Custom Code element. Its trust is recorded in `code-trust.json` by the SHA-256 of its text, marked as a component's (_Amendment, 30 Dec 2026_, below), never in the site file.
- **Code an AI wrote is untrusted until its owner keeps it** (MO-10). The review card shows it drawn, in a hidden view of its own (ADR 0028, points 2 and 3), which has no preload, no network and no route to the editor; _Keep_ trusts it. That a component is an AI's draft is known only from this session's tool call and review card, in main's memory, never from the site file.
- **An imported component, one in someone else's site file, or an AI's draft once the site has been reopened, is untrusted until its owner confirms it,** as other code is. It isn't drawn until then, and shows a placeholder (research note 33 §8.2). The site file's `kept` flag only marks a draft for the editor; it never stands in for trust, whatever it says.
- **A component the file flags as an AI's draft** (`kept: false`), once the site is reopened or in someone else's file, is trusted only by its owner's answer, like any other piece: in the prompt (`confirm`), or in _Keep the Code…_ for it alone (`confirmComponent`, #2165). _Keep_ is offered only for a draft this session's AI wrote, and the editor never shows a flagged component as written by the owner's AI, so a file can't pass its code off as their draft and skip the prompt.
- **Untrusted code goes into no export, preview or publish,** through the filter each path already uses: `withTrustedCode` for the export and the preview, and `withKeptCode` for a publish (4.5, above). In `withKeptCode`, "kept" means kept by the trust predicate it is given, not the file's `kept` flag.
- **C1 and C5 add a component's source to `site-code-pieces.ts`** (`packages/model`) as a piece of code beside Custom Code's, so both filters, the prompt's list and Version History's restore see it.
- **A fix by the owner to someone else's component** leaves the whole component to the prompt, as for any other piece.

## Amendment, 30 Dec 2026 (#2165): trust is for a kind of piece

- **A yes to a component's code is no yes to the same text elsewhere.** Keeping a component runs its source in a sealed view on this computer, and its question says visitors get none of it. The same text in Custom Code or Settings goes into the pages and runs for every visitor. With the text's hash alone, one yes gave the other.
- **There are two kinds** (`CodeKind`): `component`, the source of one of the site's own components, and `site`, all the rest: Custom Code elements, Settings' parts and its allowed addresses. Every check and every record names one: the prompt, main's builds, a publish, and main's drawing of a component.
- **A component's entry is `component:` and the hash.** The mark is beside the hash, never hashed with the text, or Custom Code that starts with the mark could have a component's hash.
- **An entry with no mark is `site`'s,** as every one was before. No released version could keep a component's code, so none is a component's; on a computer that ran a build from between the two, the component is asked about once more.
- A publish's job names only the `site` pieces its owner trusts, as its worker gets no component's source.
