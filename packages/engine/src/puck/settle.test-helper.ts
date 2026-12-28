import { act } from "react";

/** Waits for what Puck draws, and what the engine finds after it, to be done. */
export async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}
