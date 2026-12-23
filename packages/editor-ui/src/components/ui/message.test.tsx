// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Message } from "./message.js";

afterEach(cleanup);

describe("Message (#1754)", () => {
  it("puts an element where the message's placeholder is, in the message's order", () => {
    const { container } = render(
      <p>
        <Message k="theme.studio.sample" parts={{ link: <a href="#times">our opening times</a> }} />
      </p>,
    );

    expect(container.textContent).toBe("See our opening times before you visit.");
    expect(screen.getByRole("link").textContent).toBe("our opening times");
  });

  it("fills each placeholder with its own element", () => {
    const { container } = render(
      <Message k="ui.withAside" parts={{ label: <b>New post</b>, aside: <i>Blog</i> }} />,
    );

    expect(container.innerHTML).toBe("<b>New post</b> (<i>Blog</i>)");
  });
});
