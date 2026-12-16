// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { t } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import type { EditorSession } from "../editor/editor-session.js";
import { copySelection, saveAsSharedSection } from "../editor/shared-sections.js";
import { COMMAND_IDS, type CommandId } from "../shell/command-ids.js";
import type { SiteWideConfirm } from "../shell/confirm-site-wide.js";
import {
  registriesForTest,
  sessionWith,
  siteWideForTest,
  skippedNoticesForTest,
} from "../testing/fixtures.js";
import {
  registerSharedSectionCommands,
  removeSharedSection,
  SharedSectionNameDialog,
} from "./SharedSectionCommands.js";

// The shared-section commands and their name dialog (1.29, F-ED-23, #991): when each is on, what
// it asks, and what it changes.

afterEach(cleanup);

const site = (session: EditorSession) => session.history.document.getState();
const labels = (session: EditorSession) =>
  session.history.state.getState().entries.map((entry) => entry.label);
const sharedIds = (session: EditorSession) => Object.keys(site(session).sharedSections);

/** The starter site with its first section selected, and the commands registered on it. */
function setUp(siteWide: Pick<SiteWideConfirm, "confirmSiteWide"> = siteWideForTest()) {
  const session = sessionWith(starterSite());
  session.select("section-1");
  const { commands } = registriesForTest();
  const askName = vi.fn();
  const beforeAction = vi.fn();
  const registered = registerSharedSectionCommands(commands, session, {
    beforeAction,
    askName,
    siteWide,
  });
  const enabled = (id: CommandId) => commands.get(id)?.enabled;
  const reason = (id: CommandId) => commands.get(id)?.disabledReason;
  return { session, commands, askName, beforeAction, registered, enabled, reason };
}

/** Saves the selected section as shared section "Hours", which selects it in its copy. */
function saveAndSelectCopy(session: EditorSession) {
  saveAsSharedSection(session, "Hours");
  const { pageId, nodeId } = session.ui.getState();
  return copySelection(site(session), pageId, nodeId);
}

describe("the shared-section commands (1.29, F-ED-23)", () => {
  it("offers Save for a section of the page, and the others for a copy", () => {
    const { session, enabled, reason } = setUp();

    expect(enabled(COMMAND_IDS.saveSharedSection)).toBe(true);
    expect([
      enabled(COMMAND_IDS.renameSharedSection),
      enabled(COMMAND_IDS.detachSharedSection),
      enabled(COMMAND_IDS.deleteSharedSection),
    ]).toEqual([false, false, false]);
    // Each says why it's off (#1010).
    expect([
      reason(COMMAND_IDS.renameSharedSection),
      reason(COMMAND_IDS.detachSharedSection),
      reason(COMMAND_IDS.deleteSharedSection),
    ]).toEqual(Array(3).fill("No shared section selected: select one on this page first."));

    const selected = saveAndSelectCopy(session);
    expect(selected).toBeDefined();
    expect(enabled(COMMAND_IDS.saveSharedSection)).toBe(false);
    expect(reason(COMMAND_IDS.saveSharedSection)).toBe(
      "Already shared, as a linked copy: select another section to save it.",
    );
    expect([
      enabled(COMMAND_IDS.renameSharedSection),
      enabled(COMMAND_IDS.detachSharedSection),
      enabled(COMMAND_IDS.deleteSharedSection),
    ]).toEqual([true, true, true]);
  });

  it("says why Save is off for each kind of selection (UR-11, #1773)", () => {
    const { session, reason } = setUp();
    const site = session.history.document.getState();
    const header = site.layout.header[0]?.props.id;
    if (header === undefined) throw new Error("no Header");

    session.select(null);
    expect(reason(COMMAND_IDS.saveSharedSection)).toBe(
      "Nothing selected: select a section of this page to save it.",
    );
    session.select(header);
    expect(reason(COMMAND_IDS.saveSharedSection)).toBe(
      "Part of the shared Header: it's on every page already.",
    );
    // An element inside a section of the page.
    const inside = (
      site.pages[site.homePageId]?.doc.content[0]?.props.content as
        | { props: { id: string } }[]
        | undefined
    )?.[0]?.props.id;
    if (inside === undefined) throw new Error("no element in the first section");
    session.select(inside);
    expect(reason(COMMAND_IDS.saveSharedSection)).toBe(
      "Not a section: select the section it's in to save it.",
    );
  });

  it("turns them all off while the layout is locked, or several elements are selected", () => {
    const { session, registered, enabled, reason } = setUp();

    registered.setLayoutLocked(true);
    expect(enabled(COMMAND_IDS.saveSharedSection)).toBe(false);
    expect(reason(COMMAND_IDS.saveSharedSection)).toBe(
      "The layout is locked in Content mode: switch to Design mode to change it.",
    );
    registered.setLayoutLocked(false);
    expect(enabled(COMMAND_IDS.saveSharedSection)).toBe(true);
    // Another element selected too (1.31).
    session.toggleSelected("heading-1");
    expect(enabled(COMMAND_IDS.saveSharedSection)).toBe(false);
    expect(reason(COMMAND_IDS.saveSharedSection)).toBe(
      "More than one selected: select just one section.",
    );
  });

  it("asks for a name to save under, the section's own, and for one to rename to", () => {
    const { session, commands, askName, beforeAction } = setUp();

    commands.run(COMMAND_IDS.saveSharedSection);
    expect(beforeAction).toHaveBeenCalledOnce();
    expect(askName).toHaveBeenLastCalledWith({ kind: "save", suggested: expect.any(String) });

    const selected = saveAndSelectCopy(session);
    commands.run(COMMAND_IDS.renameSharedSection);
    expect(askName).toHaveBeenLastCalledWith({
      kind: "rename",
      id: selected?.shared.id,
      suggested: "Hours",
    });
  });

  it("detaches a copy, leaving the shared section, as one step", () => {
    const { session, commands } = setUp();
    saveAndSelectCopy(session);

    commands.run(COMMAND_IDS.detachSharedSection);

    expect(sharedIds(session)).toHaveLength(1);
    const { pageId } = session.ui.getState();
    expect(copySelection(site(session), pageId, session.ui.getState().nodeId)).toBeUndefined();
    expect(labels(session)).toHaveLength(2);
  });

  it("asks before deleting a shared section a page has a copy of, and deletes only on yes (D7)", async () => {
    const siteWide = siteWideForTest({ agree: false });
    const { session, commands } = setUp(siteWide);
    saveAndSelectCopy(session);

    commands.run(COMMAND_IDS.deleteSharedSection);
    await vi.waitFor(() => expect(siteWide.asked).toHaveLength(1));
    expect(siteWide.asked[0]).toMatchObject({ affectedPages: 1 });
    expect(sharedIds(session)).toHaveLength(1);

    siteWide.agree = true;
    commands.run(COMMAND_IDS.deleteSharedSection);
    await vi.waitFor(() => expect(sharedIds(session)).toEqual([]));
  });

  it("deletes it at once with Ask before changes… off, saying so, and Undo brings it back (#2543)", async () => {
    const siteWide = siteWideForTest({ askFirst: false });
    const { session, commands } = setUp(siteWide);
    const notices = skippedNoticesForTest(siteWide, session);
    saveAndSelectCopy(session);
    const before = session.history.document.getState();

    commands.run(COMMAND_IDS.deleteSharedSection);
    await vi.waitFor(() => expect(sharedIds(session)).toEqual([]));

    expect(siteWide.asked).toEqual([]);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatch(/\. 1 page of your site changed\.$/);
    session.history.undo();
    expect(session.history.document.getState()).toEqual(before);
  });

  it("deletes one no page has a copy of without asking, and nothing for one that's gone", () => {
    const siteWide = siteWideForTest();
    const { session, commands } = setUp(siteWide);
    const selected = saveAndSelectCopy(session);
    if (selected === undefined) throw new Error("no copy");
    const id = selected.shared.id;
    // Its only copy detached: no page has one now.
    commands.run(COMMAND_IDS.detachSharedSection);

    removeSharedSection(session, id, siteWide);

    expect(siteWide.asked).toEqual([]);
    expect(sharedIds(session)).toEqual([]);
    const steps = labels(session).length;
    removeSharedSection(session, id, siteWide);
    expect(labels(session).length).toBe(steps);
  });

  it("removes its commands, and stops following the session", () => {
    const { session, commands, registered } = setUp();
    const update = vi.spyOn(commands, "update");

    registered.remove();
    session.select("heading-1");

    expect(
      [
        COMMAND_IDS.saveSharedSection,
        COMMAND_IDS.renameSharedSection,
        COMMAND_IDS.detachSharedSection,
        COMMAND_IDS.deleteSharedSection,
      ].map((id) => commands.get(id)),
    ).toEqual([undefined, undefined, undefined, undefined]);
    expect(update).not.toHaveBeenCalled();
  });
});

