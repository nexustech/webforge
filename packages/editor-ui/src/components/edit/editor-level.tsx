import { createContext, type ReactNode, useContext } from "react";

/** The editor's level (F-ED-11): Simple shows sizes and words, Advanced the values behind them. */
export type EditorLevel = "simple" | "advanced";

const EditorLevelContext = createContext<EditorLevel>("simple");

/**
 * Tells the fields and panels inside it the editor's level. The app sets it once, from the
 * person's preference; without it, the level is Simple.
 */
export function EditorLevelProvider({
  level,
  children,
}: {
  readonly level: EditorLevel;
  readonly children: ReactNode;
}) {
  return <EditorLevelContext value={level}>{children}</EditorLevelContext>;
}

/** The editor's level given to this part of the tree ({@link EditorLevelProvider}): Simple by default. */
export function useEditorLevel(): EditorLevel {
  return useContext(EditorLevelContext);
}
