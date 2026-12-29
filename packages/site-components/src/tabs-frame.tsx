import type { ComponentProps, ReactNode } from "react";
import { useByText } from "./box-text.js";
import { TITLE_CLASSES } from "./typography.js";

/**
 * The tab the script copies for each panel. Its text is at full strength: daisyUI fades a tab not
 * chosen below WCAG AA's contrast. The chosen one is underlined (tabs-border) and says so
 * (aria-selected). In the page's text colour, or in that of the text around it where it has another
 * or a Text colour was chosen (#2974).
 */
function TabButton() {
  const text = useByText(({ colour, chosen }) =>
    colour === "page" && !chosen ? "text-base-content" : "text-inherit",
  );
  return <button type="button" role="tab" className={`tab tab-active ${text}`} />;
}

/**
 * The markup `webforge.js`'s "tabs" behaviour reads, round any panels, each drawn with
 * {@link tabPanel}. Called, not drawn as a component, for the reason `carouselFrame` is.
 */
export const tabsFrame = ({
  className = "",
  attributes = {},
  children,
}: {
  /** Classes beside its own: its space outside. */
  readonly className?: string;
  readonly attributes?: ComponentProps<"div">;
  readonly children: ReactNode;
}) => (
  <div
    className={`site-tabs${className === "" ? "" : ` ${className}`}`}
    data-wf-tabs=""
    {...attributes}
  >
    {/* Filled and shown by the script. */}
    <div className="tabs tabs-border mb-6" role="tablist" data-wf-tabs-list="" hidden />
    <template data-wf-tab-button="">
      <TabButton />
    </template>
    {children}
  </div>
);

/**
 * What takes the space off below a panel once the script shows one at a time, by the role it gives
 * each: one not chosen has no height but would keep its margin, and move the next ones down.
 */
const ONE_AT_A_TIME = "[&[role=tabpanel]]:mb-0";

/**
 * One panel of {@link tabsFrame}: its label, which the script makes its tab of, over what's in it.
 * No look of its own: what isn't chosen is hidden "until found", which leaves a border or a padding
 * of the panel's to see. They go on a box in it.
 */
export const tabPanel = ({
  id,
  label,
  labelAs: Label = "h3",
  children,
}: {
  readonly id: string;
  readonly label: ReactNode;
  /** `p` where a heading might be out of its order on the page. */
  readonly labelAs?: "h3" | "p";
  readonly children: ReactNode;
}) => (
  <section className={`site-tab space-y-4 ${ONE_AT_A_TIME}`} id={id} data-wf-tab="">
    <Label className={TITLE_CLASSES.small} data-wf-tab-label="">
      {label}
    </Label>
    {children}
  </section>
);
