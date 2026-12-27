import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { pageOf } from "./component-test-kit.test-helper.js";
import { PauseButton } from "./pause-button.js";

it("has both labels for its script, says it stops first, and shows an icon by its group's data-playing", () => {
  const document = pageOf(
    renderToStaticMarkup(
      <PauseButton
        group="carousel"
        attribute="data-wf-band-play"
        stopLabel="Stop scrolling"
        startLabel="Start scrolling"
      />,
    ),
  );

  const button = document.querySelector("button[data-wf-band-play]");
  expect(button?.getAttribute("aria-label")).toBe("Stop scrolling");
  expect(button?.getAttribute("data-label-stop")).toBe("Stop scrolling");
  expect(button?.getAttribute("data-label-start")).toBe("Start scrolling");
  const [pause, play] = button?.querySelectorAll("span") ?? [];
  // Pause shows only while the group plays; Play only while it doesn't.
  expect(pause?.className).toBe("hidden group-data-[playing]/carousel:inline");
  expect(play?.className).toBe("group-data-[playing]/carousel:hidden");
});
