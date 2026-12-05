import { describeChannels } from "./contract-kit.test-helper.js";
import { versionsChannels } from "./versions.js";

describeChannels("versions", versionsChannels, {
  // An update changes something: the kit's sample of an object with only optional keys doesn't.
  updateVersion: {
    request: [
      "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
      "0d6c2a5e-3f0b-4b8e-9a35-6b1c5a7d2e90",
      { kept: true },
    ],
  },
});
