/**
 * A field's select's own width beside its text (`fieldControlClass`): its padding, its edge and
 * the browser's arrow. At 80 px the page picker showed "My sit" of "My site" (#1769), so it's 33
 * to 37 px; 36 keeps the canvas toolbar's last fold inside 960 px with the starter's page shown.
 *
 * On its own, as `@webforge/editor-ui/select-chrome`, so the E2E tests' measure of a cut select
 * (`e2e/app/cut-text.ts`) takes the same number without loading React (#2050).
 */
export const FIELD_SELECT_CHROME_PX = 36;
