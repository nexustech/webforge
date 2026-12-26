import { expect, it } from "vitest";
import { assistantChannels } from "./assistant.js";
import { describeChannels } from "./contract-kit.test-helper.js";

describeChannels("assistant", assistantChannels);

it("lets no window choose Copilot until it's offered (6.37c)", () => {
  const { request } = assistantChannels.update;
  expect(request.safeParse([{ provider: { kind: "openrouter" } }]).success).toBe(true);
  expect(request.safeParse([{ provider: { kind: "copilot" } }]).success).toBe(false);
});
