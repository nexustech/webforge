import { z } from "zod";
import type { ApiOf } from "../ipc-api.js";
import { updateChannelSchema } from "../update-channel.js";
import { REPORT_TEXT_MAX } from "./app.js";

/** At most this many panel groups, and panels per group, are remembered. */
const MAX_LAYOUT_ENTRIES = 32;

const fewEntries = (record: Record<string, unknown>) =>
  Object.keys(record).length <= MAX_LAYOUT_ENTRIES;

/** A panel group's sizes: panel id → percentage of the group (react-resizable-panels' layout). */
const panelGroupLayoutSchema = z
  .record(z.string().min(1).max(64), z.number().min(0).max(100))
  .refine(fewEntries);

/** The main window's size and place when it isn't maximised, in screen pixels. */
const windowBoundsSchema = z.strictObject({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().min(1).max(100_000),
  height: z.number().int().min(1).max(100_000),
});

/** How the person left the main window: maximised or not, and its size when it isn't. */
const windowStateSchema = z.strictObject({
  maximized: z.boolean(),
  bounds: windowBoundsSchema,
});

/** The canvas's narrowest and widest device: what a custom device may be, in CSS pixels. */
export const DEVICE_SIZE = { min: 320, max: 2560 } as const;

/** At most this many custom devices are kept. */
export const MAX_DEVICES = 20;

/** A device the person added for the canvas (*Add device…*, F-ED-25): its name and size. */
/** The longest name a device of the person's own can have (F-ED-25). */
export const DEVICE_NAME_MAX = 40;

export const deviceSchema = z.strictObject({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(DEVICE_NAME_MAX),
  width: z.number().int().min(DEVICE_SIZE.min).max(DEVICE_SIZE.max),
  height: z.number().int().min(DEVICE_SIZE.min).max(DEVICE_SIZE.max),
});

/** A device the person added for the canvas. */
export type CustomDevice = z.infer<typeof deviceSchema>;

/** A device as the person describes it in *Add device…*, before it has an id (2.21). */
export const newDeviceSchema = deviceSchema.omit({ id: true });

/**
 * How the canvas shows the page (F-ED-25, UX-7): the View menu's options, and the person's own
 * devices. View state, never an undo step (U6).
 */
const canvasPreferencesSchema = z.strictObject({
  /** Outlines around elements as the pointer passes over them. */
  showOutlines: z.boolean(),
  /** An element's margins and padding as the pointer passes over it. */
  spacingOnHover: z.boolean(),
  /** Each element's name above it. */
  elementNames: z.boolean(),
  /** Room below the page's last section, to drop into. */
  extraBottomSpace: z.boolean(),
  devices: z.array(deviceSchema).max(MAX_DEVICES),
});

/** How the canvas shows the page. */
export type CanvasPreferences = z.infer<typeof canvasPreferencesSchema>;

/** At most this many favourites, and recently used items, are kept. */
export const MAX_FAVOURITES = 30;
export const MAX_RECENT = 6;

/** An Add panel item: a component type ("Hero") or a shared section's id. */
const addItemKeySchema = z.string().min(1).max(64);

/** The Add panel's favourites and recently used items (F-ED-26, UX-10), per user. */
const addPreferencesSchema = z.strictObject({
  favourites: z.array(addItemKeySchema).max(MAX_FAVOURITES),
  /** Newest first. */
  recent: z.array(addItemKeySchema).max(MAX_RECENT),
});

/** The Add panel's favourites and recently used items. */
export type AddPreferences = z.infer<typeof addPreferencesSchema>;

/** The most component types whose closed option groups are remembered. */
const MAX_CLOSED_GROUP_TYPES = 200;

/**
 * The Edit panel's option groups the person closed (UX-13), by component type, each as `tab:id`
 * ("style:spacing"), so they're kept in any language: UI state, never in the document nor an undo
 * step. Every group is open until closed.
 */
