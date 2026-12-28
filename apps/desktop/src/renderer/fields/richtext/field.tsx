import type { FieldRenderer, FieldRendererProps } from "@webforge/editor-ui";
import type { FieldRendererContext } from "../field-context.js";
import { RichTextField } from "./RichTextField.js";

/** The Edit panel's rich text fields (#2853), linking to the site's own pages and sections. */
export const richTextField = ({
  session,
  createTextEditor,
}: Pick<FieldRendererContext, "session" | "createTextEditor">): FieldRenderer<"richtext"> =>
  function SessionRichTextField(props: FieldRendererProps<"richtext">) {
    return (
      <RichTextField
        {...props}
        createTextEditor={createTextEditor}
        currentSite={() => session.history.document.getState()}
        library={() => session.library}
      />
    );
  };
