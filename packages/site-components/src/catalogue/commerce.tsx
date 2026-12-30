import { t } from "@webforge/i18n/components";
import { httpsAddress } from "@webforge/model";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import { MARGIN_FIELD, marginClasses } from "../frame.js";
import {
  ENTRANCE_FIELDS,
  entranceAttributes,
  entranceBehaviours,
  entranceClasses,
  HOVER_FIELDS,
  hoverClasses,
} from "../motion.js";
import { useOnGround } from "../on-ground.js";
import { Picture, pictureField, pictureToDraw } from "../picture.js";
import { BUTTON_CLASSES } from "../typography.js";
import { ALIGNMENT_FIELD, BUTTON_ALIGN_CLASS, ITEMS_ALIGN_CLASS } from "./button.js";

/** The button to the payment page, drawn inside the element's own Background, which it goes by. */
function PayLink({
  className,
  link,
  describedBy,
  children,
}: {
  readonly className: string;
  readonly link: string | undefined;
  /** The ids of what says what's for sale. */
  readonly describedBy: readonly string[];
  readonly children: string;
}) {
  const button = useOnGround()(className);
  // On the canvas only, nowhere to pay yet: its text, drawn as a disabled button. Disabled until it
  // has a payment link, and said to be (2.15b), so it isn't taken for text that should be read at
  // full contrast.
  if (link === undefined) {
    return (
      <span className={`${button} btn-disabled`} aria-disabled="true">
        {children}
      </span>
    );
  }
  return (
    <a
      className={button}
      href={link}
      target="_blank"
      rel="noopener noreferrer"
      {...(describedBy.length === 0 ? {} : { "aria-describedby": describedBy.join(" ") })}
    >
      {children}
    </a>
  );
}

/**
 * A Buy button (F-CM-2, M1): what's for sale, its price, an image of it if there is one, and a
 * button to the payment page Stripe, PayPal or a shop gives: a plain link in a new tab, no script.
 * Its link is described by the price and the image, so a screen reader's list of links tells one
 * Buy button from another. Only an `https://` link is used. Without one the export leaves the
 * button out, rather than show one that does nothing; the canvas shows it disabled, and says what
 * to add.
 */
const buyButton = defineComponent({
  label: t("element.buyButton"),
  icon: "shopping-cart",
  // Its payment link, which Site Check checks (#1995).
  sells: { linkField: "link" },
  prices: ["price"],
  category: t("category.shop"),
  fields: {
    label: { kind: "text", label: t("field.buyLabel") },
    price: { kind: "text", label: t("field.price"), help: t("field.price.help") },
    image: pictureField(t("field.image")),
    link: {
      kind: "text",
      label: t("field.paymentLink"),
      help: t("field.paymentLink.help"),
      sensitive: true,
    },
    alignment: ALIGNMENT_FIELD,
    ...HOVER_FIELDS,
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  defaults: {
    label: t("starter.buyLabel"),
    price: t("starter.price"),
    link: "",
    alignment: "left",
  },
  behaviours: entranceBehaviours,
  render: ({ id, values, context }) => {
    const label = values.label.trim();
    const price = values.price.trim();
    const link = httpsAddress(values.link);
    const picture = pictureToDraw(values.image, context);
    const hint = link === undefined ? context.elementHint?.("paymentLink") : undefined;
    const button = `${BUTTON_CLASSES.primary}${hoverClasses(values, "button")}`;
    // What the link is for, after its text ("Buy now"): the price, and the image's alt text.
    const priceId = `${id}-price`;
    const imageId = `${id}-image`;
    const describedBy = [
      ...(price === "" ? [] : [priceId]),
      ...(picture === null ? [] : [imageId]),
    ];
    const showHint = hint !== undefined && hint !== null;
    return (
      <div
        className={`site-buy-button flex flex-col gap-3 ${ITEMS_ALIGN_CLASS[values.alignment]}${marginClasses(values.margin)}${entranceClasses(values)}`}
        {...entranceAttributes(values)}
      >
        {picture === null ? null : (
          <Picture
            {...picture}
            id={imageId}
            sizes="(min-width: 768px) 20rem, 100vw"
            className="h-auto w-full max-w-xs rounded-box"
          />
        )}
        {price === "" ? null : (
          <p className="font-heading text-lg font-semibold" id={priceId}>
            {price}
          </p>
        )}
        {label === "" || (link === undefined && !showHint) ? null : (
          <div className={`flex w-full ${BUTTON_ALIGN_CLASS[values.alignment]}`}>
            <PayLink className={button} link={link} describedBy={describedBy}>
              {label}
            </PayLink>
          </div>
        )}
        {showHint ? <p>{hint}</p> : null}
      </div>
    );
  },
});

/** The commerce family (2.11): selling from the site with a payment link, no shop of its own. */
export const commerceComponents: Readonly<Record<string, ComponentDef>> = {
  BuyButton: buyButton,
};
