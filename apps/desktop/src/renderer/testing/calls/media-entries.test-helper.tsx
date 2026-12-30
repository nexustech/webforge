import { fireEvent, render } from "@testing-library/react";
import type { MediaApi, MediaImportResult } from "../../../shared/ipc/media.js";
import { mediaPanelArea } from "../../media/area.js";
import { ImageField } from "../../media/ImageField.js";
import { importNotices } from "../../media/import-notices.js";
import { chooserForTest } from "../chooser.test-helper.js";
import { PHOTO, sessionWith } from "../fixtures.js";
import { fakePreloadApi } from "../preload.js";
import { drawArea } from "./area.test-helper.js";
import {
  button,
  type CallEntry,
  click,
  noticeButton,
  settle,
  twice,
  underWay,
} from "./call-judge.test-helper.js";

// Media's calls (#3100). Adding an image is the worked example in `docs/extending.md`: a call
// outside the assistant, which waits for a system dialog and then takes as long as its files do.

/** The field drawn last, for what main tells it while it works. */
let chooser = chooserForTest();

type Draw = CallEntry["draw"];

/** The image field, with an image to add; `waits`, whose adding never ends. */
const field =
  (waits = false): Draw =>
  (give) => {
    chooser = chooserForTest({ status: "imported", items: [PHOTO], rejected: [] });
    const media = {
      ...chooser.media,
      ...(waits ? { choose: addingForGood } : {}),
      cancelImport: async () => null,
    };
    give(media);
    const session = sessionWith();
    render(
      <ImageField
        id="image"
        labelId="image-label"
        field={{ kind: "image", label: "Image" }}
        value={undefined}
        onChange={() => undefined}
        onCommit={() => undefined}
        session={session}
        media={media}
        notify={importNotices({ open: async () => true })}
        imageUrl={() => "test://image"}
      />,
    );
    return { site: () => session.history.document.getState() };
  };

/** The operation of the files being added for good. */
let adding = "";
const addingForGood: MediaApi["choose"] = (_session, operationId) => {
  adding = operationId;
  return underWay();
};

/** The Media panel, `given` answering for main; and what dropping a picture on it does: a button. */
const panel =
  (given: Partial<MediaApi> = {}): Draw =>
  (give) => {
    chooser = chooserForTest();
    const api = fakePreloadApi({
      media: { ...chooser.media, cancelImport: async () => null, ...given },
    });
    give(api.media);
    const drawn = drawArea({ area: mediaPanelArea, api, session: sessionWith(), panel: "media" });
    const drop = () => {
      const files = [new File([new Uint8Array([1])], PHOTO.fileName, { type: "image/jpeg" })];
      const media = document.querySelector('section[aria-label="Media"]');
      if (media !== null) fireEvent.drop(media, { dataTransfer: { files, types: ["Files"] } });
    };
    render(
      <button type="button" onClick={drop}>
        Drop
      </button>,
    );
    return drawn;
  };

const IMPORTED: MediaImportResult = { status: "imported", items: [PHOTO], rejected: [] };

/** The notice of files being added has come, with its Cancel. */
const noticed = async () => {
  await settle();
  chooser.tell({ done: 1, total: 3 }, adding);
  await settle(1100);
};

export const mediaEntries = {
  import: [
    {
      name: "A picture dropped on Media that has no file, such as one from a web page",
      draw: panel({
        importFiles: async () => ({
          result: { status: "imported", items: [], rejected: [] },
          withoutPath: [0],
        }),
        import: async () => IMPORTED,
      }),
      press: () => button("Drop"),
      long: { stoppedBy: () => noticeButton("Cancel") },
      excused: [twice("It's dropped twice, and comes in twice")],
    },
  ],
  importPaths: [
    {
      name: "A file dropped on Media",
      draw: panel({ importFiles: async () => ({ result: IMPORTED, withoutPath: [] }) }),
      through: {
        method: "importFiles",
        gives: (result) => ({ result, withoutPath: [] }),
        reads: (given) => (given as { readonly result: unknown }).result,
      },
      press: () => button("Drop"),
      long: { stoppedBy: () => noticeButton("Cancel") },
      excused: [twice("It's dropped twice, and comes in twice")],
    },
  ],
  cancelImport: [
    {
      name: "Cancel, in the notice of files being added from Media",
      draw: panel({ choose: addingForGood }),
      before: async () => {
        await click(button("Add Images or Files…"));
        await noticed();
      },
      press: () => noticeButton("Cancel"),
    },
    {
      name: "Cancel, in the notice of an image being added from an image field",
      draw: field(true),
      before: async () => {
        await click(button("Choose an Image…", true));
        await click(button("Add a New Image…"));
        await noticed();
      },
      press: () => noticeButton("Cancel"),
    },
    {
      name: "Cancel, in the notice of files dropped on Media",
      draw: panel({ importFiles: underWay }),
      before: async () => {
        await click(button("Drop"));
        await settle(1100);
      },
      press: () => noticeButton("Cancel"),
      excused: [
        {
          when: "fails",
          what: "nothing is said",
          why: "The files after the one being added stop all the same, so it goes on saying it's cancelling",
        },
      ],
    },
  ],
  choose: [
    {
      name: "Add a New Image…, in an image field",
      draw: field(),
      before: () => click(button("Choose an Image…", true)),
      press: () => button("Add a New Image…"),
      // The files are chosen, and come in: until then the system's dialog is what shows.
      meanwhileSent: (args) => chooser.tell({ done: 1, total: 3 }, String(args[1])),
      long: { stoppedBy: () => noticeButton("Cancel") },
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
