import {
  type ComponentsApi,
  componentsChannels,
  componentsEvents,
} from "../../shared/ipc/components.js";
import { type CallEntry, callsOf, type Listen } from "./call.js";

/** The preload's `components` domain (6.23): the site's own components, drawn. */
export const componentsApi = (call: CallEntry, listen: Listen): ComponentsApi => ({
  ...callsOf(call, componentsChannels),
  onSpoiled: (listener) => listen(componentsEvents.spoiled, listener),
});
