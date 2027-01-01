import { siteTextFor } from "@webforge/i18n/site-text";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { pageOf } from "./component-test-kit.test-helper.js";
import { MovingStrip } from "./moving-strip.js";

const strip = (props: Partial<Parameters<typeof MovingStrip>[0]> = {}, language = "en") =>
  pageOf(
    renderToStaticMarkup(
      <MovingStrip
        siteText={siteTextFor(language)}
        speed="slow"
        direction="forwards"
        button="above"
        {...props}
      >
        <ul>
          <li>One</li>
        </ul>
      </MovingStrip>,
    ),
  );

it("tells its script its speed in pixels a second, its direction and how many it takes to move", () => {
  const data = (props: Partial<Parameters<typeof MovingStrip>[0]>) => {
    const root = strip(props).querySelector("[data-wf-strip]");
    return ["speed", "direction", "least"].map((name) => root?.getAttribute(`data-${name}`));
  };
  expect(data({})).toEqual(["40", "forwards", "1"]);
  expect(data({ speed: "medium", direction: "backwards", least: 2 })).toEqual([
    "80",
    "backwards",
    "2",
  ]);
});

it("has its button before what it stops, or after it at the end of a band", () => {
  const order = (button: "above" | "beside") =>
    [...(strip({ button }).querySelector("[data-wf-strip]")?.children ?? [])].map((each) =>
      each.hasAttribute("data-wf-strip-button") ? "button" : "strip",
    );
  expect(order("above")).toEqual(["button", "strip"]);
  expect(order("beside")).toEqual(["strip", "button"]);
});

it("says what its button does in the site's language", () => {
  const labels = (language: string) => {
    const button = strip({}, language).querySelector("[data-wf-strip-play]");
    return ["stop", "start"].map((what) => button?.getAttribute(`data-label-${what}`));
  };
  expect(labels("en")).toEqual(["Stop the movement", "Start the movement"]);
  expect(labels("de")).toEqual(["Bewegung anhalten", "Bewegung starten"]);
  expect(labels("fr")).toEqual(["Arrêter le mouvement", "Lancer le mouvement"]);
  expect(labels("es")).toEqual(["Detener el movimiento", "Iniciar el movimiento"]);
});

it("takes its direction from its own words only where it's asked to", () => {
  const dir = (ownDirection: boolean) =>
    strip({ ownDirection }).querySelector("[data-wf-strip-window]")?.getAttribute("dir");
  expect([dir(false), dir(true)]).toEqual([null, "auto"]);
});

it("says that it's read from the right only where it is", () => {
  const says = (props: Partial<Parameters<typeof MovingStrip>[0]>) =>
    strip(props).querySelector("[data-wf-strip]")?.hasAttribute("data-from-right");
  expect([says({}), says({ fromRight: true })]).toEqual([false, true]);
});
