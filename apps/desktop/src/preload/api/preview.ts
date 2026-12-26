import {
  type PreviewApi,
  previewChannels,
  previewEvents,
  previewInternalChannels,
} from "../../shared/ipc/preview.js";
import { type CallEntry, callsOf, type Listen } from "./call.js";

/** `window.webforge.preview`: its calls, and what main sends it. */
export const previewApi = (call: CallEntry, listen: Listen): PreviewApi => ({
  ...callsOf(call, previewChannels),
  onPhoneStopped: (listener) => listen(previewEvents.phoneStopped, listener),
  onSavePageProgress: (listener) => listen(previewEvents.savePageProgress, listener),
  onSitePicture: (give) =>
    listen(previewEvents.sitePicture, (id) => {
      const answer = previewInternalChannels.sitePictureContent;
      // Answer even if giving the home page failed, or main refused what was given: none, at once,
      // and main takes no picture (#2129).
      void give()
        .catch(() => null)
        .then((given) => call(answer, id, given))
        .catch(() => call(answer, id, null))
        .catch(() => undefined);
    }),
});
