import type { CommandId } from "../shell/command-ids.js";

/**
 * An id that is NOT a command's, for a test of what happens to one that names nothing: a registry
 * asked to run or update a command it doesn't have, say (#2002). Every other test names a real
 * command (`COMMAND_IDS`) or a family's made id (`page.goto.home`): this isn't the way round the
 * type, and its `unknown.` prefix keeps it from ever being one.
 */
export function testCommandId(name: string): CommandId {
  // The one cast: a made-up id, so the code that refuses one can be tested.
  return `unknown.${name}` as CommandId;
}
