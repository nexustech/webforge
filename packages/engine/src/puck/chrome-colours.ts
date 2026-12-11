/**
 * The canvas chrome's own colours, which no editor token gives (#1975): the marks on elements that
 * say something about them, and the badges and chips with them. Kept in one place, so a change to
 * one is a change everywhere it's drawn.
 */
export const CHROME_COLOURS = {
  /** The *Not published* badge's label (#1512). */
  unpublished: "#334155",
  /** An element with a note: its dashed outline (UX-17). */
  note: "#f59e0b",
  /** An element whose text holds an example: its dotted outline and its *Example* chip (#1228). */
  example: "#7c3aed",
  /** A grip's value while it's dragged, over the canvas. */
  readout: "#1f1f1f",
  /** Text on the chrome's filled badges and chips. */
  onFill: "#fff",
  /**
   * The editor's primary colour where its tokens haven't reached the canvas (a test without the
   * editor's CSS): the light theme's, as `theme.css` has it.
   */
  primary: "#0a6fb7",
  /** Text on the primary colour where its tokens haven't reached the canvas: the light theme's. */
  primaryForeground: "#ffffff",
} as const;

/**
 * The tints of margins and padding (SP-3): see-through on the spacing overlay, which shows the
 * element through them, and solid on the grips, which must be strong enough to grab.
 */
export const SPACING_TINTS = {
  margin: { overlay: "rgba(246, 178, 107, 0.55)", grip: "#e8913a" },
  padding: { overlay: "rgba(147, 196, 125, 0.55)", grip: "#5f9e45" },
} as const;
