// @vitest-environment happy-dom

import { act, memo, useState } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { pageOf } from "./component-test-kit.test-helper.js";
import { createItemsContext, starterItems } from "./section-items.js";

const [CardsItems, useCardsItems] = createItemsContext<"cards" | "list">("cards");

/** An item that draws what its section told it. */
function Item() {
  const { layout, hover } = useCardsItems();
  return <i data-layout={layout} data-hover={hover} />;
}

describe("createItemsContext (#1997)", () => {
  it("keeps its items still when its section draws again with the same layout and hover", () => {
    // The canvas memoises a slot's items: a new value each time the section draws would draw
    // every item again with it (anti-pattern 13).
    let itemDraws = 0;
    let drawSection = () => {};
    const Counted = memo(function Counted() {
      useCardsItems();
      itemDraws += 1;
      return null;
    });
    function Section() {
      const [, setDraws] = useState(0);
      drawSection = () => setDraws((draws) => draws + 1);
      return (
        <CardsItems layout="list" hover="hover:shadow">
          <Counted />
        </CardsItems>
      );
    }
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const root = createRoot(pageOf("<div></div>").body);
    act(() => root.render(<Section />));
    act(() => drawSection());
    act(() => drawSection());
    act(() => root.unmount());
    expect(itemDraws).toBe(1);
  });

  it("tells each item its section's layout and hover effect", () => {
    expect(
      renderToStaticMarkup(
        <CardsItems layout="list" hover="hover:shadow">
          <Item />
          <Item />
        </CardsItems>,
      ),
    ).toBe('<i data-layout="list" data-hover="hover:shadow"></i>'.repeat(2));
  });

  it("gives no hover effect when its section has none", () => {
    expect(
      renderToStaticMarkup(
        <CardsItems layout="list">
          <Item />
        </CardsItems>,
      ),
    ).toBe('<i data-layout="list" data-hover=""></i>');
  });

  it("gives an item outside its section the fallback layout and no hover effect", () => {
    expect(renderToStaticMarkup(<Item />)).toBe('<i data-layout="cards" data-hover=""></i>');
  });
});

describe("starterItems (#1997)", () => {
  it("gives each item its type and an id from the prefix, counted from 0, before its own props", () => {
    expect(starterItems("Stat", "stat", [{ number: "12" }, { number: "300" }])).toEqual([
      { type: "Stat", props: { id: "stat-0", number: "12" } },
      { type: "Stat", props: { id: "stat-1", number: "300" } },
    ]);
    expect(Object.keys(starterItems("Stat", "stat", [{ number: "12" }])[0]?.props ?? {})).toEqual([
      "id",
      "number",
    ]);
  });

  it("counts from where it's told", () => {
    expect(
      starterItems("AccordionItem", "accordion-item", [{}, {}], 1).map((item) => item.props.id),
    ).toEqual(["accordion-item-1", "accordion-item-2"]);
  });
});
