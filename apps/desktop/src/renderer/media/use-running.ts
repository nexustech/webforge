import { useCallback, useRef, useState } from "react";

/**
 * Whether a control's work is running, and how to run it (#2748): `run` runs `work` unless the last
 * is still going, which a second press while it imports would start again. A press that comes
 * before React has drawn the control as busy is turned away as well.
 */
export function useRunning(): readonly [
  running: boolean,
  run: (work: () => Promise<unknown>) => void,
] {
  const [running, setRunning] = useState(false);
  const going = useRef(false);
  const run = useCallback((work: () => Promise<unknown>) => {
    if (going.current) return;
    going.current = true;
    setRunning(true);
    void work().finally(() => {
      going.current = false;
      setRunning(false);
    });
  }, []);
  return [running, run];
}
