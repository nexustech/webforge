import { TooltipProvider } from "@webforge/editor-ui";
import { formatNumber, plural } from "@webforge/i18n";
import { type SiteDoc, STYLE_BRIEF_MAX } from "@webforge/model";
import {
  type ReactElement,
  type ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { expect, fireEvent, waitFor, within } from "storybook/test";
import type { EditorSession } from "../editor/editor-session.js";
import { CommandRegistryProvider } from "../shell/command-context.js";
import { ContextualToolbarsProvider } from "../shell/contextual-toolbar-context.js";
import { PanelRegistryProvider } from "../shell/panel-context.js";
import type { PanelRegistry } from "../shell/panels.js";
import { registriesForTest, sessionWith, type TestRegistries } from "./fixtures.js";

/**
 * Story helpers for the app's Storybook (2.20, B6): a panel as its area registers it, and a dialog
 * on a session, each in the providers the app gives them. Every `register…Panel` has a story made
 * with {@link panelStory}; a test checks it.
 */

/** What a story starts from: the site (a new site's starter page by default). */
export type StoryFixture = { readonly site?: SiteDoc };

/**
 * A panel story's options: its site, and the height of the box the panels sit in, in CSS pixels,
 * for a panel shown at a slot's real height (640 when left out), and each panel's width, for one
 * shown in a narrow column (320 when left out).
 */
export type PanelStoryFixture = StoryFixture & {
  readonly height?: number;
  readonly width?: number;
};

/** A story that draws itself, for a story file's `render`. */
export type DrawnStory = { readonly render: () => ReactElement };

/** The providers the app wraps every panel and dialog in. */
function AppProviders({
  registries,
  children,
}: {
  readonly registries: TestRegistries;
  readonly children: ReactNode;
}) {
  return (
    <CommandRegistryProvider registry={registries.commands}>
      <PanelRegistryProvider registry={registries.panels}>
        <ContextualToolbarsProvider registry={registries.toolbars}>
          <TooltipProvider>{children}</TooltipProvider>
        </ContextualToolbarsProvider>
      </PanelRegistryProvider>
    </CommandRegistryProvider>
  );
}

/**
 * How an area registers a panel: into the registry, on a session; returns how to remove it (a
 * function, or a registration with `remove()`, as the Add panel's).
 */
export type RegisterPanel = (
  panels: PanelRegistry,
  session: EditorSession,
  registries: TestRegistries,
) => (() => void) | { readonly remove: () => void };

function PanelHost({
  register,
  site,
  height,
  width,
}: PanelStoryFixture & { readonly register: RegisterPanel }) {
  const [registries] = useState(registriesForTest);
  const [session] = useState(() => sessionWith(site));
  useEffect(() => {
    const registered = register(registries.panels, session, registries);
    return typeof registered === "function" ? registered : () => registered.remove();
  }, [register, registries, session]);
  const panels = useSyncExternalStore(
    registries.panels.subscribe,
    registries.panels.list,
    registries.panels.list,
  );
  return (
    <AppProviders registries={registries}>
      {/* "drawing" until the panels, registered in an effect after the first render, are on the
          page: the visual tests wait for "ready" (#365). */}
      <div
        className="flex h-[640px] gap-3 bg-background p-3 text-foreground"
        style={height === undefined ? undefined : { height }}
        data-story-state={panels.length === 0 ? "drawing" : "ready"}
      >
        {panels.map(({ id, title, component: Panel }) => (
          <section
            key={id}
            aria-label={title}
            className="flex w-80 flex-col overflow-hidden rounded-md border border-border"
            style={width === undefined ? undefined : { width }}
          >
            <h2 className="border-b border-border px-3 py-1.5 text-xs font-medium">{title}</h2>
            <div className="min-h-0 flex-1 overflow-auto">
              <Panel />
            </div>
          </section>
        ))}
      </div>
    </AppProviders>
  );
}

/**
 * A story of the panels `register` adds (2.20, B6): registered into a registry of their own on a
 * session for `fixture`'s site, as the app does, and drawn side by side, each under its title.
 *
 * @example export const Site: Story = panelStory((panels, session) => registerSitePanel(panels, session, sitePanelDepsForTest()));
 */
export function panelStory(register: RegisterPanel, fixture: PanelStoryFixture = {}): DrawnStory {
  return { render: () => <PanelHost register={register} {...fixture} /> };
}

function DialogHost({
  draw,
  site,
}: {
  readonly draw: (session: EditorSession) => ReactNode;
  readonly site?: SiteDoc;
}) {
  const [registries] = useState(registriesForTest);
  const [session] = useState(() => sessionWith(site));
  return <AppProviders registries={registries}>{draw(session)}</AppProviders>;
}

/**
 * A story of a dialog `draw` shows on a session for `fixture`'s site (2.20, B6), in the providers
 * the app gives it.
 */
export function dialogStory(
  draw: (session: EditorSession) => ReactNode,
  fixture: StoryFixture = {},
): DrawnStory {
  return { render: () => <DialogHost draw={draw} {...fixture} /> };
}

/**
 * Scrolls `element` to the top of the list it's in, for a story whose play shows a part further
 * down (#2175). A font that loads after the scroll can change the rows' heights by a fraction of a
 * pixel, and a screenshot then comes out a pixel off. So it lays the page out first, which starts
 * the fonts loading (until then `document.fonts.ready` resolves at once), waits for them and a
 * frame, then scrolls and puts each list it's in on a whole pixel. Drawn 2,400 times in CI, it
 * never came out a pixel off; waiting for the fonts without the layout first did, 1 in 600.
 */
export async function scrollToTop(element: HTMLElement): Promise<void> {
  element.getBoundingClientRect();
  await element.ownerDocument.fonts.ready;
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  element.scrollIntoView({ block: "start" });
  for (let each = element.parentElement; each !== null; each = each.parentElement) {
    each.scrollTop = Math.round(each.scrollTop);
  }
}

/** Waits until the `count` code editors in `root` are drawn: CodeMirror loads with the first (#1223). */
export async function codeEditorsDrawn(root: HTMLElement, count = 1): Promise<void> {
  await waitFor(() => expect(root.querySelectorAll(".cm-content")).toHaveLength(count), {
    timeout: 20_000,
  });
}

/** A line of a long style brief, for {@link longStyleBrief}. */
const STYLE_BRIEF_LINE = "Warm and calm, for families; cream and soft browns, nothing loud. ";

/** A style brief of at least `length` characters, in whole lines, for a story near or over its limit. */
export const longStyleBrief = (length: number) =>
  STYLE_BRIEF_LINE.repeat(Math.ceil(length / STYLE_BRIEF_LINE.length)).trim();

/**
 * Checks that the count of `brief`, a style brief's field in the dialog open, shows as its text
 * nears its limit and moves `below`, what comes after it, nowhere (#2773). Puts its text back.
 */
export async function expectCountMovesNothing(
  brief: HTMLTextAreaElement,
  below: HTMLElement,
): Promise<void> {
  const body = within(brief.ownerDocument.body);
  const top = () => below.getBoundingClientRect().top - brief.getBoundingClientRect().top;
  // Opening, the dialog grows to its size, which would change what is measured.
  await waitFor(() => expect(body.getByRole("dialog").getAnimations()).toHaveLength(0));
  const before = top();
  const words = brief.value;
  const near = "a".repeat(STYLE_BRIEF_MAX * 0.8);
  fireEvent.change(brief, { target: { value: near } });
  await body.findByText(
    plural("form.count", STYLE_BRIEF_MAX, { length: formatNumber(near.length) }),
  );
  await expect(top()).toBe(before);
  fireEvent.change(brief, { target: { value: words } });
  await waitFor(() => expect(brief).toHaveValue(words));
}
