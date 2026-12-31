import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import { assistantEntries } from "../assistant-entries.test-helper.js";
import type { RowsOf } from "../call-row.test-helper.js";

const COPILOT = "Signing in to GitHub, which Assistant Settings offers from #2867";

/** The rows of `assistant`'s calls (#3100): see `call-row.test-helper.ts`. */
export const assistantRows: RowsOf<typeof ipcDomains.assistant> = {
  status: { covered: assistantEntries.status },
  setEnabled: { covered: assistantEntries.setEnabled },
  deleteKeysLeft: { covered: assistantEntries.deleteKeysLeft },
  update: { covered: assistantEntries.update },
  signIn: { covered: assistantEntries.signIn },
  finishSignIn: { covered: assistantEntries.finishSignIn },
  gitHubCode: { notUsed: COPILOT },
  gitHubSignedIn: { notUsed: COPILOT },
  gitHubSignOut: { notUsed: COPILOT },
  cancelSignIn: { covered: assistantEntries.cancelSignIn },
  setKey: { covered: assistantEntries.setKey },
  models: { covered: assistantEntries.models },
  siteConsent: { covered: assistantEntries.siteConsent },
  setSiteConsent: { covered: assistantEntries.setSiteConsent },
  send: { covered: assistantEntries.send },
  draft: { covered: assistantEntries.draft },
  cancelDraft: {
    nobodyWaits: "a clean-up",
    why: "The dialog has closed, or asked for another: main ends the draft, and drops its answer",
  },
  stop: { covered: assistantEntries.stop },
  newConversation: { covered: assistantEntries.newConversation },
  openLink: { covered: assistantEntries.openLink },
  applyHeld: { covered: assistantEntries.applyHeld },
  answer: { covered: assistantEntries.answer },
  discardHeld: { covered: assistantEntries.discardHeld },
  conversation: { covered: assistantEntries.conversation },
};
