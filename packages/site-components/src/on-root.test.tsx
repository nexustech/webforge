import { cloneElement, createContext, Fragment, memo, type ReactNode, use, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { onRoot } from "./on-root.js";

const Words = createContext("none");

/** A component with hooks of its own, whose root is an element. */
function Item({ children }: { readonly children: ReactNode }) {
  const words = use(Words);
  const [state] = useState("kept");
  return (
    <li title={`${words} ${state}`}>
      <b>{children}</b>
    </li>
  );
}

const marked = (output: ReactNode) =>
  renderToStaticMarkup(
    onRoot(output, (root) =>
      cloneElement(root, { "data-mark": "" } as Readonly<Record<string, unknown>>),
    ),
  );

describe("onRoot (#3202)", () => {
  it("changes the element at the root, and none in it", () => {
    expect(marked(<p>One</p>)).toBe('<p data-mark="">One</p>');
  });

  it("looks through a context, a fragment and a component, one inside another", () => {
    const Outer = () => (
      <Words value="shown">
        <Item>One</Item>
      </Words>
    );
    expect(
      marked(
        <Fragment key="all">
          <Outer />
        </Fragment>,
      ),
    ).toBe('<li title="shown kept" data-mark=""><b>One</b></li>');
  });

  it("keeps the key React tells one from another by", () => {
    const keyed = onRoot(<Item key="first">One</Item>, (root) => root);
    expect(keyed).toMatchObject({ key: "first" });
  });

  it("gives a component the same one each time, so React keeps what it drew", () => {
    const typeOf = () =>
      (onRoot(<Item>One</Item>, (root) => root) as { readonly type: unknown }).type;
    expect(typeOf()).toBe(typeOf());
  });

  it("leaves what has no one element at its root as it is", () => {
    const Kept = memo(Item);
    expect(marked("text")).toBe("text");
    expect(marked(null)).toBe("");
    expect(
      marked(
        <>
          <i>One</i>
          <i>Two</i>
        </>,
      ),
    ).toBe("<i>One</i><i>Two</i>");
    expect(marked(<Kept>One</Kept>)).toBe('<li title="none kept"><b>One</b></li>');
  });
});