const editPanelPreferencesSchema = z.strictObject({
  closedGroups: z
    .record(z.string().min(1).max(64), z.array(z.string().min(1).max(64)).max(20))
    .refine((byType) => Object.keys(byType).length <= MAX_CLOSED_GROUP_TYPES),
});

/** The Edit panel's remembered option groups. */
export type EditPanelPreferences = z.infer<typeof editPanelPreferencesSchema>;

/** At most this many first-time tips are remembered as seen. */
const MAX_TIPS_SEEN = 50;

/**
 * Where the person is with the tour and the first-time tips (OB-6, 5.4a): theirs, on this computer,
 * whatever site is open; never in a site or its undo history.
 * - `tour`: `new` until a site is made with the quick start, which makes it `offer`: the editor
 *   then offers the tour once (OB-1). Shown, it's `skipped` (also *Not now*, *Skip tour*, or the window
 *   closing first), or `done` once taken.
 * - `tipsSeen`: the tips shown once each (OB-4), by id.
 * - `showTips`: Settings › Interface › *Show tips* (OB-5).
 */
const onboardingPreferencesSchema = z.strictObject({
  tour: z.enum(["new", "offer", "skipped", "done"]),
  tipsSeen: z.array(z.string().min(1).max(64)).max(MAX_TIPS_SEEN),
  showTips: z.boolean(),
});

/** Where the person is with the tour and the first-time tips. */
export type OnboardingPreferences = z.infer<typeof onboardingPreferencesSchema>;

/** The fewest and the most automatic versions a site may keep (P3). */
export const VERSIONS_KEPT_MIN = 5;
export const VERSIONS_KEPT_MAX = 100;

/**
 * The interface zoom's levels (Ctrl/Cmd + Alt + =, − and 0): the whole window's scale, the editor's
 * and Help's, never the site's own. Small steps near 100%, as browsers and VS Code zoom. Even at
 * 150% the smallest window is 960 × 600 of the editor's own pixels: main grows it to fit
 * (`zoomedMinimumSize`).
 */
export const INTERFACE_ZOOM_LEVELS: readonly number[] = [0.8, 0.9, 1, 1.1, 1.25, 1.5];

/** The interface zoom's level after `current`, one step `direction`; `current` at a limit stays. */
export function interfaceZoomStep(current: number, direction: "in" | "out"): number {
  const levels = INTERFACE_ZOOM_LEVELS;
  const next =
    direction === "in"
      ? levels.find((level) => level > current + 1e-6)
      : levels.findLast((level) => level < current - 1e-6);
  return next ?? current;
}

/**
 * One person's editor preferences (per user, not per site; T2). Stored by main in
 * `<userData>/preferences.json`.
 */
export const preferencesSchema = z.strictObject({
  /**
   * The editor's look (UI1): dark, light, or the computer's (#1169), which it follows as the
   * computer's setting changes. Not a site's theme.
   */
  theme: z.enum(["system", "dark", "light"]),
  /**
   * Simple hides the Edit panel's Advanced tab, Custom Code and the other Advanced-only parts (T2,
   * 1.10). Layers shows in both (ADR 0011).
   */
  editorLevel: z.enum(["simple", "advanced"]),
  /** Remembered panel sizes, by panel group id. Empty means the default layout. */
  panelLayout: z.record(z.string().min(1).max(64), panelGroupLayoutSchema).refine(fewEntries),
  /** The main window as the person last left it; null until then (it opens maximised, ADR 0008). */
  window: windowStateSchema.nullable(),
  canvas: canvasPreferencesSchema,
  add: addPreferencesSchema,
  editPanel: editPanelPreferencesSchema,
  /**
   * How many of the versions Webforge saves itself each site keeps (P3, 4.6): older ones are
   * deleted as a new one is saved. The person's own versions are never deleted.
   */
  versionsKept: z.int().min(VERSIONS_KEPT_MIN).max(VERSIONS_KEPT_MAX),
  onboarding: onboardingPreferencesSchema,
  /**
   * The whole interface's zoom (View › Zoom In Interface): a scale for Electron's zoom factor, one
   * of {@link INTERFACE_ZOOM_LEVELS}. View state, never an undo step (U6).
   */
  interfaceZoom: z
    .number()
    .refine((zoom) => INTERFACE_ZOOM_LEVELS.includes(zoom), "Not an interface zoom level"),
  /**
   * The update channel the person chose in Settings › App › Updates (5.2). Unset until they
   * choose: the default then follows the app's version (`updateChannelFor`).
   */
  updateChannel: updateChannelSchema.optional(),
  /**
   * Help › Report a Problem's message, kept until the person sends or clears it (OL-10), so it
   * survives the dialog closing and the app restarting. Their own words, never the site's.
   */
  reportDraft: z.string().max(REPORT_TEXT_MAX),
  /**
   * Settings › Interface › *Ask before changes that reach beyond this page* (D7, #2543): on, the
   * questions D7 asks before a change Undo reverses are asked; off, each such change is made at once
   * with a notice that offers Undo. Never the questions for what Undo can't bring back, nor an AI
   * app's (UA-2, S18). The person's own, whatever site is open.
   */
  askFirst: z.boolean(),
});

