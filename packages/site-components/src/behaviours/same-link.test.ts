import { describe, expect, it, vi } from "vitest";
import { openWindow, runBehaviour } from "../component-test-kit.test-helper.js";

// The "same-link" behaviour (#2984) on a page with one link, the address it's open at and what the
// link says being all it reads.

/** A page open at `at` with the link `attributes`, and how often it has said the link is followed again. */
function page(at: string, attributes: string) {
  // Nothing here loads another page.
  const happy = openWindow({ url: at });
  happy.happyDOM.settings.navigation.disableMainFrameNavigation = true;
  const window = happy as unknown as typeof globalThis;
  const { document } = window;
  document.body.innerHTML = `<a ${attributes}><span>Prices</span></a><p>Text</p>`;
  // happy-dom changes the address before the click has reached the page, where a browser waits for
  // the page to be done with it: so the script reads the address as it was.
  const { href } = window.location;
  runBehaviour("same-link", window, {
    window: { location: { href }, dispatchEvent: (event: Event) => window.dispatchEvent(event) },
  });
  const said = vi.fn();
  window.addEventListener("wf-same-link", said);
  /** Clicks `on`, and says whether the browser would still follow the link. */
  const click = (init: MouseEventInit = {}, on = "span") => {
    const event = new window.MouseEvent("click", { bubbles: true, cancelable: true, ...init });
    document.querySelector(on)?.dispatchEvent(event);
    return !event.defaultPrevented;
  };
  return { document, said, click };
}

const ABOUT = "https://example.com/about.html";

describe("a link to where the page already is (#2984)", () => {
  it.each([
    ["its anchor alone", `${ABOUT}#prices`, "#prices"],
    ["the page's name too", `${ABOUT}#prices`, "about.html#prices"],
    ["a page opened from disk", "file:///C:/My%20site/about.html#prices", "about.html#prices"],
    ["a page opened with a query", `${ABOUT}?utm_source=mail#prices`, "#prices"],
    ["an anchor with letters that get escaped", `${ABOUT}#caf%C3%A9`, "#café"],
  ])("says so when it's followed: %s", (_name, at, href) => {
    const { said, click } = page(at, `href="${href}"`);

    expect(click()).toBe(true);
    expect(said).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["another anchor", `${ABOUT}#prices`, "#team"],
    ["another page's", `${ABOUT}#prices`, "index.html#prices"],
    ["the page without the query it has", `${ABOUT}?utm_source=mail#prices`, "about.html#prices"],
  ])("says nothing of %s, which the browser tells of or loads", (_name, at, href) => {
    const { said, click } = page(at, `href="${href}"`);

    expect(click()).toBe(true);
    expect(said).not.toHaveBeenCalled();
  });

  it.each(["ctrlKey", "metaKey", "shiftKey", "altKey"])("says nothing with %s held", (modifier) => {
    const { said, click } = page(`${ABOUT}#prices`, 'href="#prices"');

    click({ [modifier]: true });
    expect(said).not.toHaveBeenCalled();
  });

  it("says nothing of one that opens in a new tab, while its own tab named is no other", () => {
    const other = page(`${ABOUT}#prices`, 'href="#prices" target="_blank"');
    other.click();
    expect(other.said).not.toHaveBeenCalled();

    const own = page(`${ABOUT}#prices`, 'href="#prices" target="_self"');
    own.click();
    expect(own.said).toHaveBeenCalledTimes(1);
  });

  it("says nothing of a click something else has taken, or beside the link", () => {
    const { document, said, click } = page(`${ABOUT}#prices`, 'href="#prices"');

    click({}, "p");
    document.querySelector("a")?.addEventListener("click", (event) => event.preventDefault());
    click();
    expect(said).not.toHaveBeenCalled();
  });
});
