import type { FieldRenderer, FieldRendererProps } from "@webforge/editor-ui";
import { createElement } from "react";
import { CodeField } from "./CodeField.js";
import type { CodeFactsSource } from "./use-code-facts.js";

/** What the code fields need besides their props: the open site, for suggestions and marks. */
export type CodeFieldContext = CodeFactsSource;

/** The code fields (#1223): the Edit panel's, and Settings' Custom Code. */
export const codeField = (context: CodeFieldContext): FieldRenderer<"code"> =>
  function SiteCodeField(props: FieldRendererProps<"code">) {
    return createElement(CodeField, { ...props, source: context });
  };
