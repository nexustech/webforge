import { COMPONENT_SOURCE_MAX } from "@webforge/model";
import { compileComponent } from "@webforge/pipeline/compile-component";
import { createRecentlyUsed } from "@webforge/pipeline/light";
import { sha256 } from "@webforge/storage/hash";
import { describe, test } from "vitest";
import { measure } from "./measure.js";

// Compiling one of a site's own components (ADR 0028 point 1, #2160): the compile itself, without
// the process it runs in or that process's messages, and with sucrase and acorn loaded already.

/** A price card, as an AI app or a person would write one: about 1,600 characters. */
const CARD = `import { useId, useState } from "react";
import { defineCustomComponent } from "@webforge/component";

type Plan = { name: string; price: string; points: string[]; popular?: boolean };
type Props = { heading: string; plans: Plan[]; yearly: boolean };

const money = (price: string, yearly: boolean): string =>
  yearly ? \`£\${Number(price) * 10} a year\` : \`£\${price} a month\`;

function PlanCard({ plan, yearly }: { plan: Plan; yearly: boolean }) {
  const id = useId();
  return (
    <article aria-labelledby={id} className={plan.popular ? "card border-primary" : "card"}>
      <h3 id={id} className="card-title">{plan.name}</h3>
      <p className="text-2xl">{money(plan.price, yearly)}</p>
      <ul>
        {plan.points.map((point, index) => (
          <li key={index} className="flex gap-2">
            <span aria-hidden="true">✓</span>
            {point}
          </li>
        ))}
      </ul>
    </article>
  );
}

export function PriceTable({ heading, plans, yearly }: Props) {
  const [byYear, setByYear] = useState(yearly);
  return (
    <section className="p-8">
      <h2>{heading}</h2>
      <button type="button" onClick={() => setByYear((was) => !was)}>
        {byYear ? "Show monthly prices" : "Show yearly prices"}
      </button>
      <div className="grid gap-4 md:grid-cols-3">
        {plans.map((plan) => (
          <PlanCard key={plan.name} plan={plan} yearly={byYear} />
        ))}
      </div>
    </section>
  );
}

export default defineCustomComponent({ label: "Price table", render: PriceTable });
`;

/** The card's own parts over and over, as long as a source may be: named apart, to compile. */
function longest(): string {
  const start = CARD.indexOf("type Plan");
  const end = CARD.indexOf("export default");
  const part = (index: number) =>
    CARD.slice(start, end).replace(/\b(Plan|Props|money|PlanCard|PriceTable)\b/g, `$1${index}`);
  let source = CARD.slice(0, start);
  for (let index = 0; ; index += 1) {
    const next = source + part(index);
    if (next.length > COMPONENT_SOURCE_MAX) return source;
    source = next;
  }
}

/** Compiles `source`; a refusal would time something else. */
function compile(source: string): void {
  const result = compileComponent(source);
  if (result.status !== "compiled") throw new Error("The benchmark's component doesn't compile");
}

describe("a site's own component", () => {
  test("give one compiled before, as main keeps it by its source's hash", async ({ bench }) => {
    const source = longest();
    const kept = createRecentlyUsed<string>(20_000_000, (code) => code.length);
    kept.set(sha256(source), source);
    await measure(bench, "component-kept-longest", () => {
      if (kept.get(sha256(source)) === undefined) throw new Error("It wasn't kept");
    });
  });

  test("compile a usual one", async ({ bench }) => {
    await measure(bench, "component-compile", () => compile(CARD));
  });

  test("compile one as long as a source may be", async ({ bench }) => {
    const source = longest();
    await measure(bench, "component-compile-longest", () => compile(source));
  });
});
