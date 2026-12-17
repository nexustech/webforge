import { describeChannels } from "./contract-kit.test-helper.js";
import { previewChannels, previewInternalChannels } from "./preview.js";

describeChannels("preview", previewChannels, {
  // The address of a page the preview opened: the kit can't make an http address.
  nextOpened: { response: "http://127.0.0.1:54321/0123456789abcdef/index.html" },
});
// The window's answer to `preview:site-picture` (#2129): checked as closely as the API's own calls.
describeChannels("preview internal", previewInternalChannels);