describe("the shared section's name dialog (F-ED-23)", () => {
  it("saves the selected section under the name given, as one step", async () => {
    const session = sessionWith(starterSite());
    session.select("section-1");
    const onClose = vi.fn();
    render(
      <SharedSectionNameDialog
        session={session}
        naming={{ kind: "save", suggested: "Welcome" }}
        onClose={onClose}
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: t("canvas.saveSharedSection.confirm") }),
    );

    expect(onClose).toHaveBeenCalled();
    expect(Object.values(site(session).sharedSections).map((each) => each.name)).toEqual([
      "Welcome",
    ]);
  });

  it("renames a shared section, refusing a name another has", async () => {
    // A page with a second section, saved as another shared section, "Contact".
    const start = starterSite();
    start.pages[start.homePageId]?.doc.content.push({
      type: "Section",
      props: { id: "section-2" },
    });
    const session = sessionWith(start);
    session.select("section-2");
    saveAsSharedSection(session, "Contact");
    session.select("section-1");
    const selected = saveAndSelectCopy(session);
    if (selected === undefined) throw new Error("no copy");
    expect(sharedIds(session)).toHaveLength(2);
    const onClose = vi.fn();
    render(
      <SharedSectionNameDialog
        session={session}
        naming={{ kind: "rename", id: selected.shared.id, suggested: "Hours" }}
        onClose={onClose}
      />,
    );
    const field = screen.getByRole("textbox");
    const confirm = () =>
      userEvent.click(
        screen.getByRole("button", { name: t("canvas.renameSharedSection.confirm") }),
      );

    await userEvent.clear(field);
    await userEvent.type(field, "Contact");
    await confirm();
    expect(onClose).not.toHaveBeenCalled();
    expect(site(session).sharedSections[selected.shared.id]?.name).toBe("Hours");

    await userEvent.clear(field);
    await userEvent.type(field, "Opening hours");
    await confirm();

    expect(site(session).sharedSections[selected.shared.id]?.name).toBe("Opening hours");
  });
});
