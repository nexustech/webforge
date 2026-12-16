import type { FormSpec, ListItem } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { z } from "zod";
import {
  type CustomDevice,
  DEVICE_NAME_MAX,
  DEVICE_SIZE,
  deviceSchema,
  INTERFACE_ZOOM_LEVELS,
  MAX_DEVICES,
  type Preferences,
} from "../../shared/ipc/prefs.js";
import {
  type UpdateChannel,
  updateChannelFor,
  updateChannelSchema,
} from "../../shared/update-channel.js";
import type { PreferencesStore } from "../shell/preferences-store.js";
import "../shell/form-messages.js";
import { disposers } from "../editor/disposers.js";
import { type SettingsRegistry, settingsPart } from "../editor/settings-registry.js";

type InterfaceValues = {
  readonly theme: Preferences["theme"];
  readonly editorLevel: Preferences["editorLevel"];
  /** The interface zoom as its option's value: "1.1" for 110%. */
  readonly textSize: string;
  readonly askFirst: boolean;
  readonly showTips: boolean;
  readonly showAgain: boolean;
};

const interfaceSchema = z.strictObject({
  theme: z.enum(["system", "dark", "light"]),
  editorLevel: z.enum(["simple", "advanced"]),
  textSize: z
    .string()
    .transform(Number)
    .refine((zoom) => INTERFACE_ZOOM_LEVELS.includes(zoom)),
  askFirst: z.boolean(),
  showTips: z.boolean(),
  showAgain: z.boolean(),
});

/** Text size's choices (#1015): the interface zoom's levels, 100% named as the standard size. */
const textSizeOptions = () =>
  INTERFACE_ZOOM_LEVELS.map((zoom) => {
    const percent = Math.round(zoom * 100);
    return {
      label:
        zoom === 1
          ? t("settings.interface.textSizeStandard", { percent })
          : t("settings.interface.textSizeLevel", { percent }),
      value: String(zoom),
    };
  });

/**
 * Interface (LF-12): the editor's theme (the computer's by default, #1169) and its level, which the View menu switches too; its text
 * size, the interface zoom of View › Zoom In Interface (#1015); and the first-time tips, with the
 * tour and tips shown again from the start (OB-5).
 */
const INTERFACE: FormSpec<InterfaceValues, z.infer<typeof interfaceSchema>> = {
  fields: () => [
    {
      kind: "select",
      name: "theme",
      label: t("settings.interface.appearance"),
      // Following the computer's light or dark setting first: the default (#1169).
      options: [
        { label: t("settings.interface.system"), value: "system" },
        { label: t("settings.interface.dark"), value: "dark" },
        { label: t("settings.interface.light"), value: "light" },
      ],
      width: "md",
    },
    {
      kind: "select",
      name: "editorLevel",
      label: t("settings.interface.level"),
      help: t("settings.interface.levelHelp"),
      options: [
        { label: t("settings.interface.simple"), value: "simple" },
        { label: t("settings.interface.advanced"), value: "advanced" },
      ],
      width: "md",
    },
    {
      kind: "select",
      name: "textSize",
      label: t("settings.interface.textSize"),
      help: t("settings.interface.textSizeHelp"),
      options: textSizeOptions(),
      width: "md",
    },
    {
      kind: "toggle",
      name: "askFirst",
      label: t("settings.interface.askFirst"),
      help: t("settings.interface.askFirstHelp"),
    },
    {
      kind: "toggle",
      name: "showTips",
      label: t("settings.interface.showTips"),
      help: t("settings.interface.showTipsHelp"),
    },
    {
      kind: "toggle",
      name: "showAgain",
      label: t("settings.interface.showAgain"),
      help: t("settings.interface.showAgainHelp"),
    },
  ],
  schema: interfaceSchema,
  toModel: (values) => values,
};

/** A device as its row holds it: sizes as typed. */
type DeviceItem = ListItem & {
  readonly name: string;
  readonly width: string;
  readonly height: string;
};

