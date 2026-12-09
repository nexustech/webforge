import { eachElement, formServiceUnset, newsletterUnset } from "@webforge/model";
import { fieldValue, kindIn } from "@webforge/site-components/catalogue-data";
import { collectedBy } from "../collected.js";
import { elementPlace, exportedPlaces } from "../fields.js";
import type { CheckRule, Finding } from "../types.js";

/**
 * A form with nowhere to send its messages (F-CM-1, 3.7, X5): no form service in Site Settings,
 * Netlify Forms anywhere but a publish to Netlify (4.2), an address that isn't `https://`, or a
 * sign-up without its form address. A form is what a component declares it collects in the
 * catalogue (#1643): a message through the form service, or a sign-up to its own address. The
 * export draws it without an `action` and a disabled button, so a visitor's message can't be lost:
 * *Should fix* for an export, *Must fix* for publishing. Each finding says whether Site Settings
 * (`form: "service"`) or the sign-up's own element (`form: "newsletter"`) is where to fix it.
 */
export const formsRule: CheckRule = {
  id: "forms",
  level: "should",
  strictOnPublish: true,
  check: ({ site, host, catalogue }) => {
    const found: Finding[] = [];
    const exported = exportedPlaces(site);
    const service = formServiceUnset(site.settings.forms.service, host === "netlify");
    eachElement(
      site,
      (node, on) => {
        if (!exported(on)) return;
        const collects = collectedBy(catalogue, node);
        if (collects === undefined) return;
        const usesService = collects.what === "message";
        const unset = usesService
          ? service
          : // Its address as set, or its kind's default where it isn't, as `when` reads a field.
            newsletterUnset(
              fieldValue(node.props, collects.addressField, kindIn(catalogue, node.type)?.defaults),
            );
        if (unset === undefined) return;
        found.push({
          key: `${on}/${node.props.id}/form`,
          place: elementPlace({ on, node }),
          values: { reason: unset, form: usesService ? "service" : "newsletter" },
        });
      },
      { skipHidden: true },
    );
    return found;
  },
};
