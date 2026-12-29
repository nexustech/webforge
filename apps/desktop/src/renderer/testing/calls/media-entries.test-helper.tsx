import { render } from "@testing-library/react";
import { ImageField } from "../../media/ImageField.js";
import { importNotices } from "../../media/import-notices.js";
import { chooserForTest } from "../chooser.test-helper.js";
import { PHOTO, sessionWith } from "../fixtures.js";
import { button, type CallEntry, click, noticeButton } from "./call-judge.test-helper.js";

// Media's calls (#3100). Adding an image is the worked example in `docs/extending.md`: a call
// outside the assistant, which waits for a system dialog and then takes as long as its files do.

/** The field drawn last, for what main tells it while it works. */
let chooser = chooserForTest();

export const mediaEntries = {
  choose: [
    {
      name: "Add a New Image…, in an image field",
      draw: (give) => {
        chooser = chooserForTest({ status: "imported", items: [PHOTO], rejected: [] });
        const { media } = chooser;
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
      },
      before: () => click(button("Choose an Image…", true)),
      press: () => button("Add a New Image…"),
      // The files are chosen, and come in: until then the system's dialog is what shows.
      meanwhileSent: (args) => chooser.tell({ done: 1, total: 3 }, String(args[1])),
      long: { stoppedBy: () => noticeButton("Cancel") },
    },
  ],
} as const satisfies Readonly<Record<string, readonly CallEntry[]>>;