type DeviceValues = { readonly devices: readonly DeviceItem[] };

const devicesSchema = z.strictObject({ devices: z.array(deviceSchema).max(MAX_DEVICES) });

/** A size as typed, as the schema checks it: nothing while it's empty. */
const sizeOf = (typed: string) => (typed.trim() === "" ? undefined : Number(typed));

/**
 * Devices (LF-12): the person's own devices for the canvas (F-ED-25), named and sized as in *Add
 * device…*, each keeping its id.
 */
const DEVICES: FormSpec<DeviceValues, z.infer<typeof devicesSchema>> = {
  fields: () => [
    {
      kind: "list",
      name: "devices",
      label: t("settings.devices.label"),
      help: t("canvasToolbar.addDevice.range", DEVICE_SIZE),
      itemLabel: t("settings.devices.item"),
      addLabel: t("settings.devices.add"),
      removeLabel: (name) => t("ui.removeNamed", { name }),
      itemFields: [
        {
          kind: "text",
          name: "name",
          label: t("canvasToolbar.addDevice.name"),
          maxLength: DEVICE_NAME_MAX,
        },
        { kind: "text", name: "width", label: t("canvasToolbar.addDevice.width") },
        { kind: "text", name: "height", label: t("canvasToolbar.addDevice.height") },
      ],
      newItem: () => ({ name: "", width: "", height: "" }),
    },
  ],
  schema: devicesSchema,
  toModel: ({ devices }) => ({
    devices: devices.map(({ id, name, width, height }) => ({
      id,
      name,
      width: sizeOf(width),
      height: sizeOf(height),
    })),
  }),
};

type UpdatesValues = { readonly channel: UpdateChannel };

const updatesSchema = z.strictObject({ channel: updateChannelSchema });

/**
 * What Settings › Updates says first (#1746, UR-6): that this build looks for updates by itself,
 * and on what, or how to update it instead. Nothing while main hasn't said which it is.
 */
function updatesSaid(automatic: boolean | undefined): string[] {
  if (automatic === undefined) return [];
  return [t(automatic ? "settings.updates.automatic" : "settings.updates.manual")];
}

/**
 * Updates (5.2): the channel {appName}'s updates come from, Stable or Beta, below whether this
 * build looks for them by itself (`automatic`, #1746).
 */
const updatesSpec = (
  automatic: () => boolean | undefined,
): FormSpec<UpdatesValues, z.infer<typeof updatesSchema>> => ({
  fields: () => [
    {
      kind: "select",
      name: "channel",
      label: t("settings.updates.channel"),
      help: [...updatesSaid(automatic()), t("settings.updates.channelHelp")].join(" "),
      options: [
        { label: t("settings.updates.stable"), value: "stable" },
        { label: t("settings.updates.beta"), value: "beta" },
      ],
      width: "md",
    },
  ],
  schema: updatesSchema,
  toModel: (values) => values,
});

/**
 * AI apps (F-AI-1, #752): a line that opens *AI apps…*. Its own dialog acts at once, so it isn't a
 * part of Settings, which saves on Save; Settings stays open under it.
 */
const aiAppsSpec = (
  openAiApps: () => void,
): FormSpec<Record<string, never>, Record<string, never>> => ({
  fields: () => [
    {
      kind: "action",
      name: "aiApps",
      label: t("settings.aiApps.label"),
      help: t("settings.aiApps.help"),
      button: t("settings.aiApps.open"),
      run: openAiApps,
    },
  ],
  schema: z.strictObject({}),
  toModel: () => ({}),
});

/** Whether two device lists are the same devices, in the same order (#432 review). */
const sameDevices = (a: readonly CustomDevice[], b: readonly CustomDevice[]) =>
  a.length === b.length &&
  a.every(
    (device, index) =>
      device.id === b[index]?.id &&
      device.name === b[index]?.name &&
      device.width === b[index]?.width &&
      device.height === b[index]?.height,
  );

