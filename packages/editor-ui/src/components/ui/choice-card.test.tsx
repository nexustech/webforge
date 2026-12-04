// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChoiceCard } from "./choice-card.js";

afterEach(cleanup);

function Choice({ onSubmit }: { readonly onSubmit: (chosen: string) => void }) {
  const [chosen, setChosen] = useState("pages");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(chosen);
      }}
    >
      <ChoiceCard
        name="layout"
        title="Separate pages"
        description="Each page has its own address."
        checked={chosen === "pages"}
        onChoose={() => setChosen("pages")}
      />
      <ChoiceCard
        name="layout"
        title="One page"
        description="Everything on your home page."
        checked={chosen === "one"}
        onChoose={() => setChosen("one")}
      />
      <button type="submit">Next</button>
    </form>
  );
}

describe("ChoiceCard (#1750)", () => {
  it("names each radio by its title, and describes it by its line", () => {
    render(<Choice onSubmit={vi.fn()} />);
    const one = screen.getByRole("radio", { name: "One page" });
    expect(one.getAttribute("aria-describedby")).not.toBeNull();
    const described = document.getElementById(one.getAttribute("aria-describedby") ?? "");
    expect(described?.textContent).toBe("Everything on your home page.");
  });

  it("opens with the answer it's given chosen, and a click anywhere on a card chooses it", () => {
    const onSubmit = vi.fn();
    render(<Choice onSubmit={onSubmit} />);
    expect(screen.getByRole("radio", { name: "Separate pages" })).toHaveProperty("checked", true);

    fireEvent.click(screen.getByText("Everything on your home page."));
    expect(screen.getByRole("radio", { name: "One page" })).toHaveProperty("checked", true);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onSubmit).toHaveBeenCalledWith("one");
  });
});
