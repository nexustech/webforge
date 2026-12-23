import { isComponentMessageKey, t } from "@webforge/i18n/components";

/**
 * A message whose key is made at run time from the theme's schema (`theme.token.<path>`), if the
 * catalogue has it (the components', which holds the app's and the colour roles'): a test checks
 * every key the Theme tab and Theme Studio make.
 */
export const named = (key: string): string | undefined =>
  isComponentMessageKey(key) ? t(key) : undefined;
