import type { Meta, StoryObj } from "@storybook/react-vite";
import { reason } from "@webforge/i18n";
import { z } from "zod";
import { LOADING_DELAY_MS } from "../ui/loading.js";
import { FormDialog, type FormSaveReturn } from "./form-dialog.js";
import type { FormSpec, FormValues } from "./form-spec.js";

/** A device's name and size, each checked as it's left, Save held until both pass, as *Add device…*'s. */
const device: FormSpec<FormValues, unknown> = {
  fields: [
    { kind: "text", name: "name", label: "Name", maxLength: 40 },
    { kind: "number", name: "width", label: "Width in pixels", min: 320, max: 2560, width: "sm" },
  ],
  schema: z.object({
    name: z.string().trim().min(1, "Fill this in."),
    width: z.coerce.number().int().min(320, "Use 320 or more.").max(2560, "Use 2560 or less."),
  }),
  toModel: (values) => values,
  // Its first problem's reason, as Add device's.
  holdSave: (_values, problems) => {
    const first = problems[0];
    if (first === undefined) return false;
    return first.path[0] === "name"
      ? reason("form.held.noName")
      : reason("canvasToolbar.addDevice.held.size", { min: 320, max: 2560 });
  },
};

/** Site settings on tabs, checked when Save is pressed, as Site Settings are. */
const settings: FormSpec<FormValues, unknown> = {
  groups: [
    { id: "general", label: "General" },
    { id: "contact", label: "Contact & hours" },
  ],
  fields: [
    { kind: "text", name: "name", label: "Site name", group: "general" },
    { kind: "text", name: "description", label: "Description", group: "general", multiline: true },
    { kind: "toggle", name: "backToTop", label: "Show a back-to-top button", group: "general" },
    { kind: "text", name: "email", label: "Email", group: "contact", inputType: "email" },
  ],
  schema: z.object({
    name: z.string().max(10, "Use at most 10 characters."),
    email: z.email("Use an email address, such as name@example.com.").or(z.literal("")),
  }),
  toModel: (values) => values,
};

/**
 * Opening hours, a list whose items have two fields, as Site Settings' are. Its check finds the
 * first two sets of hours overlapping: a problem about the items themselves, not either field.
 */
const hours: FormSpec<FormValues, unknown> = {
  fields: [
    {
      kind: "list",
      name: "hours",
      label: "Opening hours",
      itemLabel: "Hours",
      addLabel: "Add Hours",
      removeLabel: (name) => `Delete ${name}`,
      itemFields: [
        { kind: "text", name: "days", label: "Days" },
        { kind: "text", name: "times", label: "Times" },
      ],
    },
  ],
  schema: z.object({ hours: z.array(z.object({ days: z.string(), times: z.string() })) }),
  check: () => [{ path: ["hours", 1], message: "These hours overlap the ones above." }],
  toModel: (values) => values,
};

/** Links to the business's profiles elsewhere, each a name and a web address, as Site Settings' are. */
const profiles: FormSpec<FormValues, unknown> = {
  fields: [
    {
      kind: "list",
      name: "profiles",
      label: "Social profiles",
      itemLabel: "Profile",
      addLabel: "Add Profile",
      removeLabel: (name) => `Delete ${name}`,
      itemFields: [
        { kind: "text", name: "name", label: "Name" },
        { kind: "text", name: "url", label: "Address" },
      ],
    },
  ],
  schema: z.object({
    profiles: z.array(
      z.object({
        name: z.string(),
        url: z.string().startsWith("https://", "Use a web address starting with https://."),
      }),
    ),
  }),
  toModel: (values) => values,
};

const meta = {
  title: "Base/FormDialog",
  component: FormDialog,
  args: {
    open: true,
    title: "Add a device",
    description: "A screen size to show the page at, on every site.",
    confirm: "Add Device",
    spec: device,
    initial: { name: "", width: "" },
    // A save that waits on nothing, unless a story's waits on main.
    onSave: (): FormSaveReturn => undefined,
    onCancel: () => undefined,
  },
  // A dialog is drawn outside the story's root: give it a window's room.
  tags: ["full-window"],
} satisfies Meta<typeof FormDialog<FormValues, unknown>>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Opened empty: nothing is wrong yet, and Add stays off until the device is described. */
export const Empty: Story = {};

/** Checked as the person leaves a field they changed: its problem shows under it (UR-3, #1756). */
export const InvalidOnLeaving: Story = {
  args: { initial: { name: "Kiosk", width: "" } },
  play: async ({ canvasElement }) => {
    const width = canvasElement.ownerDocument.querySelector<HTMLInputElement>("input[type=number]");
    if (width === null) throw new Error("No width field");
    // As typing does: the value, then the event React listens for.
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    set?.call(width, "5000");
    width.dispatchEvent(new Event("input", { bubbles: true }));
    // Then left, as Tab or a click elsewhere does.
    width.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
  },
};

