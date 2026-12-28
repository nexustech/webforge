import { defineCustomComponent, Picture, RichText } from "@webforge/component";

export default defineCustomComponent({
  label: "Price card",
  place: "section",
  fields: {
    title: { kind: "text", label: "Title" },
    tone: {
      kind: "select",
      label: "Colour",
      options: [
        { value: "plain", label: "Plain" },
        { value: "brand", label: "Brand" },
      ],
    },
    blurb: { kind: "richtext", label: "Description" },
    prices: {
      kind: "list",
      label: "Prices",
      itemLabel: "Price",
      fields: {
        name: { kind: "text", label: "Name" },
        price: { kind: "text", label: "Price" },
        photo: { kind: "media", label: "Photo" },
      },
      defaults: { name: "New price", price: "£0" },
    },
  },
  defaults: {
    title: "Our prices",
    tone: "plain",
    blurb: "<p>Everything is baked here each morning.</p>",
    prices: [{ id: "1", name: "Sourdough", price: "£4" }],
  },
  render: ({ title, tone, blurb, prices }) => (
    <section className={tone === "brand" ? "bg-primary p-8 text-primary-content" : "p-8"}>
      <h2 className="text-3xl font-bold">{title}</h2>
      <RichText value={blurb} />
      <ul>
        {prices.map((item) => (
          <li key={item.id}>
            <Picture value={item.photo} className="h-12 w-12 object-cover" />
            {item.name}: {item.price}
          </li>
        ))}
      </ul>
    </section>
  ),
});
