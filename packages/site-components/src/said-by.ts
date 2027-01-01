import type { When } from "./component-facts.js";
import { type HidingParent, holdsWhen } from "./hidden-fields.js";

/**
 * The text fields of a component that say what somebody said, and who (#1228, #1533): a testimonial's,
 * a Quote's. One a generated change writes is always marked as an example, whatever it says, as only
 * the person knows whether anybody said it. Published as real, a made-up one is a fake review.
 */
export type SaidBy = {
  readonly fields: readonly string[];
  /** Its own samples read as real ones, so a new one an AI adds has those marked too. */
  readonly samplesAreExamples?: true | undefined;
  /**
   * Only while these values hold, its own or, with `of: "parent"`, those of the element holding it
   * (#3142): a Carousel's slides are somebody's words in its Testimonials layout.
   */
  readonly when?: When | undefined;
  readonly of?: "parent" | undefined;
};

/** What {@link saidFieldsOf} reads of a component. */
type Saying = {
  readonly saidBy?: SaidBy | undefined;
  readonly defaults?: Readonly<Record<string, unknown>> | undefined;
};

/**
 * The fields of `component` that say what somebody said, with its `values`, in `parent`: none
 * without the parent its declaration asks about. React-free, as `hiddenFieldsOf` is.
 */
export function saidFieldsOf(
  { saidBy, defaults }: Saying,
  values: Readonly<Record<string, unknown>>,
  parent: HidingParent | undefined,
): readonly string[] {
  if (saidBy === undefined) return [];
  if (saidBy.when !== undefined && holdsWhen(saidBy, values, defaults, parent) !== true) return [];
  return saidBy.fields;
}

/** `node`, which holds another, as {@link saidFieldsOf} and `hiddenFieldsOf` read what holds one. */
export const asParent = (
  component: Saying | undefined,
  { type, props }: { readonly type: string; readonly props: Readonly<Record<string, unknown>> },
): HidingParent => ({ type, values: { ...component?.defaults, ...props } });