/** Checked when Save is pressed: the problems on their fields, the tab with one marked. */
export const InvalidOnSave: Story = {
  args: {
    title: "Site Settings",
    description: "Details that apply to the whole site, wherever they appear.",
    confirm: "Save",
    spec: settings,
    initial: {
      name: "Rosa's Bakery and Café",
      description: "",
      backToTop: true,
      email: "rosa",
    },
    groupsLabel: "Site Settings sections",
    size: "lg",
  },
  play: ({ canvasElement }) => {
    canvasElement.ownerDocument.querySelector<HTMLButtonElement>("button[type=submit]")?.click();
  },
};

/**
 * A list item's address changed and left for its name, in the same item: its problem shows under
 * it, before any Save, as a field's does (UR-3, #2617).
 */
export const ItemInvalidOnLeaving: Story = {
  args: {
    title: "Social Profiles",
    description: "Where the business is, elsewhere on the web.",
    confirm: "Save",
    spec: profiles,
    initial: {
      profiles: [{ id: "shop", name: "Shop", url: "https://shop.example" }],
    },
  },
  play: async ({ canvasElement }) => {
    const document = canvasElement.ownerDocument;
    document.querySelector<HTMLButtonElement>('[data-list-row="shop"]')?.click();
    // A frame later, once the item has opened.
    await new Promise((done) => requestAnimationFrame(done));
    const address = document.querySelector<HTMLInputElement>('[data-item-field="url"] input');
    const name = document.querySelector<HTMLInputElement>('[data-item-field="name"] input');
    if (address === null || name === null) throw new Error("No profile's fields");
    // As typing does: the value, then the event React listens for.
    address.focus();
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    set?.call(address, "shop.example");
    address.dispatchEvent(new Event("input", { bubbles: true }));
    // Then left for its name, as Shift+Tab does.
    name.focus();
  },
};

/**
 * A refused Save whose problem is about a list's item, not one of its fields: the item's row is
 * outlined, says it under the row and takes the focus, and the footer says what to fix (#2612,
 * #2617, #2629). In the app's smallest window.
 */
export const ItemProblemOnSave: Story = {
  tags: ["short-window"],
  args: {
    title: "Opening Hours",
    description: "When the business is open, on the site's Contact section.",
    confirm: "Save",
    spec: hours,
    initial: {
      hours: [
        { id: "weekdays", days: "Monday to Friday", times: "9am to 5pm" },
        { id: "friday", days: "Friday", times: "4pm to 8pm" },
      ],
    },
  },
  play: ({ canvasElement }) => {
    canvasElement.ownerDocument.querySelector<HTMLButtonElement>("button[type=submit]")?.click();
  },
};

/** More fields than the window is high: the fields scroll, and the buttons stay in view (#1172). */
export const LongContent: Story = {
  args: {
    title: "Site Settings",
    description: "Details that apply to the whole site, wherever they appear.",
    confirm: "Save",
    spec: {
      ...settings,
      groups: [],
      fields: Array.from({ length: 14 }, (_, index) => ({
        kind: "text" as const,
        name: `field${index}`,
        label: `Field ${index + 1}`,
      })),
      schema: z.unknown(),
    },
    initial: {},
  },
};

/** A web host's details: what most people leave as it is, folded under More Options (#1172). */
const host: FormSpec<FormValues, unknown> = {
  fields: [
    { kind: "text", name: "host", label: "Host" },
    { kind: "text", name: "user", label: "User name" },
    { kind: "text", name: "folder", label: "Folder", more: true },
    { kind: "toggle", name: "redirects", label: "Redirect old addresses", more: true },
  ],
  schema: z.object({ folder: z.string().min(1, "Fill this in.") }),
  toModel: (values) => values,
};

/** Folded: only the fields most people fill in, then More Options. */
export const MoreOptions: Story = {
  args: {
    title: "Publish to Your Web Host",
    description: "The details from your web host's control panel.",
    confirm: "Save",
    spec: host,
    initial: { host: "", user: "", folder: "/public_html", redirects: false },
  },
};

/** A problem in a folded field opens More Options when Save is pressed, to show it. */
export const MoreOptionsInvalid: Story = {
  args: { ...MoreOptions.args, initial: { host: "", user: "", folder: "", redirects: false } },
  play: ({ canvasElement }) => {
    canvasElement.ownerDocument.querySelector<HTMLButtonElement>("button[type=submit]")?.click();
  },
};

/**
 * A save that waits on main past the one delay (#2522): Save shows it's busy, the spinner over its
 * words, keeping its width so nothing in the footer moves; a second press sends nothing.
 */
export const Saving: Story = {
  args: {
    initial: { name: "Kiosk", width: "1080" },
    onSave: () => new Promise<void>(() => undefined),
  },
  play: async ({ canvasElement }) => {
    const save = () =>
      canvasElement.ownerDocument.querySelector<HTMLButtonElement>("button[type=submit]");
    save()?.click();
    await new Promise((resolve) => setTimeout(resolve, LOADING_DELAY_MS));
    for (let tries = 0; tries < 50; tries++) {
      if (save()?.getAttribute("aria-busy") === "true") return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error("Save never showed it's busy");
  },
};
