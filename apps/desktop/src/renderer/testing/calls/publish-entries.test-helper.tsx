import { t } from "@webforge/i18n";
import { createSite, type SiteDoc } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import type { NetlifyApi } from "../../../shared/ipc/netlify.js";
import type { ListedDestination, PublishApi, PublishResult } from "../../../shared/ipc/publish.js";
import { publishArea } from "../../publish/area.js";
import { fakeNetlifySaves, fakePublish, MADE } from "../../publish/destinations.test-helper.js";
import { COMMAND_IDS } from "../../shell/command-ids.js";
import { sessionWith } from "../fixtures.js";
import { fakePreloadApi } from "../preload.js";
import { drawArea } from "./area.test-helper.js";
import {
  button,
  type CallEntry,
  choose,
  click,
  noticeButton,
  quiet,
  settle,
  twice,
  type,
  underWay,
} from "./call-judge.test-helper.js";

// Publish's calls and Netlify's (#3138), from the Publish dialog as the window has it.

type Draw = CallEntry["draw"];
type FileTransfer = Extract<ListedDestination["destination"], { kind: "file-transfer" }>;

const ID = "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10";

/** A destination this computer has the password for. */
const host = (settings: Partial<FileTransfer["settings"]> = {}): ListedDestination => ({
  destination: {
    id: ID,
    name: "My Host",
    kind: "file-transfer",
    settings: {
      protocol: "ftps",
      host: "ftp.example.com",
      user: "rosa",
      folder: "/public_html",
      url: "https://www.example.com",
      ...settings,
    } as FileTransfer["settings"],
  },
  signIn: "saved",
  trust: {},
});

/** A Netlify destination this computer has the sign-in for. */
const NETLIFY: ListedDestination = {
  destination: { id: ID, name: "My Netlify", kind: "netlify", siteId: MADE.id, url: MADE.url },
  signIn: "saved",
  trust: {},
};

const LIVE: PublishResult = {
  status: "published",
  url: "https://www.example.com/",
  check: "live",
  uploaded: 12,
  unchanged: 0,
  removed: 0,
  versionSaved: true,
};

/** A site Site Check lets publish; `own`, with a section of the site's own on its home page. */
function publishable({ own = false }: { readonly own?: boolean } = {}): SiteDoc {
  const site = createSite({
    name: "Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Not found",
  });
  site.settings.address.url = "https://www.example.com";
  if (own) {
    const component = testComponent("pricecard0000000", { place: "section" });
    site.components = { [component.id]: component };
    site.pages[site.homePageId]?.doc.content.push(testNode(component.type, "prices"));
  }
  return site;
}

type Main = {
  readonly publish?: Partial<PublishApi>;
  readonly netlify?: Partial<NetlifyApi>;
  readonly site?: SiteDoc;
};

/** Publish, with `listed` as the site's destinations; the judge's fault goes in `domain`. */
const publishing =
  (domain: "publish" | "netlify", listed: ListedDestination[], main: Main = {}): Draw =>
  (give) => {
    const saves = fakeNetlifySaves();
    const api = fakePreloadApi({
      publish: {
        ...fakePublish(listed),
        publish: async () => LIVE,
        cancel: async () => null,
        openLive: async () => true,
        drawings: async () => ({ status: "drawn", drawings: {} }),
        ...main.publish,
      },
      netlify: {
        status: async () => ({ canSignIn: true }),
        signIn: async () => ({ status: "signed-in", handle: ID }),
        cancelSignIn: async () => null,
        forgetSignIn: async () => null,
        signInWithToken: async () => ({ status: "signed-in", handle: ID }),
        sites: async () => ({ status: "listed", sites: [MADE] }),
        createSite: () => saves.createSite({ handle: ID }, undefined),
        testSaved: (_session, id) => saves.testSaved(id),
        checkAccess: async () => ({ status: "checked", protected: false }),
        saveDestination: (_session, draft, signIn) =>
          saves.save(draft as Parameters<typeof saves.save>[0], signIn),
        ...main.netlify,
      },
      trust: { untrusted: async () => ({ status: "checked", untrusted: [] }) },
    });
    give(api[domain]);
    const session = sessionWith(main.site ?? publishable());
    return drawArea({ area: publishArea, api, session, commands: [COMMAND_IDS.publish] });
  };

const open = () => click(button("Publish…"));
const edit = (name: string) => async () => {
  await open();
  await settle();
  await click(button(t("publish.destinations.edit.label", { name })));
};
const publishTo = (name: string) => async () => {
  await open();
  await settle();
  await click(button(t("publish.run.publish.label", { name })));
  await settle();
};
/** Types another password for the host, so the one saved isn't the one tested. */
const withPassword = async () => {
  await edit("My Host")();
  await type("Password (optional)", "sample-password");
};
/** Adds a Netlify destination, on the site's first screen. */
const firstNetlify = async () => {
  await open();
  await settle();
  await choose("Netlify");
  await click(button("Next"));
};

const TEST_ENDS = {
  noStop: "The host has 20 seconds to answer: the form then says so, and can be left meanwhile",
};
const NETLIFY_ENDS = {
  noStop: "Netlify has 30 seconds to answer: the form then says so, and can be left meanwhile",
};

