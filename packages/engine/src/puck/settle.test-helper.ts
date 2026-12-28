import { act } from "react";

/** Lets Puck's effects and deferred dispatches run, for `ms`. */
export async function settle(ms = 20): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}
