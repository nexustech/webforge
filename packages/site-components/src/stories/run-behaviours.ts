import { BEHAVIOUR_SCRIPTS } from "../behaviours.js";
import type { BehaviourName } from "../schema.js";

/**
 * Runs `names`' behaviours on the story's page, as an exported page's `webforge.js` does (#1543):
 * in a story's `play`, for what only shows once a script has run, such as a Carousel's dots.
 * Stories run none otherwise, so each shows its component as it is without JavaScript.
 */
export function runBehaviours(...names: readonly BehaviourName[]): void {
  for (const name of names) new Function(BEHAVIOUR_SCRIPTS[name])();
}