export const publishEntries = {
  testConnection: [
    {
      name: "Test Connection with a password just typed, in a web host's form",
      draw: publishing("publish", [host()]),
      before: withPassword,
      press: () => button("Test Connection"),
      long: TEST_ENDS,
    },
  ],
  readHostKey: [
    {
      name: "Test Connection to an SFTP host not trusted yet, in a web host's form",
      draw: publishing("publish", [host({ protocol: "sftp", signIn: "password" })]),
      before: withPassword,
      press: () => button("Test Connection"),
      long: TEST_ENDS,
    },
  ],
  chooseKeyFile: [
    {
      name: "Choose Key File…, in a web host's form",
      draw: publishing("publish", [host({ protocol: "sftp", signIn: "key" })], {
        publish: {
          chooseKeyFile: async () => ({
            status: "chosen",
            name: "id_ed25519",
            encrypted: false,
            handle: ID,
          }),
        },
      }),
      before: edit("My Host"),
      press: () => button("Choose Key File…"),
      excused: [twice("The system's dialog is over the window, so it can't be pressed again")],
    },
  ],
  destinations: [
    {
      name: "Publish…, whose dialog lists them",
      draw: publishing("publish", [host()]),
      press: () => button("Publish…"),
    },
  ],
  saveDestination: [
    {
      name: "Save, in a web host's form",
      draw: publishing("publish", [host()]),
      before: withPassword,
      press: () => button("Save"),
    },
  ],
  removeDestination: [
    {
      name: "Remove, in the Publish dialog",
      draw: publishing("publish", [host()]),
      before: async () => {
        await open();
        await settle();
        await click(button("Remove “My Host”…"));
      },
      press: () => button("Remove"),
    },
  ],
  testSavedDestination: [
    {
      name: "Test Connection, in the Publish dialog's list",
      draw: publishing("publish", [host()]),
      before: open,
      press: () => button("Test the connection to “My Host”"),
      long: TEST_ENDS,
    },
    {
      name: "Test Connection with the password saved, in a web host's form",
      draw: publishing("publish", [host()]),
      before: edit("My Host"),
      press: () => button("Test Connection"),
      long: TEST_ENDS,
    },
  ],
  publish: [
    {
      name: "Publish, in the Publish dialog",
      draw: publishing("publish", [host()]),
      before: open,
      press: () => button("Publish to “My Host”"),
      // What stops it when the site isn't saved (#3018): each has words of its own.
      reasons: ["not-saved", "no-answer"],
      long: { stoppedBy: () => noticeButton("Cancel") },
    },
  ],
  drawings: [
    {
      name: "The check of what will be left out, as the Publish dialog opens",
      draw: publishing("publish", [host()], { site: publishable({ own: true }) }),
      press: () => button("Publish…"),
      excused: [twice("It asks again, and only the last answer shows")],
    },
  ],
  cancel: [
    {
      name: "Cancel, in the notice of a publish",
      draw: publishing("publish", [host()], { publish: { publish: underWay } }),
      before: publishTo("My Host"),
      press: () => noticeButton("Cancel"),
    },
  ],
  openLive: [
    {
      name: "Open in Browser, in Your Site Is Live",
      draw: publishing("publish", [host()]),
      before: publishTo("My Host"),
      press: () => button("Open in Browser"),
      excused: [twice("The browser opens the site twice, as any link pressed twice does")],
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;

export const netlifyEntries = {
  signIn: [
    {
      name: "Sign In with Netlify, in a Netlify destination's form",
      draw: publishing("netlify", []),
      before: firstNetlify,
      press: () => button("Sign In with Netlify"),
      long: { stoppedBy: () => button("Cancel Sign-In") },
    },
  ],
  cancelSignIn: [
    {
      name: "Cancel Sign-In, in a Netlify destination's form",
      draw: publishing("netlify", [], { netlify: { signIn: underWay } }),
      before: async () => {
        await firstNetlify();
        await click(button("Sign In with Netlify"));
      },
      press: () => button("Cancel Sign-In"),
      excused: [
        twice("It cancels the same sign-in, which changes nothing"),
        quiet("The sign-in it ends goes back to how it was"),
      ],
    },
  ],
  signInWithToken: [
    {
      name: "Connect, in a Netlify destination's form",
      draw: publishing("netlify", []),
      before: async () => {
        await firstNetlify();
        await type("Personal access token", "sample-token");
      },
      press: () => button("Connect"),
      typedMeanwhile: { field: "Personal access token", text: "another-token" },
      long: NETLIFY_ENDS,
    },
  ],
  sites: [
    {
      name: "The list of sites, as a Netlify destination's form opens",
      draw: publishing("netlify", [NETLIFY]),
      before: async () => {
        await open();
        await settle();
      },
      press: () => button("Edit “My Netlify”…"),
      long: NETLIFY_ENDS,
    },
  ],
  createSite: [
    {
      name: "Save with a new site, in a Netlify destination's form",
      draw: publishing("netlify", [NETLIFY]),
      before: async () => {
        await edit("My Netlify")();
        await settle();
        await choose("Netlify site", "new");
      },
      press: () => button("Save"),
      reasons: ["timeout"],
      long: NETLIFY_ENDS,
    },
  ],
  testSaved: [
    {
      name: "Test Connection to Netlify, in the Publish dialog's list",
      draw: publishing("netlify", [NETLIFY]),
      before: open,
      press: () => button("Test the connection to “My Netlify”"),
      long: NETLIFY_ENDS,
    },
  ],
  checkAccess: [
    {
      name: "The check that visitors can see the site, once it's live",
      draw: publishing("netlify", [NETLIFY]),
      before: open,
      press: () => button("Publish to “My Netlify”"),
    },
  ],
  saveDestination: [
    {
      name: "Save, in a Netlify destination's form",
      draw: publishing("netlify", [NETLIFY]),
      before: async () => {
        await edit("My Netlify")();
        await settle();
        await type("Name (optional)", "Our website");
      },
      press: () => button("Save"),
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
