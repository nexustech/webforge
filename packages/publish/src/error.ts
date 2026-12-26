// The error every publisher throws, with no client (`@webforge/publish/error`, #2884): main tells a
// failure by it from its start-up, while Netlify's client (`./light`) loads at its first use.

export { PublishError } from "./publisher.js";
