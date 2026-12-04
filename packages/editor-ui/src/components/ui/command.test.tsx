import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Command,
  CommandEmpty,
  CommandFallback,
  CommandInput,
  CommandItem,
  CommandList,
  filterByKeywords,
  filterForgiving,
} from "./command.js";

afterEach(cleanup);

describe("filterForgiving (#1938)", () => {
  it("scores as filterByKeywords for the words as typed", () => {
    for (const [search, keywords] of [
      ["export", ["Export Site…"]],
      ["expor", ["Export Site…"]],
      ["volcano", ["Export Site…"]],
    ] as const) {
      expect(filterForgiving("id", search, [...keywords])).toBe(
        filterByKeywords("id", search, [...keywords]),
      );
    }
  });

  it("finds an item by the app's word for an everyday or avoided one", () => {
    expect(filterByKeywords("id", "deploy", ["Publish…"])).toBe(0);
    expect(filterForgiving("id", "deploy", ["Publish…"])).toBeGreaterThan(0);
    expect(filterForgiving("id", "picture", ["Add Image"])).toBeGreaterThan(0);
    // The next search's variants, not the last one's.
    expect(filterForgiving("id", "preferences", ["Publish…"])).toBe(0);
    expect(filterForgiving("id", "preferences", ["Settings…"])).toBeGreaterThan(0);
  });

  it("never finds an item by its value", () => {
    expect(filterForgiving("site.publish", "publish", ["Export Site…"])).toBe(0);
  });
});

describe("CommandFallback (#1938)", () => {
  function Box({ onFallback }: { readonly onFallback: () => void }) {
    return (
      <Command label="Commands" filter={filterForgiving}>
        <CommandInput />
        <CommandList>
          <CommandEmpty>Nothing matches</CommandEmpty>
          <CommandItem value="publish" keywords={["Publish…"]}>
            Publish…
          </CommandItem>
          <CommandFallback value="fallback" onSelect={onFallback}>
            Look elsewhere
          </CommandFallback>
        </CommandList>
      </Command>
    );
  }

  it("shows only when something is typed and nothing else matches, and runs on Enter", async () => {
    const onFallback = vi.fn();
    render(<Box onFallback={onFallback} />);
    const input = screen.getByRole("combobox");
    const fallback = () => screen.queryByRole("option", { name: "Look elsewhere" });

    expect(fallback()).toBeNull();
    await userEvent.type(input, "deploy");
    expect(screen.getByRole("option", { name: "Publish…" })).toBeTruthy();
    expect(fallback()).toBeNull();

    await userEvent.clear(input);
    await userEvent.type(input, "volcano");
    // Nothing matched still says so, above the fallback, which isn't counted as a match.
    expect(screen.getByText("Nothing matches")).toBeTruthy();
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Look elsewhere",
    ]);
    await userEvent.keyboard("{Enter}");
    expect(onFallback).toHaveBeenCalledOnce();

    await userEvent.clear(input);
    await userEvent.type(input, "   ");
    expect(fallback()).toBeNull();
  });
});
