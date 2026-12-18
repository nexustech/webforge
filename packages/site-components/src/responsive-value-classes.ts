import { isResponsiveValue, type Responsive, resolveResponsive } from "@webforge/model";
import { DEVICES, mobileFirstClasses } from "./responsive-classes.js";

// Apart from responsive-classes.ts, so the calls it makes to mobileFirstClasses go through that
// module's exports, where responsive-classes.callers.test.ts watches them (#2196).

/**
 * The classes for a value that may differ per device (F-ED-4), mobile first: the Mobile value's
 * classes as they are, then Tablet's with `md:` and Desktop's with `lg:` where they differ from the
 * device before. A plain value gives its classes alone. `classesFor` maps one value to its
 * classes, e.g. a padding token to `py-16`; it must give every value classes of its own
 * (`space-y-0` for none, not nothing), so a larger device can undo a smaller one's.
 */
export function responsiveClasses<T>(
  value: Responsive<T>,
  classesFor: (value: T) => string,
): string {
  if (!isResponsiveValue(value)) {
    return classesFor(value);
  }
  return mobileFirstClasses(
    DEVICES.map((device) => {
      const classes = classesFor(resolveResponsive(value, device));
      return { device, classes: classes.split(/\s+/).filter((name) => name !== ""), same: classes };
    }),
  ).join(" ");
}
