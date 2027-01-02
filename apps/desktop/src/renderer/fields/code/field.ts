import type { FieldRenderer, FieldRendererProps } from "@webforge/editor-ui";
import { createElement } from "react";
import { CodeField } from "./CodeField.js";
import type { CodeFactsSource } from "./use-code-facts.js";

/** The code fields (#1223): the Edit panel's, and Settings' Custom Code. */
export const codeField = (source: CodeFactsSource): FieldRenderer<"code"> =>
  function SiteCodeField(props: FieldRendererProps<"code">) {
    return createElement(CodeField, { ...props, source });
  };
