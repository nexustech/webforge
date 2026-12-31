import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { scaledTestTimeout, TEST_DIR_REMOVAL } from "@webforge/test-utils/vitest";
import { listEditorPanel } from "@webforge/tools/scaffold/panel";
import {
  addHelpTopic,
  folderProblem,
  registerStrings,
  STRINGS_FILES,
  stringKeys,
} from "@webforge/tools/scaffold/plan";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { applyEdits, main, planFor, scaffold } from "./scaffold.js";

// `pnpm scaffold` (2.20, B7). That what it writes passes `pnpm check` and draws in Storybook was
// checked by running every kind on the repository; these check what it writes, where, and that
// each edit still finds its place in the repository's files.

const REPO = join(import.meta.dirname, "../..");

// The repository's files each kind of scaffold reads and changes. Each test copies only those it
// needs: on a slow runner every file copied and then read for the first time costs time (#403).

/** The steps after the files are written, left out, or all working. */
const NO_STEPS = { format: false, helpIndex: false } as const;
const STEPS_WORK = { format: () => true, helpIndex: () => true };

/** An area's: the list of areas, the strings' index, and Help's contents and **?** topics. */
const AREA = [
  "apps/desktop/src/renderer/areas.ts",
  "packages/i18n/src/en.ts",
  "docs/help/README.md",
  "apps/desktop/src/renderer/help/help-links.json",
];

/** Commands': every command's id (#2002). */
const COMMANDS = ["apps/desktop/src/shared/command-ids.ts", "packages/i18n/src/en/help.ts"];

/** A panel's: an area's, and the editor's test that lists the panels. */
const PANEL = [...AREA, "apps/desktop/src/renderer/editor/Editor.test.tsx"];

/** The Site area there is, and the strings file it keeps its strings in. */
const SITE = ["apps/desktop/src/renderer/site/area.ts", "packages/i18n/src/en/panels.ts"];

/** The Layers area there is, which keeps its strings in the same file. */
const LAYERS = ["apps/desktop/src/renderer/layers/area.ts", "packages/i18n/src/en/panels.ts"];

/** A kind of field's. */
const FIELD_KIND = [
  "apps/desktop/src/renderer/editor/editing/edit-panel-fields.ts",
  "apps/desktop/src/renderer/fields/field-kinds.ts",
  "apps/desktop/src/renderer/media/field-kind-files.test.ts",
  "packages/editor-ui/src/components/form/form-engine.stories.tsx",
  "apps/desktop/src/renderer/fields/field-renderers.ts",
  "packages/site-components/src/schema.ts",
  "packages/site-components/src/define.ts",
  "packages/site-components/src/field-values.ts",
  "packages/engine/src/puck/config.tsx",
  "packages/engine/src/puck/config.test.tsx",
  "packages/editor-ui/src/components/edit/field-spec.ts",
  "packages/editor-ui/src/components/form/form-engine.tsx",
  "packages/editor-ui/src/components/form/use-form.ts",
];

/** An IPC domain's. */
const IPC_DOMAIN = [
  "apps/desktop/src/shared/ipc-contract.ts",
  "apps/desktop/src/shared/ipc-sessions.test.ts",
  "apps/desktop/src/renderer/testing/calls/call-table.test-helper.ts",
  "apps/desktop/src/shared/webforge-api.ts",
  "apps/desktop/src/preload/api.ts",
  "apps/desktop/src/main/app-features.ts",
];

/** An IPC domain whose calls don't read or change the open site. */
const APP = { site: false, reason: "the calendar's own settings, whichever site is open" } as const;

const temporary: string[] = [];

/** A folder with copies of `files` from the repository, and a folder for the English strings. */
function copyOfRepo(files: readonly string[]): string {
  const root = mkdtempSync(join(tmpdir(), "webforge-scaffold-"));
  temporary.push(root);
  mkdirSync(join(root, "packages/i18n/src/en"), { recursive: true });
  for (const path of files) cpSync(join(REPO, path), join(root, path));
  return root;
}

afterEach(() => {
  for (const root of temporary.splice(0)) rmSync(root, TEST_DIR_REMOVAL);
  process.exitCode = undefined;
  vi.restoreAllMocks();
});

const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");

