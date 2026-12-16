import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createItemsContext } from "./section-items.js";

const [CardsItems, useCardsItems] = createItemsContext<"cards" | "list">("cards");

/** An item that draws what its section told it. */
function Item() {
  const { layout, hover } = useCardsItems();
  return <i data-layout={layout} data-hover={hover} />;
}

describe("createItemsContext (#1997)", () => {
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
