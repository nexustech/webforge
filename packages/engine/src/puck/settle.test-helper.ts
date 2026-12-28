import { act } from "react";

/** Lets Puck's effects and deferred dispatches run. */
export async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}
