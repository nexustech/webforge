import { describeChannels } from "./contract-kit.test-helper.js";
import { helpChannels, helpWindowChannels } from "./help.js";

describeChannels("help", helpChannels);
// The Help window's one call, from the less trusted window: its arguments are checked as closely.
describeChannels("help window", helpWindowChannels);
