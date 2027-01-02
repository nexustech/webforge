// @vitest-environment happy-dom
import { startCompletion } from "@codemirror/autocomplete";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EditorLevelProvider } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { teamComponent, testNode } from "@webforge/model/testing";
import { afterEach, describe, expect, it } from "vitest";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../shared/starter-site.js";
import {
  type ItemRequests,
  ItemToShow,
  OwnDrawings,
  OwnThemes,
  SiteWide,
  TrustedCode,
} from "../editor/window-services.js";
import { CommandRegistryProvider } from "../shell/command-context.js";
import { editorOf, readyCodeEditor } from "../testing/code-editor.test-helper.js";
import { editorContextForTest } from "../testing/editor-context.js";
import {
  codeTrustForTest,
  ownDrawingsForTest,
  registriesForTest,
  sessionWith,
} from "../testing/fixtures.js";
import { servicesForTest } from "../testing/services.js";
import { ownThemesForTest } from "../testing/theme-fixtures.js";
import { editPanelArea } from "./area.js";

afterEach(cleanup);
readyCodeEditor();

describe("editPanelArea (#668)", () => {
  it("registers the Edit panel in the right column's top, and removes it", () => {
    const registries = registriesForTest();
    const ctx = editorContextForTest({
      ...registries,
      ...servicesForTest(
        [SiteWide, registries.siteWide],
        [OwnThemes, ownThemesForTest()],
        [OwnDrawings, ownDrawingsForTest(sessionWith())],
        [TrustedCode, codeTrustForTest(sessionWith())],
        [ItemToShow, createStore(() => ({}))],
      ),
    });

    const remove = editPanelArea.register(ctx);

    expect(registries.panels.list()).toEqual([
      expect.objectContaining({ id: "edit", slot: "right.top", title: t("editPanel.title") }),
    ]);

    remove();
    expect(registries.panels.list()).toEqual([]);
  });

  it("opens the item asked for, its group unfolded for good and out from under a search (#2942)", async () => {
    const team = teamComponent();
    const site = starterSite();
    site.components[team.id] = team;
    site.pages[site.homePageId]?.doc.content.push(
      testNode(team.type, "team", { members: [{ id: "a", name: "Rosa" }] }),
    );
    const session = sessionWith(site);
    const registries = registriesForTest();
    const itemToShow: ItemRequests = createStore(() => ({}));
    editPanelArea.register(
      editorContextForTest({
        ...registries,
        session,
        ...servicesForTest(
          [SiteWide, registries.siteWide],
          [OwnThemes, ownThemesForTest()],
          [OwnDrawings, ownDrawingsForTest(session)],
          [TrustedCode, codeTrustForTest(session)],
          [ItemToShow, itemToShow],
        ),
      }),
    );
    session.select("team");
    const Edit = registries.panels.list()[0]?.component;
    if (Edit === undefined) throw new Error("no panel");
    render(
      <CommandRegistryProvider registry={registries.commands}>
        <Edit />
      </CommandRegistryProvider>,
    );
    const user = userEvent.setup();
    const closed = () => registries.preferences.getState().preferences.editPanel.closedGroups;
    await user.click(screen.getByRole("button", { name: "Items" }));
    expect(closed()).toEqual({ [team.type]: ["content:items"] });
    expect(screen.queryByRole("button", { name: "Rosa" })).toBeNull();

    act(() => itemToShow.setState({ item: { nodeId: "team", list: "members", id: "a" } }));

    const row = await screen.findByRole("button", { name: "Rosa" });
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(closed()).toEqual({});
  });

  it("suggests a page's own anchors in its code, and every page's in the Footer's (#1223)", async () => {
    const site = starterSite();
    const [home, other] = Object.values(site.pages);
    if (home === undefined || other === undefined) throw new Error("no pages");
    const code = (id: string) => testNode("CustomCode", id, { code: '<a href="#">' });
    home.doc.content = [
      code("here"),
      testNode("Section", "s", { advanced: { anchorId: "hours" } }),
    ];
    other.doc.content = [testNode("Section", "o", { advanced: { anchorId: "prices" } })];
    site.layout.footer = [code("foot")];
    const session = sessionWith(site);
    const registries = registriesForTest();
    editPanelArea.register(
      editorContextForTest({
        ...registries,
        session,
        ...servicesForTest(
          [SiteWide, registries.siteWide],
          [OwnThemes, ownThemesForTest()],
          [OwnDrawings, ownDrawingsForTest(session)],
          [TrustedCode, codeTrustForTest(session)],
          [ItemToShow, createStore(() => ({}))],
        ),
      }),
    );
    const Edit = registries.panels.list()[0]?.component;
    if (Edit === undefined) throw new Error("no panel");
    session.select("here");
    render(
      <EditorLevelProvider level="advanced">
        <CommandRegistryProvider registry={registries.commands}>
          <Edit />
        </CommandRegistryProvider>
      </EditorLevelProvider>,
    );
    const suggested = async () => {
      const view = await editorOf();
      act(() => {
        view.focus();
        view.dispatch({ selection: { anchor: '<a href="#'.length } });
        startCompletion(view);
      });
      const options = await screen.findAllByRole("option", undefined, { timeout: 10_000 });
      return options.map((each) => each.textContent?.replace("Section anchor", ""));
    };
    expect(await suggested()).toEqual(["hours"]);

    act(() => session.select("foot"));
    await waitFor(async () => expect(await suggested()).toEqual(["hours", "prices"]), {
      timeout: 10_000,
    });
  });

  it("says the selected one goes without some of its styles on a page with too many (#2165)", () => {
    const team = teamComponent();
    const site = starterSite();
    site.components[team.id] = team;
    site.pages[site.homePageId]?.doc.content.push(testNode(team.type, "team"));
    const session = sessionWith(site);
    const registries = registriesForTest();
    const drawings = {
      ...ownDrawingsForTest(session),
      unstyled: createStore<ReadonlySet<string>>(() => new Set(["team"])),
    };
    editPanelArea.register(
      editorContextForTest({
        ...registries,
        session,
        ...servicesForTest(
          [SiteWide, registries.siteWide],
          [OwnThemes, ownThemesForTest()],
          [OwnDrawings, drawings],
          [TrustedCode, codeTrustForTest(session)],
          [ItemToShow, createStore(() => ({}))],
        ),
      }),
    );
    session.select("team");
    const Edit = registries.panels.list()[0]?.component;
    if (Edit === undefined) throw new Error("no panel");
    render(
      <CommandRegistryProvider registry={registries.commands}>
        <Edit />
      </CommandRegistryProvider>,
    );

    const words = t("componentImport.unstyled", { name: team.descriptor.label });
    expect(screen.getByText(words)).toBeDefined();
  });
});