/** A device as its row starts. */
const itemOf = (device: CustomDevice): DeviceItem => ({
  id: device.id,
  name: device.name,
  width: String(device.width),
  height: String(device.height),
});

/** What the app's parts of Settings take besides Settings' registry. */
export type AppSettingsDeps = {
  readonly preferences: PreferencesStore;
  /** Opens AI apps' own dialog. */
  readonly openAiApps: () => void;
  /** The app's version, whose channel Updates follows until the person chooses one (5.2). */
  readonly appVersion: string;
  /** Whether this build looks for updates by itself, once main has said (#1746). */
  readonly updatesAutomatic: () => boolean | undefined;
};

/**
 * The app's parts of Settings (LF-12): Interface, Devices and Updates, which save the person's
 * preferences, never an undo step; and AI apps, a line that opens its own dialog with `openAiApps`
 * (#752), in both windows since the start screen has AI apps too (#2008). Updates shows the channel
 * `appVersion` follows until the person chooses one (5.2). Backups joins when it has settings of
 * its own.
 */
export function registerAppSettings(
  registry: SettingsRegistry,
  { preferences, openAiApps, appVersion, updatesAutomatic }: AppSettingsDeps,
): () => void {
  const now = () => preferences.getState().preferences;
  const channel = () => updateChannelFor(now().updateChannel, appVersion);
  const stops = disposers(
    registry.register({
      id: "interface",
      heading: "app",
      order: 0,
      open: () =>
        settingsPart({
          id: "interface",
          heading: "app",
          label: t("settings.interface"),
          spec: INTERFACE,
          initial: {
            theme: now().theme,
            editorLevel: now().editorLevel,
            textSize: String(now().interfaceZoom),
            askFirst: now().askFirst,
            showTips: now().onboarding.showTips,
            showAgain: false,
          },
          save: ({ showTips, showAgain, textSize, askFirst, ...change }) => {
            const { theme, editorLevel, interfaceZoom, onboarding } = now();
            if (askFirst !== now().askFirst) preferences.change({ askFirst });
            if (change.theme !== theme || change.editorLevel !== editorLevel) {
              preferences.change(change);
            }
            if (textSize !== interfaceZoom) preferences.change({ interfaceZoom: textSize });
            // Shown again: the tour is offered when a site next opens, and each tip once more.
            const next = showAgain
              ? { tour: "offer" as const, tipsSeen: [], showTips }
              : { ...onboarding, showTips };
            if (showAgain || showTips !== onboarding.showTips) {
              preferences.change({ onboarding: next });
            }
          },
        }),
    }),
    registry.register({
      id: "devices",
      heading: "app",
      order: 1,
      open: () =>
        settingsPart({
          id: "devices",
          heading: "app",
          label: t("settings.devices"),
          spec: DEVICES,
          initial: { devices: now().canvas.devices.map(itemOf) },
          save: ({ devices }) => {
            const { canvas } = now();
            if (!sameDevices(devices, canvas.devices)) {
              preferences.change({ canvas: { ...canvas, devices } });
            }
          },
        }),
    }),
    registry.register({
      id: "updates",
      heading: "app",
      // After Version History (2).
      order: 3,
      open: () =>
        settingsPart({
          id: "updates",
          heading: "app",
          label: t("settings.updates"),
          spec: updatesSpec(updatesAutomatic),
          initial: { channel: channel() },
          save: (change) => {
            // Only a choice is kept: Save alone leaves the default to follow the version.
            if (change.channel !== channel()) preferences.change({ updateChannel: change.channel });
          },
        }),
    }),
    registry.register({
      id: "aiApps",
      heading: "app",
      // The last of App's parts.
      order: 4,
      open: () =>
        settingsPart({
          id: "aiApps",
          heading: "app",
          label: t("settings.aiApps"),
          spec: aiAppsSpec(openAiApps),
          initial: {},
          // Nothing to keep: what AI apps changes, it changes at once.
          save: () => undefined,
        }),
    }),
  );
  return () => {
    stops.dispose();
  };
}
