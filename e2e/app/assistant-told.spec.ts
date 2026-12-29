import { EXAMPLE_ATTRIBUTE, RICH_TEXT } from "@webforge/engine/puck-dom";
import { listenOnUsablePort } from "@webforge/publish/ports";
import { type ModelAnswer, startModelServer } from "@webforge/test-utils/model-server";
import { clickOnCanvas } from "./canvas-click.js";
import { editor, sideTab } from "./editor.js";
import { askModelServer, reviewChangesFirst } from "./model-server.js";
import { answerQuestion } from "./questions.js";
import { expect, test } from "./test.js";

// What the person tells the assistant is a detail they gave (#3075): what it writes with it isn't
// marked as an example, and what it makes up is. Main holds the conversation and the window marks
// the text, so this is the one test of the two together. The model is the suite's stand-in.

const text = (id: string) => ({ type: "Text", props: { id, text: "<p>Hello</p>" } });
let pageId = "";

test.use({
  siteFile: {
    build: (site) => {
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("No home page");
      pageId = home.id;
      home.doc.content = [
        { type: "Section", props: { id: "main", content: [text("told"), text("made")] } },
      ];
    },
  },
});

test("a price typed to the assistant isn't marked as an example, and one it makes up is", async ({
  page,
}) => {
  const answers: ModelAnswer[] = [];
  const server = await startModelServer({ listen: listenOnUsablePort, answers });
  try {
    const panel = await sideTab(page, "Left", "Assistant");
    await askModelServer(page, server);
    await panel.getByRole("button", { name: "Set Up the Assistant…" }).click();
    const settings = page.getByRole("dialog", { name: "Assistant", exact: true });
    await settings.getByRole("button", { name: "Turn On…", exact: true }).click();
    const consent = page.getByRole("dialog", { name: "Turn On the Assistant?" });
    await answerQuestion(consent, "Turn On", "The assistant's consent", { exact: true });
    await page.keyboard.press("Escape");

    /** Types the price `told`, for a model that writes it in one text and makes up `made`. */
    const ask = async (told: string, made: string) => {
      const next = server.requests.length;
      const write = (nodeId: string, price: string) => ({
        name: "updateFields",
        input: {
          location: { kind: "page", pageId },
          nodeId,
          values: { text: `<p>The full service is £${price}</p>` },
        },
      });
      answers[next] = { calls: [write("told", told), write("made", made)] };
      answers[next + 1] = { text: `Written with ${told}.` };
      await panel
        .getByRole("textbox", { name: "Message the assistant" })
        .fill(`Make the full service £${told}`);
      await panel.getByRole("button", { name: "Send", exact: true }).click();
      await expect(panel.getByText(`Written with ${told}.`)).toBeVisible();
    };
    /** The last reply's changes, as its card lists them: "Example" beside one that holds one. */
    const listed = panel
      .getByRole("region", { name: "This reply made 2 changes" })
      .last()
      .getByRole("listitem");

    await ask("850", "900");
    await expect(listed).toHaveCount(2);
    expect
      .soft(await listed.allTextContents())
      .toEqual([expect.not.stringContaining("Example"), expect.stringContaining("Example")]);

    // Held for review first, then applied: each is sent again.
    await reviewChangesFirst(page);
    await ask("1,850", "1,900");
    await panel.getByRole("button", { name: "Apply Changes" }).click();
    await expect(panel.getByRole("region", { name: "This reply made 2 changes" })).toHaveCount(2);
    expect(await listed.allTextContents()).toEqual([
      expect.not.stringContaining("Example"),
      expect.stringContaining("Example"),
    ]);

    // Typed over on the canvas, the made-up one's mark goes, and typing goes on after it (#3062).
    const { canvas } = editor(page);
    const outlined = canvas.locator(`[${EXAMPLE_ATTRIBUTE}]`);
    await expect(outlined).toHaveCount(1);
    // The editor takes the text's place once it's chosen.
    await clickOnCanvas(canvas.getByText("The full service is £1,900"));
    const made = canvas.locator(RICH_TEXT, { hasText: "£1,900" });
    await clickOnCanvas(made);
    await expect(made).toBeFocused();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("Ask");
    await expect(outlined).toHaveCount(0);
    await page.keyboard.type(" us");
    await expect(canvas.locator(RICH_TEXT).filter({ hasText: /^Ask us$/ })).toBeFocused();
  } finally {
    await server.close();
  }
});
