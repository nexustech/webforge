import { describeChannels } from "./contract-kit.test-helper.js";
import { mediaChannels, mediaInternalChannels } from "./media.js";

describeChannels("media", mediaChannels);
// The path import `importFiles` makes: checked as closely as the API's own calls.
describeChannels("media internal", mediaInternalChannels);
