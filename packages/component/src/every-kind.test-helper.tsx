import { defineCustomComponent, Link, Picture, RichText } from "@webforge/component";

const SIZES = [
  { value: "sm", label: "Small" },
  { value: "lg", label: "Large" },
] as const;

/** A component with every kind of field and every option the contract offers. */
export const everyKind = defineCustomComponent({
  label: "Every kind",
  place: "element",
  category: "My components",
  fields: {
    title: { kind: "text", label: "Title", help: "What it's called" },
    day: { kind: "text", label: "Day", inputType: "date" },
    shown: { kind: "toggle", label: "Shown", group: "style" },
    tone: { kind: "select", label: "Colour", options: SIZES, group: "content" },
    size: { kind: "slider", label: "Size", steps: SIZES, group: "style" },
    blurb: { kind: "richtext", label: "Description" },
    photo: { kind: "media", label: "Photo", help: "Beside the text" },
    more: { kind: "link", label: "More" },
    rows: {
      kind: "list",
      label: "Rows",
      itemLabel: "Row",
      fields: {
        caption: { kind: "text", label: "Caption", help: "Under it" },
        bold: { kind: "toggle", label: "Bold" },
        tone: { kind: "select", label: "Colour", options: SIZES },
        size: { kind: "slider", label: "Size", steps: SIZES },
        about: { kind: "richtext", label: "About" },
        face: { kind: "media", label: "Photo", help: "Of them" },
        page: { kind: "link", label: "Page" },
      },
      defaults: { caption: "New row", bold: false, tone: "sm", size: "lg", about: "" },
    },
  },
  defaults: {
    title: "Hello",
    day: "2026-12-24",
    shown: true,
    tone: "sm",
    size: "lg",
    blurb: "<p>Some <b>bold</b> text</p>",
    rows: [{ id: "1", caption: "One", bold: true, tone: "lg", size: "sm", about: "<p>Hi</p>" }],
  },
  render: ({ title, day, shown, tone, size, blurb, photo, more, rows }) => {
    // Each is typed as what its field may hold, not only as text.
    const choice: "sm" | "lg" = tone;
    const step: "sm" | "lg" = size;
    const on: boolean = shown;
    return (
      <div className={`${choice} ${step}`}>
        {on && title.toUpperCase()} {day}
        <RichText value={blurb} />
        <Picture value={photo} />
        <Link value={more}>More</Link>
        {rows.map((row) => (
          <div key={row.id} className={row.bold ? row.size : row.tone}>
            {row.caption.trim()}
            <RichText value={row.about} />
            <Picture value={row.face} />
            <Link value={row.page}>Page</Link>
          </div>
        ))}
      </div>
    );
  },
});
