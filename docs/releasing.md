# Releasing

How a version of the desktop app gets from `main` to the people who use it (5.2, spec/03 §10). The
workflow is `.github/workflows/release.yml`; its header has the details.

## Making a release

1. **The release pull request.** After every merge to `main`, release-please updates a pull request
   titled `chore(main): release <version>`. It holds the next version and the CHANGELOG entries
   since the last release, both worked out from the merged pull requests' Conventional Commit
   titles:
   - `feat` raises the minor version and `fix` or `perf` the patch. Before 1.0, a breaking change
     (`feat!`) raises the minor version too.
   - Only `feat`, `fix`, `perf` and `revert` appear in the CHANGELOG.
   - To choose the version yourself (1.0, say), end a pull request's description with a
     `Release-As: 1.0.0` line: the description is its squash commit's message.
2. **Before marking it ready, add the release to `RELEASES`** in
   `apps/desktop/src/main/format-releases.ts`, with the file format it writes (`FORMAT_VERSION` in
   `packages/storage`) and its site format (`SITE_FORMAT_VERSION` in `packages/model`): a copy
   kept from before an update (#1525) names the releases that open it from that list. A test fails
   while the current file format has no release, so a format change can't forget it: the PR that
   changes the file format adds the next release itself, and the release checks that entry's number
   and site format.
3. **Mark it ready, and wait for its CI.** release-please opens the pull request as a draft, and its
   updates leave it one: a draft runs no CI, so the merges between releases don't run every job for
   it (#2860). When the release should go out, first bring it up to date if it's behind `main`
   (`gh pr update-branch <number>`), as step 2's pull request usually leaves it. Then mark it ready
   (`gh pr ready <number>`), which starts the full run, and wait for "CI passed" on its latest
   commit.
   - **It's a full pass** (#2910; the product owner, 26 Dec 2026): every job on Windows, macOS and
     Linux, those that otherwise run only at night included, as other pull requests don't run
     macOS's E2E. So it takes longer than theirs. The pull request can't merge without it.
   - If a job fails, find out why first. For a flaky test, file its issue (or find its open one),
     then choose "Re-run failed jobs": the full pass counts once they pass. The jobs that had
     passed needn't run again.
   - No full pass is given while the repository variable `FULL_CI_ENABLED` is off, as Windows and
     macOS don't run.
   - Hold other merges until it's in. One that adds to the CHANGELOG still updates it once it's
     ready, and its CI starts again. Any other can leave it behind `main`, which it can't merge
     from: `gh pr update-branch <number>` brings it up to date, and starts its CI again.
   - If the release is put off, `gh pr ready <number> --undo` makes it a draft again.
   - Without a `RELEASE_PLEASE_TOKEN` secret (below), GitHub runs no CI for release-please's update
     of a ready pull request, as the workflow's own token pushed it: close and reopen the pull
     request to start it.
4. **Merge it** once its CI has passed. release-please tags the merge `v<version>` and
   makes a **draft** GitHub Release with the CHANGELOG entries.
5. **The builds.** The same workflow run first checks that the commit has had its full pass, on
   itself or on the release pull request's last commit, when both hold the same files
   (`tools/src/full-pass.ts`). Without one it stops at "Release to build", red, before any
   installer is built, and its summary says what to do: `gh workflow run ci.yml --ref v<version>`,
   then, once its "CI passed" is green, "Re-run failed jobs" on the release's run. Don't publish a
   draft with no installers. With one, it builds the Windows installer and the macOS DMG and zip
   from the tag, and uploads them to the draft, with electron-updater's feed files: Stable's
   (`latest.yml`, `latest-mac.yml`) and Beta's (`beta.yml`, `beta-mac.yml`). The run's summary
   links to the draft. If a build fails, "Re-run failed jobs" builds it again and replaces what it
   had uploaded.
6. **Write what's new, for testers,** at the top of the draft's notes, above the CHANGELOG entries:
   see [The lines for testers](#the-lines-for-testers). Do it before publishing, as the testers'
   page shows them from that moment.
7. **Beta: publish the draft as a prerelease** once its installers have been checked ("Set as a
   pre-release"). Until then nobody gets the release: the app's updater doesn't see drafts, and nor
   does the testers' page. Then, once the testers' page is live (#2915):
   - the product owner opens the page, as only an invited address can. It reads GitHub's list each
     time it's opened, so nothing needs deploying, but GitHub's answer can be a minute old: if it
     shows the version before, wait and open it again. Check the version, the Windows download and
     the lines, then choose **It says Chip** to see the Mac's;
   - [email the testers](beta/testers.md#email-everyone). Those on a Mac get the version no other
     way, as the app doesn't update itself there yet.
8. **Stable, a share at a time.** Once it has gone well on Beta, move it to Stable for some of the
   people on it, then all of them:

   ```bash
   node tools/src/stage-rollout.ts v1.2.0 20
   node tools/src/stage-rollout.ts v1.2.0 100
   ```

   The first makes it the latest release, which Stable reads, offered to 20% of Stable's
   installations; the second offers it to everyone. Each installation keeps the same place in the
   share, so a larger share reaches the same people and more. Beta isn't affected.

## The lines for testers

The testers' page shows a **What's new in this version** list, taken from the release's notes: the
lines under a `## For testers` heading, up to the next heading. The CHANGELOG entries are never
shown there. Without that heading, the page says nobody has written up what's new yet.

```markdown
## For testers

- You can copy a section from one page to another.
- The preview opens faster.

## [0.8.0](…) (2027-01-20)
```

- **Two to six lines,** each a whole sentence on one line, as each line becomes an item of its own.
- **What they'll notice,** in the words the app uses: what they can now do, and what was going wrong
  and isn't. Leave out anything they can't see.
- **Plain text only.** The page shows `**bold**`, a link or an issue's number just as it's typed.
- **No price, trial or refund,** and no tester's name, or anything that tells who reported a fault.

A mistake can be put right after publishing: edit the release, and the page has it the next time
it's opened.

**What the page looks for.** It shows the highest version tagged `v<number>.<number>.<number>` that
holds both `…-Setup-<version>.exe` and `…-<version>-arm64.dmg`, so a dry run never shows. Changing
`artifactName` in `apps/desktop/electron-builder.yml`, the tags or the heading above means teaching
the testers' site the new one beside the old one first (`sites/testers/client/release.ts` in its
own, private repository). Otherwise the page misses the new version, or its lines.

**To take a version off the page,** make it a draft again (`gh release edit v<version> --draft`).
The page goes back to the one before, and an app that hasn't downloaded it yet won't. One that has
still installs it when it closes, and one that's already updated keeps it.

## Channels

People choose theirs in Settings › App › Updates. Until they do, an installation follows Beta while
its version is below 1.0.0 (every release before 1.0 is a prerelease, so Stable has none) and
Stable from 1.0.0. Only a choice is stored, so the default moves with the version.

- **Stable** gets the repository's latest release: one published as a prerelease isn't one yet.
- **Beta** gets the newest published release, prereleases included, so each release reaches it
  first, and every Stable release reaches it too.
- Moving from Beta to Stable never installs an older version: the app waits for a Stable release
  newer than the one it has.

The version is in the root `package.json` and `apps/desktop/package.json`, and release-please
changes both; About shows the app's. The first release is 0.1.0 (`initial-version`); without it,
release-please would start at 1.0.0. release-please writes `CHANGELOG.md` in its own style, so
Biome leaves that file alone (`biome.json`): don't format it by hand.

## A dry run

"Run workflow" on the Release workflow (`gh workflow run release.yml --ref <branch>`) builds the
branch on Windows and macOS as `<version>-dry-run.<run number>`, into a draft release of its own.
It's for checking the workflow and the installers: download them from the draft, then delete the
draft. A draft makes no tag, so nothing else is left behind. Only a dry run of `main` is signed:
another branch's code hasn't been reviewed, so its installers are always unsigned.

## Secrets

Each is optional. Without the signing secrets the installers are built unsigned, with a warning in
the run.

- `RELEASE_PLEASE_TOKEN`: a fine-grained token with contents and pull-request write access to
  this repository, so release-please can open its pull request, and an update to it once it's ready
  starts its CI by itself. Without it, the workflow's own token can open the pull request only once
  the repository allows it: Settings › Actions › General › "Allow GitHub Actions to create and
  approve pull requests". With it, the Merge queue also re-arms a PR left CLEAN (#2132; the
  product owner, 7 Dec 2026), so that PR's merge starts `release.yml` as one armed by hand does.
  Keep its pull-request write access: turning auto-merge off and on needs it.
- **macOS:**
  - `CSC_LINK` and `CSC_KEY_PASSWORD`: the Developer ID certificate (a base64 `.p12`) and its
    password;
  - `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID`: notarisation.
- **Windows,** by the route Q3 chooses:
  - `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET`: Azure Artifact Signing;
  - `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD`: a code-signing certificate.

Signing also needs electron-builder's signing options in `apps/desktop/electron-builder.yml`, which
0.5b (#850) adds with the secrets.

The workflow signs only a release or a dry run of `main`, but that check is in the workflow, which
a branch can change: anyone who can push could have a branch's dry run sign its own code. So 0.5b
keeps the signing secrets in a protected `release` environment, open only to `main` and the `v*`
tags and with a required reviewer, not in the repository's secrets, and the build job names that
environment.