describe("scaffold's names and folders", () => {
  it("refuses a name that isn't PascalCase, in its own words", () => {
    for (const bad of ["openingTimes", "Opening-Times", "Opening Times", ""]) {
      expect(() => planFor("area", bad), bad).toThrow(
        `"${bad}" isn't a name: use PascalCase, such as OpeningTimes`,
      );
    }
  });

  it("takes an area's folder, but not one every area builds on or a badly named one", () => {
    expect(folderProblem("opening-times")).toBeUndefined();
    expect(folderProblem("editor")).toMatch(/what every area builds on/);
    expect(folderProblem("public")).toMatch(/files served as they are/);
    expect(folderProblem("Opening")).toMatch(/isn't a renderer folder/);
    expect(folderProblem("opening--times")).toMatch(/isn't a renderer folder/);
  });
});

describe("scaffold's edits", () => {
  it("adds a panel to the editor test's list, sorted, or says it can't find it", () => {
    const test = '    ).toEqual(["add", "undoHistory"]);';

    expect(
      listEditorPanel(
        `.toSorted(),
${test}`,
        "notes",
      ),
    ).toContain('.toEqual(["add", "notes", "undoHistory"]);');
    expect(() => listEditorPanel("expect(ids).toEqual([]);", "notes")).toThrow(
      "editor's list of panels",
    );
  });

  it("registers an area's strings in en.ts: imported, in areas and in en", () => {
    const index = [
      'import { app } from "./en/app.js";',
      "",
      "export const areas = {",
      "  app,",
      "} as const;",
      "",
      "export const en = {",
      "  ...app,",
      "} as const;",
      "",
    ].join("\n");

    const text = registerStrings(index, "opening-times");

    expect(text).toContain('import { openingTimes } from "./en/openingTimes.js";');
    expect(text).toContain("  app,\n  openingTimes,\n} as const;");
    expect(text).toContain("  ...app,\n  ...openingTimes,\n} as const;");
  });
});

describe("scaffold's ? topics", () => {
  it("adds a topic last, as the table is written, and refuses one there already", () => {
    const table = '{\n  "export": { "page": "export" },\n  "publish": { "page": "publish" }\n}\n';

    expect(addHelpTopic(table, "bookings", "bookings")).toBe(
      '{\n  "export": { "page": "export" },\n  "publish": { "page": "publish" },\n  "bookings": { "page": "bookings" }\n}\n',
    );
    expect(addHelpTopic("{}\n", "bookings", "bookings")).toBe(
      '{\n  "bookings": { "page": "bookings" }\n}\n',
    );
    expect(() => addHelpTopic(table, "export", "export")).toThrow("there already");
  });
});

describe("scaffold on the repository's files", () => {
  // The first read of every strings file, which most plans check their keys against, is by far the
  // slowest part of these (#2929): on a computer with no time to spare, the first test to make it
  // ran out of time. It's made here, with a limit of its own, so none of theirs pays for it.
  beforeAll(() => {
    stringKeys(REPO);
  }, scaledTestTimeout(60_000));

  // Each edit finds its place in the files as they are now, without writing anything: a file
  // changed so a scaffold can't find its place fails here.
  const plans = {
    area: () => planFor("area", "Bookings", { root: REPO }),
    "window area": () => planFor("area", "Bookings", { root: REPO, scope: "window" }),
    panel: () => planFor("panel", "Bookings", { root: REPO, folder: "site" }),
    commands: () => planFor("commands", "ShowBookings", { root: REPO, folder: "bookings" }),
    "window commands": () =>
      planFor("commands", "JumpHome", { root: REPO, folder: "site", scope: "window" }),
    "field kind": () => planFor("field-kind", "Rating", { root: REPO }),
    "IPC domain": () => planFor("ipc-domain", "Calendar", { root: REPO, reach: APP }),
    "site's IPC domain": () =>
      planFor("ipc-domain", "Calendar", { root: REPO, reach: { site: true } }),
  };

  for (const [what, plan] of Object.entries(plans)) {
    it(`finds the places a ${what} goes`, () => {
      expect(Object.keys(applyEdits(plan(), REPO)).length).toBeGreaterThan(0);
    });
  }

  it("knows the strings' keys", () => {
    expect(stringKeys(REPO)).toContain("editor.undoHistory");
  });
});

describe("scaffold", () => {
  it("writes an area, its panel and commands, each listed, with their strings", () => {
    const root = copyOfRepo([...PANEL, ...COMMANDS]);

    const area = scaffold(planFor("area", "Bookings", { root }), root, NO_STEPS);
    const panel = scaffold(
      planFor("panel", "Bookings", { root, folder: "bookings" }),
      root,
      NO_STEPS,
    );
    const commands = scaffold(
      planFor("commands", "ShowBookings", { root, folder: "bookings" }),
      root,
      NO_STEPS,
    );

    expect(area.written).toEqual([
      "apps/desktop/src/renderer/bookings/area.ts",
      "apps/desktop/src/renderer/bookings/area.test.ts",
      "packages/i18n/src/en/bookings.ts",
      "docs/help/bookings.md",
    ]);
    expect(area.changed).toEqual([
      "apps/desktop/src/renderer/areas.ts",
      "packages/i18n/src/en.ts",
      "docs/help/README.md",
      "apps/desktop/src/renderer/help/help-links.json",
    ]);
    // Something people see has a help page, in Help's contents, and a ? topic (HP-4, #979); a
    // panel in the area shares its page, with a topic of its own.
    expect(read(root, "docs/help/bookings.md")).toMatch(
      /^---\nid: bookings\ntitle: Bookings\nsummary: .+\nrelated: \[\]\nupdated: \d{4}-\d\d-\d\d\n---\n/,
    );
    expect(read(root, "docs/help/README.md")).toContain(
      "- [Bookings](bookings.md): say what it's for\n\n## Writing a help page",
    );
    const topics = JSON.parse(read(root, "apps/desktop/src/renderer/help/help-links.json"));
    expect(topics).toMatchObject({
      bookings: { page: "bookings" },
      bookingsPanel: { page: "bookings" },
    });
    expect(panel.written).not.toContain("docs/help/bookings.md");
    const bookingsPanel = read(root, "apps/desktop/src/renderer/bookings/BookingsPanel.tsx");
    expect(bookingsPanel).toContain('<HelpButton topic="bookingsPanel" />');
    // Through the help area's index, as dependency-cruiser has another area reach it.
    expect(bookingsPanel).toContain('import { HelpButton } from "../help/index.js";');
    expect(panel.written).toContain(
      "apps/desktop/src/renderer/bookings/register-bookings-panel.stories.tsx",
    );
    expect(commands.written).toContain(
      "apps/desktop/src/renderer/bookings/show-bookings-commands.ts",
    );
    // Help › Diagnostics… names a command of the new area by the area (#2382).
    expect(read(root, "packages/i18n/src/en/help.ts")).toMatch(
      /"diagnostics\.name\.commandArea\.add": "An Add command",\n {2}"diagnostics\.name\.commandArea\.bookings": "A Bookings command",\n/,
    );
    const areaFile = read(root, "apps/desktop/src/renderer/bookings/area.ts");
    expect(areaFile).toContain(
      'import { registerBookingsPanel } from "./register-bookings-panel.js";',
    );
    expect(areaFile).toContain("export const showBookingsCommandsArea: Area<EditorContext> = {");
    // An editor area shares state through services too (#2006).
    expect(areaFile).toContain("`provides` and `uses` (editor/window-services.ts)");
    const list = read(root, "apps/desktop/src/renderer/areas.ts");
    expect(list).toContain(
      'import { bookingsArea, bookingsPanelArea, showBookingsCommandsArea } from "./bookings/area.js";',
    );
    expect(list).toMatch(
      /headerToolbarArea,\n[\s\S]*bookingsArea,\n {2}bookingsPanelArea,\n {2}showBookingsCommandsArea,\n\];/,
    );
    const strings = read(root, "packages/i18n/src/en/bookings.ts");
    expect(strings).toContain('"bookings.panelTitle": "Bookings",');
    // The site's name in T7's quotes, as ui-strings checks (#2378).
    expect(strings).toContain('"bookings.panelEmpty": "Nothing in “{site}” to show here yet.",');
    expect(strings).toContain('"command.showBookings": "Show bookings",');
    expect(read(root, "apps/desktop/src/renderer/bookings/show-bookings-commands.ts")).toContain(
      "id: COMMAND_IDS.showBookings,",
    );
    // Its id is a constant (#2002), which the usage summary counts, as every command (BD-1).
    expect(read(root, "apps/desktop/src/shared/command-ids.ts")).toContain(
      'showBookings: "bookings.showBookings",',
    );
    expect(commands.written).not.toContain("apps/desktop/src/shared/usage.ts");
    expect(area.formatted).toBe(false);
  });

  it("names a new area's commands in Help › Diagnostics… once, as An … before a vowel (#2382)", () => {
    const root = copyOfRepo([...AREA, ...COMMANDS]);

    const first = scaffold(
      planFor("commands", "OpenOrders", { root, folder: "orders" }),
      root,
      NO_STEPS,
    );
    const second = scaffold(
      planFor("commands", "CloseOrders", { root, folder: "orders" }),
      root,
      NO_STEPS,
    );

    const strings = read(root, "packages/i18n/src/en/help.ts");
    expect(
      strings.match(/"diagnostics\.name\.commandArea\.orders": "An Orders command",\n/g),
    ).toHaveLength(1);
    expect(second.changed).not.toContain("packages/i18n/src/en/help.ts");
    // Its "An" goes by the letter, so the scaffold asks for the name to be read, once.
    expect(first.next.join(" ")).toContain('reads right: "An Orders command".');
    expect(second.next.join(" ")).not.toContain("Diagnostics");
  });

  it("adds the window's commands to an area there is, with its strings", () => {
    const root = copyOfRepo([...AREA, ...SITE, ...COMMANDS]);

    const result = scaffold(
      planFor("commands", "JumpHome", { root, folder: "site", scope: "window" }),
      root,
      NO_STEPS,
    );

    expect(result.changed).toEqual(
      expect.arrayContaining([
        "apps/desktop/src/renderer/site/area.ts",
        "apps/desktop/src/renderer/areas.ts",
        "packages/i18n/src/en/panels.ts",
      ]),
    );
    expect(read(root, "apps/desktop/src/renderer/site/area.ts")).toContain(
      "export const jumpHomeCommandsArea: Area<WindowContext> = {",
    );
    // A window area shares state through services (#984).
    expect(read(root, "apps/desktop/src/renderer/site/area.ts")).toContain(
      "`provides` and `uses` (editor/window-services.ts)",
    );
    expect(read(root, "apps/desktop/src/renderer/areas.ts")).toMatch(
      /WINDOW_AREAS[\s\S]*jumpHomeCommandsArea,\n\];/,
    );
    // The Site panel's strings are in panels.ts, so its commands' are too.
    expect(read(root, "packages/i18n/src/en/panels.ts")).toContain(
      '"command.jumpHome": "Jump home",',
    );
    // Diagnostics names the Site area's commands already: nothing more (#2382).
    expect(result.changed).not.toContain("packages/i18n/src/en/help.ts");
  });

  it("puts an area's strings where the area keeps them, never in a file beside them", () => {
    const root = copyOfRepo([...PANEL, ...LAYERS]);

    const result = scaffold(
      planFor("panel", "Outline", { root, folder: "layers" }),
      root,
      NO_STEPS,
    );

    expect(result.changed).toContain("packages/i18n/src/en/panels.ts");
    expect(result.written).not.toContain("packages/i18n/src/en/layers.ts");
    expect(existsSync(join(root, "packages/i18n/src/en/layers.ts"))).toBe(false);
    expect(read(root, "packages/i18n/src/en/panels.ts")).toContain(
      '"outline.panelTitle": "Outline",',
    );
  });

  it("writes a kind of field in all nine places", () => {
    const root = copyOfRepo(FIELD_KIND);

    const result = scaffold(planFor("field-kind", "Rating", { root }), root, NO_STEPS);

    expect(result.written).toContain(
      "apps/desktop/src/renderer/fields/rating/RatingField.stories.tsx",
    );
    expect(result.changed).toHaveLength(13);
    // The form engine's story has a field of every kind, which it type-checks (#979).
    expect(read(root, "packages/editor-ui/src/components/form/form-engine.stories.tsx")).toContain(
      '  rating: { kind: "rating", name: "rating", label: "Rating" },\n} satisfies',
    );
    expect(read(root, "packages/site-components/src/schema.ts")).toContain(
      '| { readonly kind: "rating"; readonly label: string }',
    );
    // What it may hold: a string, until it's something else (#667).
    expect(read(root, "packages/site-components/src/field-values.ts")).toContain(
      '        | "rating"\n        | "code";',
    );
    expect(read(root, "packages/site-components/src/field-values.ts")).toContain(
      '      case "rating":\n        return z.string().max(MAX_TEXT_LENGTH);\n      case "richtext":',
    );
    expect(read(root, "apps/desktop/src/renderer/editor/editing/edit-panel-fields.ts")).toContain(
      '    case "rating":\n      return { kind: "rating", label };',
    );
    expect(read(root, "apps/desktop/src/renderer/fields/field-kinds.ts")).toContain(
      'rating: { editPanel: "rating", story: "Edit/Fields/Rating" },',
    );
    // A string holds no file, which the every-kind files test needs said (#979).
    expect(read(root, "apps/desktop/src/renderer/media/field-kind-files.test.ts")).toContain(
      "  rating: null,\n} as const satisfies",
    );
    expect(read(root, "apps/desktop/src/renderer/fields/field-renderers.ts")).toContain(
      "    rating: ratingField(),",
    );
    expect(read(root, "packages/editor-ui/src/components/edit/field-spec.ts")).toContain(
      "  readonly rating: Nothing;\n};",
    );
    // Typed into, and can be left empty, as a text box is: every kind says which (#2376).
    expect(read(root, "packages/editor-ui/src/components/form/form-engine.tsx")).toMatch(
      /const TYPED: [^=]+= \{[^}]*\n {2}rating: true,\n\};/,
    );
    expect(read(root, "packages/editor-ui/src/components/form/use-form.ts")).toMatch(
      /const EMPTIABLE: [^=]+= \{[^}]*\n {2}rating: true,\n\};/,
    );
  });

  it("writes an IPC domain from the contract to main's handler", () => {
    const root = copyOfRepo(IPC_DOMAIN);

    const result = scaffold(
      planFor("ipc-domain", "Calendar", { root, reach: APP }),
      root,
      NO_STEPS,
    );

    expect(result.written).toEqual([
      "apps/desktop/src/shared/ipc/calendar.ts",
      "apps/desktop/src/shared/ipc/calendar.test.ts",
      "apps/desktop/src/renderer/testing/calls/rows/calendar.test-helper.ts",
      "apps/desktop/src/main/calendar/calendar-ipc.ts",
      "apps/desktop/src/main/calendar/calendar-ipc.test.ts",
    ]);
    expect(read(root, "apps/desktop/src/shared/ipc-contract.ts")).toContain(
      "calendar: calendarChannels,",
    );
    expect(read(root, "apps/desktop/src/shared/webforge-api.ts")).toContain(
      "  readonly calendar: CalendarApi;\n}",
    );
    expect(read(root, "apps/desktop/src/preload/api.ts")).toContain(
      "    calendar: callsOf(callEntry, calendarChannels),",
    );
    // Last in the app's features (#985), which live apart from app.ts (#2365).
    const features = read(root, "apps/desktop/src/main/app-features.ts");
    expect(features).toContain('  "calendar",\n] as const;');
    expect(features).toContain("    calendar: calendarFeature(),\n  };");
    // A new domain's handlers are a folder of their own in main (#2005).
    expect(features).toContain('import { calendarFeature } from "./calendar/calendar-ipc.js";');
    const handlers = read(root, "apps/desktop/src/main/calendar/calendar-ipc.ts");
    expect(handlers).toContain("export function calendarFeature(): AppFeature {");
    // One feature, never a register function beside it (#2003).
    expect(handlers).not.toMatch(/export function register\w*Handlers/);
    // One definition per call (#1987): the domain's record registered whole, never a call by name.
    expect(handlers).toContain("registerDomain(ipc, isTrustedSender, calendarChannels, {");
    expect(handlers).not.toContain("registerIpcHandler");
    expect(read(root, "apps/desktop/src/shared/ipc/calendar.ts")).not.toContain(
      "interface CalendarApi",
    );
    // Main's handler test calls through fakeIpc(), never a fake ipcMain of its own (#1981).
    const handlerTest = read(root, "apps/desktop/src/main/calendar/calendar-ipc.test.ts");
    expect(handlerTest).toContain("calendarFeature().register?.(fake.ipc, trustedSender);");
    expect(handlerTest).toContain("invoke(calendarChannels.status)");
    expect(handlerTest).not.toContain("ipcContract");
    // Its contract test, so the guard of every record's checks covers it (anti-pattern 32).
    expect(read(root, "apps/desktop/src/shared/ipc/calendar.test.ts")).toContain(
      'describeChannels("calendar", calendarChannels);',
    );
    expect(handlerTest).not.toContain("handle:");
    // Listed with why it needn't name the open site, as every channel is (#979).
    expect(read(root, "apps/desktop/src/shared/ipc-sessions.test.ts")).toContain(
      `  "calendar:status": "the calendar's own settings, whichever site is open",\n};`,
    );
    // A row in the calls check, which a new call doesn't compile without (#3100).
    expect(
      read(root, "apps/desktop/src/renderer/testing/calls/call-table.test-helper.ts"),
    ).toContain("  calendar: calendarRows,\n};");
    const rows = read(root, "apps/desktop/src/renderer/testing/calls/rows/calendar.test-helper.ts");
    expect(rows).toContain(
      "export const calendarRows: RowsOf<typeof ipcDomains.calendar> = {\n" +
        '  status: { notUsed: "Written by the scaffold: nothing makes it yet" },\n};',
    );
  });

  it("writes a site's IPC domain, whose calls name the opening and refuse a replaced one", () => {
    const root = copyOfRepo(IPC_DOMAIN);

    scaffold(planFor("ipc-domain", "Calendar", { root, reach: { site: true } }), root, NO_STEPS);

    const contract = read(root, "apps/desktop/src/shared/ipc/calendar.ts");
    expect(contract).toContain("request: z.tuple([sessionIdSchema]),");
    expect(contract).toContain("export type CalendarApi = ApiOf<typeof calendarChannels>;");
    const handlers = read(root, "apps/desktop/src/main/calendar/calendar-ipc.ts");
    expect(handlers).toContain("if (!deps.isOpen(session)) throw");
    // Its deps named, and one feature that takes them, never a register function (#2003).
    expect(handlers).toContain("export type CalendarDeps = {");
    expect(handlers).toContain("export function calendarFeature(deps: CalendarDeps): AppFeature {");
    expect(handlers).not.toMatch(/export function register\w*Handlers/);
    expect(read(root, "apps/desktop/src/main/calendar/calendar-ipc.test.ts")).toContain(
      "refuses a site a hand-off has replaced",
    );
    expect(read(root, "apps/desktop/src/main/app-features.ts")).toContain(
      "    calendar: calendarFeature({ isOpen: (session) => projectSession.staleReason(session) === undefined }),\n  };",
    );
    expect(read(root, "apps/desktop/src/shared/ipc-sessions.test.ts")).toContain(
      '  "calendar:status",\n] as const;',
    );
  });

  it("brings the help index up to date after a plan that touches help, and only then (#3004)", () => {
    const root = copyOfRepo([...AREA, ...FIELD_KIND]);
    const steps = { format: () => true, helpIndex: vi.fn(() => false) };

    // Run once the page is there to be read.
    steps.helpIndex.mockImplementationOnce(() => existsSync(join(root, "docs/help/bookings.md")));
    expect(scaffold(planFor("area", "Bookings", { root }), root, steps).helpIndexed).toBe(true);
    expect(steps.helpIndex).toHaveBeenCalledExactlyOnceWith(root);

    expect(scaffold(planFor("field-kind", "Rating", { root }), root, steps).helpIndexed).toBe(true);
    expect(steps.helpIndex).toHaveBeenCalledTimes(1);
  });

  it("says to run pnpm help-index when that failed", () => {
    const root = copyOfRepo(AREA);
    const said = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    main(["area", "Bookings"], { root, steps: { ...STEPS_WORK, helpIndex: () => false } });

    expect(said).toHaveBeenCalledWith("the help index failed: run pnpm help-index\n");
    expect(process.exitCode).toBe(1);
  });

  it("formats what it wrote and changed, and says whether that worked", () => {
    const root = copyOfRepo(AREA);
    const format = vi.fn(() => true);

    const result = scaffold(planFor("area", "Bookings", { root }), root, { ...NO_STEPS, format });

    expect(result.formatted).toBe(true);
    expect(format).toHaveBeenCalledWith(
      expect.arrayContaining(["apps/desktop/src/renderer/areas.ts"]),
      root,
    );
  });

  it("refuses what is there already, writing nothing", () => {
    const root = copyOfRepo(AREA);
    const plan = planFor("area", "Bookings", { root });
    scaffold(plan, root, NO_STEPS);

    expect(() => scaffold(plan, root, NO_STEPS)).toThrow(/exists already/);
  });

  it("writes nothing when a file can't take what it adds", () => {
    const root = copyOfRepo(AREA);
    const list = join(root, "apps/desktop/src/renderer/areas.ts");
    writeFileSync(list, "export const SOMETHING_ELSE = [];\n");

    expect(() => scaffold(planFor("area", "Bookings", { root }), root, NO_STEPS)).toThrow(
      /areas\.ts: can't find "export const EDITOR_AREAS"/,
    );
    expect(existsSync(join(root, "apps/desktop/src/renderer/bookings"))).toBe(false);
    expect(existsSync(dirname(list))).toBe(true);
  });
});