/** One person's editor preferences. */
export type Preferences = z.infer<typeof preferencesSchema>;

/**
 * Preferences for someone who hasn't changed any: the editor follows the computer's light or dark
 * setting (#1169). An install that chose Dark or Light keeps it, as the file holds the choice.
 */
export const DEFAULT_PREFERENCES: Preferences = {
  theme: "system",
  editorLevel: "simple",
  panelLayout: {},
  window: null,
  canvas: {
    showOutlines: true,
    spacingOnHover: false,
    elementNames: false,
    extraBottomSpace: false,
    devices: [],
  },
  add: { favourites: [], recent: [] },
  editPanel: { closedGroups: {} },
  versionsKept: 20,
  onboarding: { tour: "new", tipsSeen: [], showTips: true },
  interfaceZoom: 1,
  reportDraft: "",
  askFirst: true,
};

/** A change to some preferences; the rest stay as they are. */
const preferencesChangeSchema = preferencesSchema.partial();

/** A change to some preferences. */
export type PreferencesChange = z.infer<typeof preferencesChangeSchema>;

/** `preferences` with `change` applied; fields the change leaves out (or undefined) stay. */
export function applyPreferencesChange(
  preferences: Preferences,
  change: PreferencesChange,
): Preferences {
  const updateChannel = change.updateChannel ?? preferences.updateChannel;
  return {
    theme: change.theme ?? preferences.theme,
    editorLevel: change.editorLevel ?? preferences.editorLevel,
    panelLayout: change.panelLayout ?? preferences.panelLayout,
    window: change.window === undefined ? preferences.window : change.window,
    canvas: change.canvas ?? preferences.canvas,
    add: change.add ?? preferences.add,
    editPanel: change.editPanel ?? preferences.editPanel,
    versionsKept: change.versionsKept ?? preferences.versionsKept,
    onboarding: change.onboarding ?? preferences.onboarding,
    interfaceZoom: change.interfaceZoom ?? preferences.interfaceZoom,
    reportDraft: change.reportDraft ?? preferences.reportDraft,
    askFirst: change.askFirst ?? preferences.askFirst,
    ...(updateChannel === undefined ? {} : { updateChannel }),
  };
}

/** IPC channels of the `prefs` domain (`prefs:*`). */
export const prefsChannels = {
  /** The current preferences: the defaults until the person changes something. */
  get: {
    channel: "prefs:get",
    request: z.tuple([]),
    response: preferencesSchema,
  },
  /** Changes some preferences, saves them and returns them all. */
  set: {
    channel: "prefs:set",
    request: z.tuple([preferencesChangeSchema]),
    response: preferencesSchema,
  },
} as const;

/** `window.webforge.prefs`. One method for each of its calls (#1987). */
export type PrefsApi = ApiOf<typeof prefsChannels>;
