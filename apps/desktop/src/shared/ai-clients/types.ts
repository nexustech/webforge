/** One step of a setup done by hand (#1245): what to do, and what it copies, if anything. */
type SetupStep = {
  readonly text: string;
  /** A command to run, shown with the step, with its copy button's words. */
  readonly command?: { readonly value: string; readonly copyLabel: string };
};

/** What an install by main came to: the client opened it, or it was shown in its folder; or not. */
type InstallStatus = "opened" | "shown" | "off" | "unknown" | "failed";

/**
 * A kind of AI app the person can pair (4.9, #980): how it connects, and what *Add AI app* shows
 * for it. One module each in this folder, listed in `AI_CLIENTS`; main's install for it, if it has
 * one, is in `main/ai-clients/`.
 */
export type AiClient<Id extends string = string> = {
  /** Stored as the paired app's kind, so never renamed. */
  readonly id: Id;
  /**
   * Whether it checks it's Webforge it talks to before it sends anything, as Claude Desktop's
   * extension does; Webforge then names it by that check, and keeps a proof for it. One that
   * doesn't is named by its own address (AIA-19), sends to whatever answers there, so its pairing
   * goes when the port moves (S27), and *Add AI app* says what that risks.
   */
  readonly verifiesServer: boolean;
  /** Its name in *Which app?*. */
  readonly label: () => string;
  /** The name it's given unless the person types another; empty for one with no name of its own. */
  readonly defaultName: () => string;
  /** What its setup comes to, in a line. */
  readonly hint: () => string;
  /**
   * Its setup by hand once it's paired (#1245), in numbered steps, each with what it copies: the
   * commands made from its `address`. In place of `steps` and `copy`.
   */
  readonly setup?: {
    readonly title: () => string;
    readonly steps: (address: string) => readonly SetupStep[];
  };
  /** The steps once it's paired: their title, and each one. */
  readonly steps?: { readonly title: () => string; readonly items: () => readonly string[] };
  /** Something to copy: its address, or a command made from it. */
  readonly copy?: {
    readonly label: () => string;
    readonly copyLabel: () => string;
    readonly value: (address: string) => string;
  };
  /** Main installs it for the person: its button, and what each outcome says for app `name`. */
  readonly install?: {
    readonly label: () => string;
    readonly said: (status: InstallStatus, name: string) => string;
  };
  /** A line under what it copies, for an app set up by hand: where it goes. */
  readonly note?: () => string;
};