describe("scaffold's refusals", () => {
  it("refuses a name it can't use, or that something has already", () => {
    expect(() => planFor("area", "bookings", { root: REPO })).toThrow(/isn't a name/);
    expect(() => planFor("area", "Site", { root: REPO })).toThrow(/renderer\/site exists already/);
    expect(() => planFor("field-kind", "Icon", { root: REPO })).toThrow(
      /has a "icon" kind already/,
    );
    expect(() => planFor("ipc-domain", "SpellCheck", { root: REPO, reach: APP })).toThrow(
      /one word/,
    );
    expect(() => planFor("ipc-domain", "Clipboard", { root: REPO, reach: APP })).toThrow(
      /exists already/,
    );
    // A folder of main's with no contract of its own keeps its name: the handlers would go in it.
    expect(() => planFor("ipc-domain", "Mcpb", { root: REPO, reach: APP })).toThrow(
      /src\/main\/mcpb exists already/,
    );
    // A feature with no contract of its own keeps its name too: the features are keyed by it.
    for (const taken of ["Preferences", "Backups"]) {
      expect(() => planFor("ipc-domain", taken, { root: REPO, reach: APP }), taken).toThrow(
        /APP_FEATURE_ORDER has \w+ already/,
      );
    }
    // Every channel says whether it reads or changes the open site (R6, #979).
    for (const reach of [undefined, { site: false, reason: " " } as const]) {
      expect(() =>
        planFor("ipc-domain", "Calendar", { root: REPO, ...(reach && { reach }) }),
      ).toThrow(/--site, or --app/);
    }
  });

  it("refuses an area whose strings file it doesn't know, rather than starting another", () => {
    expect(() => planFor("panel", "Timings", { root: REPO, folder: "perf" })).toThrow(
      /renderer\/perf keeps its strings in a file the scaffold doesn't know: add it to STRINGS_FILES/,
    );
  });

  it("knows where every area that has strings keeps them", () => {
    const renderer = join(REPO, "apps/desktop/src/renderer");
    // Every area (not what every area builds on, nor a folder such as node_modules), but those with
    // no strings of their own.
    const areas = readdirSync(renderer, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .filter((name) => folderProblem(name) === undefined && !["fields", "perf"].includes(name));
    const fileOf = (area: string) =>
      `packages/i18n/src/en/${STRINGS_FILES[area] ?? area.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())}.ts`;

    const unknown = areas.filter((area) => !existsSync(join(REPO, fileOf(area))));

    expect(unknown).toEqual([]);
    expect(areas).toContain("layers");
  });

  it("puts a panel or commands in an area's folder only", () => {
    expect(() => planFor("commands", "Show", { root: REPO, folder: "shell" })).toThrow(
      /what every area builds on/,
    );
    expect(() => planFor("panel", "Editor", { root: REPO })).toThrow(/what every area builds on/);
  });

  it("refuses commands whose id or name COMMAND_IDS has already (#2002)", () => {
    // `site.open` is Open Site…'s: a new command can't take it.
    expect(() => planFor("commands", "Open", { root: REPO, folder: "site" })).toThrow(
      /has the id site\.open already/,
    );
    expect(() =>
      planFor("commands", "StylesheetTarget", { root: REPO, folder: "bookings" }),
    ).toThrow(/has stylesheetTarget already/);
  });

  it("puts a panel in the name's own folder when no area is given (#322's pnpm scaffold panel Notes)", () => {
    const root = copyOfRepo(PANEL);

    const result = scaffold(planFor("panel", "Notes", { root }), root, NO_STEPS);

    expect(result.written).toEqual(
      expect.arrayContaining([
        "apps/desktop/src/renderer/notes/NotesPanel.tsx",
        "apps/desktop/src/renderer/notes/register-notes-panel.stories.tsx",
        "apps/desktop/src/renderer/notes/area.ts",
        "packages/i18n/src/en/notes.ts",
      ]),
    );
    expect(read(root, "apps/desktop/src/renderer/areas.ts")).toContain("notesPanelArea,");
    // The editor's test expects it among its panels.
    expect(read(root, "apps/desktop/src/renderer/editor/Editor.test.tsx")).toContain(
      '.toEqual(["add", "edit", "media", "notes", "undoHistory"]);',
    );
  });

  it("gives a panel its area's help page, whatever the panel is called (#1047's review)", () => {
    const root = copyOfRepo(PANEL);
    scaffold(planFor("area", "Bookings", { root }), root, NO_STEPS);

    const notes = scaffold(planFor("panel", "Notes", { root, folder: "bookings" }), root, NO_STEPS);

    expect(notes.written.filter((path) => path.startsWith("docs/"))).toEqual([]);
    expect(JSON.parse(read(root, "apps/desktop/src/renderer/help/help-links.json"))).toMatchObject({
      notesPanel: { page: "bookings" },
    });
  });

  it("refuses strings the app has already", () => {
    const root = copyOfRepo(PANEL);
    scaffold(planFor("panel", "Bookings", { root, folder: "bookings" }), root, NO_STEPS);

    expect(() => planFor("panel", "Bookings", { root, folder: "other" })).toThrow(
      /The strings have bookings\.panelTitle, bookings\.panelEmpty already/,
    );
  });
});

describe("pnpm scaffold", () => {
  it("says how to use it when asked for something it doesn't make", () => {
    const errors = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    main(["widget", "Bookings"]);
    main(["panel"]);
    main(["panel", "--area", "bookings"]);

    expect(errors).toHaveBeenCalledTimes(3);
    expect(String(errors.mock.calls[0]?.[0])).toContain("pnpm scaffold area <Name> [--window]");
    expect(process.exitCode).toBe(1);
  });

  it("takes whether an IPC domain's calls are the open site's: --site, or --app and why", () => {
    const root = copyOfRepo(IPC_DOMAIN);
    const errors = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const sessions = () => read(root, "apps/desktop/src/shared/ipc-sessions.test.ts");

    main(["ipc-domain", "Calendar"], { root, steps: NO_STEPS });
    main(["ipc-domain", "Calendar", "--app", "the calendar's own"], { root, steps: NO_STEPS });
    main(["ipc-domain", "Diary", "--site"], { root, steps: NO_STEPS });

    expect(String(errors.mock.calls[0]?.[0])).toContain("--site, or --app");
    expect(sessions()).toContain(`"calendar:status": "the calendar's own",`);
    expect(sessions()).toContain('"diary:status",\n] as const;');
  });

  it("lists what it wrote and changed, and what to do next", () => {
    const root = copyOfRepo(PANEL);
    const output = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    main(["panel", "Bookings", "--area", "bookings", "--window"], { root, steps: STEPS_WORK });

    const printed = output.mock.calls.map(([text]) => String(text)).join("");
    expect(printed).toContain("wrote apps/desktop/src/renderer/bookings/BookingsPanel.tsx");
    expect(printed).toContain("changed apps/desktop/src/renderer/areas.ts");
    expect(printed).toContain("Then pnpm check:quick.");
    expect(read(root, "apps/desktop/src/renderer/bookings/area.ts")).toContain(
      "Area<WindowContext>",
    );
    expect(process.exitCode).toBeUndefined();
  });

  it("says when it can't, or couldn't format what it wrote", () => {
    const root = copyOfRepo([...AREA, ...SITE]);
    const errors = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    main(["area", "Site"], { root, steps: NO_STEPS });
    main(["area", "Bookings"], { root, steps: NO_STEPS });

    const printed = errors.mock.calls.map(([text]) => String(text)).join("");
    expect(printed).toContain("renderer/site exists already");
    expect(printed).toContain("formatting failed: run pnpm format");
    expect(process.exitCode).toBe(1);
  });
});
