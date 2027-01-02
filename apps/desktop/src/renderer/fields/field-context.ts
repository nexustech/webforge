import type { TextEditor, TextEditorOptions } from "@webforge/engine";
import type { WebforgeApi } from "../../shared/webforge-api.js";
import type { EditorSession } from "../editor/editor-session.js";
import type { ItemRequests } from "../editor/window-services.js";
import type { ImagePickRequests } from "../media/index.js";
import type { PreferencesStore } from "../shell/preferences-store.js";
import type { CodeFactsSource } from "./code/use-code-facts.js";
import type { OneOffToOwn } from "./color/ColourField.js";

/** What the app's field renderers draw from (2.20, B5). */
export type FieldRendererContext = {
  /** The main process: Media's file picker, the canvas worker's classes (#668), Help (#2964). */
  readonly api: Pick<WebforgeApi, "media" | "canvas" | "help">;
  readonly session: EditorSession;
  /** The person's preferences: the colour field follows the editor level (R9). */
  readonly preferences: PreferencesStore;
  /** Requests to open the image picker from the canvas (*Edit* on an image, F-ED-25). */
  readonly imagePicks: ImagePickRequests;
  /** The item of a list whose row was asked for, from Site Check (#2942). */
  readonly itemToShow: ItemRequests;
  /**
   * Makes a rich text field's editor (the engine's `createTextEditor`, #2853): given, as the start
   * screen loads this area's code, for Settings, and must not load Puck's with it (#896).
   */
  readonly createTextEditor: (options: TextEditorOptions) => TextEditor;
  /** What the code fields read of the site besides the session, for their marks (#1223). */
  readonly code: Pick<CodeFactsSource, "allowListConfirmed" | "anchors">;
  /** How a colour field makes a one-off one of the person's colours (TC-3), where it can. */
  readonly toOwn?: OneOffToOwn | undefined;
};
