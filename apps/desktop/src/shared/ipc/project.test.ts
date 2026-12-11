import { describeChannels } from "./contract-kit.test-helper.js";
import { projectChannels, projectInternalChannels } from "./project.js";

describeChannels("project", projectChannels);
// The window's answers to `app`'s events: checked as closely as the API's own calls.
describeChannels("project internal", projectInternalChannels);
