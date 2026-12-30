// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { testComponent, testNode, testSite } from "@webforge/model/testing";
import { afterEach, expect, it } from "vitest";
import { createStore } from "zustand/vanilla";
import { sessionWith } from "../testing/fixtures.js";
import { UnstyledNotice } from "./UnstyledNotice.js";

afterEach(cleanup);

it("shows only for the element that goes without some of its styles (#2165)", () => {
  const card = testComponent("card000000000000", { label: "Price\n\u202Ecard" });
  const session = sessionWith(
    testSite([testNode(card.type, "one"), testNode(card.type, "two")], {
      components: { [card.id]: card },
    }),
  );
  const unstyled = createStore<ReadonlySet<string>>(() => new Set());
  session.select("one");
  render(<UnstyledNotice id={card.id} session={session} unstyled={unstyled} />);
  expect(screen.queryByText(/more styles than/)).toBeNull();
  act(() => unstyled.setState(new Set(["one"]), true));
  expect(screen.getByText(/“Price card” is shown without some of its own/)).toBeDefined();
  act(() => session.select("two"));
  expect(screen.queryByText(/more styles than/)).toBeNull();
});
