import type { Subscribe } from "./call.js";

/**
 * A {@link Subscribe} for the preload's tests (#1986): it keeps each channel's listener, `emit`
 * sends that listener a message as main would, and the function it returns stops listening.
 */
export function fakeSubscribe() {
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const subscribe: Subscribe = (channel, listener) => {
    listeners.set(channel, listener);
    return () => {
      listeners.delete(channel);
    };
  };
  const emit = (channel: string, ...args: unknown[]) => listeners.get(channel)?.(...args);
  return { subscribe, listeners, emit };
}
