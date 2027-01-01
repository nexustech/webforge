import { act, render } from "@testing-library/react";
import { Button } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { useState } from "react";
import { createStore } from "zustand/vanilla";
import type { CanvasApi } from "../../../shared/ipc/canvas.js";
import { CanvasCover } from "../../editor/CanvasCover.js";
import { tellCanvasOutdated } from "../../editor/canvas-styles-notice.js";
import { ItemCssView } from "../../editor/editing/ItemCssView.js";
import { connectSiteCss, createSiteCssStatus } from "../../editor/site-css.js";
import { ClassesField } from "../../fields/classes/ClassesField.js";
import { COMMAND_IDS } from "../../shell/command-ids.js";
import { stylesheetPanelArea } from "../../stylesheet/area.js";
import { preferencesForTest, sessionWith } from "../fixtures.js";
import { fakePreloadApi } from "../preload.js";
import { drawArea } from "./area.test-helper.js";
import { button, type CallEntry, twice } from "./call-judge.test-helper.js";

// The canvas styles worker's calls (#3162): the canvas's own styles, the classes the person can
// browse, and an element's CSS.

type Draw = CallEntry["draw"];

/** The worker, answering well; it knows a few classes, and none with an element's name. */
const worker = (): CanvasApi =>
  fakePreloadApi({
    canvas: {
      compileCss: async () => ({ status: "compiled", css: ".p-4{padding:1rem}", bodyClass: "" }),
      classCatalogue: async () => ({
        status: "loaded",
        classes: ["p-4", "shadow-lg"],
        variants: [],
        variables: [],
      }),
      classCss: async (_theme, names) => ({
        status: "css",
        css: names.map((name) =>
          /!$|^(p-4|shadow-lg)$/.test(name) ? `.${name} { --set: 1; }` : null,
        ),
      }),
      itemHtml: async () => ({ status: "html", html: '<h2 class="rounded-box!">Fresh bread</h2>' }),
    },
  }).canvas;

/** The canvas, with its cover, styled by the worker; and a button that changes the theme. */
const canvas =
  (change: boolean): Draw =>
  (give) => {
    const api = worker();
    const session = sessionWith();
    const status = createSiteCssStatus();
    const engine = createFakeEngine({ unstyled: true });
    engine.setSiteCss = () => void act(() => engine.showStyled());
    if (!change) give(api);
    tellCanvasOutdated(status);
    connectSiteCss(engine, session, (request) => api.compileCss(request), status, {
      classes: createStore<readonly string[]>(() => []),
      styledWith: () => undefined,
    });
    let given = !change;
    render(
      <>
        <Button
          onClick={() => {
            // From here on: the first styles are shown.
            if (!given) give(api);
            given = true;
            session.edit("props", "Edited theme", (draft) => {
              draft.theme.radius.box = draft.theme.radius.box === "none" ? "s" : "none";
            });
          }}
        >
          Change the theme
        </Button>
        <CanvasCover engine={engine} status={status} />
      </>,
    );
    return undefined;
  };

/** A theme of its own each time: a list of classes is kept by the theme it's for. */
let hue = 0;

/** A CSS classes field on `api`. */
const classes: Draw = (give) => {
  const api = worker();
  give(api);
  const session = sessionWith();
  hue += 1;
  session.edit("props", "Edited theme", (site) => {
    site.theme.colors.primary.h = hue;
  });
  const get = () => api;
  function Field() {
    const [value, setValue] = useState<unknown>("");
    return (
      <ClassesField
        id="classes"
        labelId="classes-label"
        field={{ kind: "classes", label: "CSS classes", validate: () => undefined }}
        value={value}
        onChange={setValue}
        onCommit={() => undefined}
        session={session}
        canvas={get}
      />
    );
  }
  render(<Field />);
  return undefined;
};

/** The first section's CSS tab. */
const cssTab: Draw = (give) => {
  const api = worker();
  give(api);
  const session = sessionWith();
  const { pages, homePageId } = session.history.document.getState();
  session.select(pages[homePageId]?.doc.content[0]?.props.id ?? "");
  render(
    <ItemCssView
      session={session}
      api={api}
      drawings={createStore(() => 0)}
      copyText={async () => null}
      groups={[]}
      labelOf={(field) => field}
    />,
  );
  return undefined;
};

/** The Stylesheet panel, with a section that has a look of its own selected. */
const stylesheet: Draw = (give) => {
  const api = fakePreloadApi({ canvas: worker() });
  give(api.canvas);
  const session = sessionWith();
  const { pages, homePageId } = session.history.document.getState();
  const first = pages[homePageId]?.doc.content[0]?.props.id ?? "";
  session.edit("props", "Edited section", (draft) => {
    const node = draft.pages[draft.homePageId]?.doc.content[0];
    if (node !== undefined) node.props.lookCorners = "large";
  });
  session.select(first);
  return drawArea({
    area: stylesheetPanelArea,
    api,
    session,
    commands: [COMMAND_IDS.stylesheetMoveLook, COMMAND_IDS.stylesheetTarget],
    preferences: preferencesForTest({ preferences: { editorLevel: "advanced" } }),
  });
};

const moveToCss = () => button(t("stylesheet.move"));

/** A failure that may pass is tried again, which its own tests check; the last one is said. */
const ONCE_FOR_GOOD = {
  alsoWell: { failed: "It's asked again up to four times, over 15 seconds, and said after that" },
  answers: { "failed for good": { status: "failed", retry: false } },
};

export const canvasEntries = {
  compileCss: [
    { name: "The canvas's first styles", draw: canvas(false), ...ONCE_FOR_GOOD },
    {
      name: "The canvas's styles, after a change",
      draw: canvas(true),
      press: () => button("Change the theme"),
      madeAfter: 500,
      excused: [twice("Each change is compiled for")],
      ...ONCE_FOR_GOOD,
    },
  ],
  classCatalogue: [{ name: "Browse Classes…, as its field shows", draw: classes }],
  classCss: [
    {
      name: "Browse Classes, its first class",
      draw: classes,
      press: () => button(t("editPanel.classes.browse")),
    },
    { name: "The CSS tab, its rules", draw: cssTab, madeAfter: 1000 },
    {
      name: "Move This Look to CSS, its rules",
      draw: stylesheet,
      press: moveToCss,
      excused: [
        twice(
          "One move asks for its rules, then whether its class's name is free; the second press asks nothing",
        ),
      ],
    },
    {
      name: "Target This Element, whether its new class's name is free",
      draw: stylesheet,
      press: () => button(t("stylesheet.target")),
    },
  ],
  itemHtml: [
    { name: "The CSS tab, its markup", draw: cssTab, madeAfter: 1000 },
    {
      name: "Move This Look to CSS, its markup",
      draw: stylesheet,
      press: moveToCss,
      excused: [
        twice(
          "One move asks for the element as it is, then without what moves; the second press asks nothing",
        ),
      ],
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
