// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CODE_FOR_TEST, sessionWith } from "../../testing/fixtures.js";
import { fakePreloadApi } from "../../testing/preload.js";
import { useCodeFacts } from "./use-code-facts.js";

afterEach(cleanup);

describe("useCodeFacts (#1223)", () => {
  it("has a stylesheet checked again as a page changes, and HTML only as the files allowed do", () => {
    const session = sessionWith();
    const api = fakePreloadApi();
    const source = { session, canvas: () => api.canvas, ...CODE_FOR_TEST };
    const followed = (language: "css" | "html") => {
      const again = vi.fn();
      const { result } = renderHook(() => useCodeFacts(source, { language }));
      result.current.followChecks(again);
      return again;
    };
    const css = followed("css");
    const html = followed("html");

    act(() =>
      session.edit("props", "Changed a page", (draft) => {
        const home = draft.pages[draft.homePageId];
        if (home !== undefined) home.doc.content = [];
      }),
    );
    expect(css).toHaveBeenCalled();
    // Typing HTML changes its page at each pause: reading the whole site for it would be waste.
    expect(html).not.toHaveBeenCalled();

    act(() =>
      session.edit("props", "Allowed an address", (draft) => {
        draft.settings.allowedExternalUrls = ["https://cdn.example.com/"];
      }),
    );
    expect(html).toHaveBeenCalledOnce();
  });

  it("counts only the addresses Settings would save of those typed there", () => {
    const api = fakePreloadApi();
    const source = { session: sessionWith(), canvas: () => api.canvas, ...CODE_FOR_TEST };
    const allowed = ["https://", "", "http://a.example.com/", " https://cdn.example.com/ "];
    const { result } = renderHook(() => useCodeFacts(source, { language: "html", allowed }));
    expect(result.current.checks().allowed.allowed).toEqual(["https://cdn.example.com/"]);
  });
});
