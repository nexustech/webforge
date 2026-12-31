import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { netlifyEntries } from "../publish-entries.test-helper.js";

/** The rows of `netlify`'s calls (#3100): see `call-row.test-helper.ts`. */
export const netlifyRows: RowsOf<typeof ipcDomains.netlify> = {
  status: {
    nobodyWaits: "work behind the scenes",
    why: "Whether to offer Netlify's own page: without an answer, the form offers a pasted token",
  },
  signIn: { covered: netlifyEntries.signIn },
  cancelSignIn: { covered: netlifyEntries.cancelSignIn },
  forgetSignIn: {
    nobodyWaits: "a clean-up",
    why: "A sign-in the form no longer needs, which main also forgets as the app closes",
  },
  signInWithToken: { covered: netlifyEntries.signInWithToken },
  sites: { covered: netlifyEntries.sites },
  createSite: { covered: netlifyEntries.createSite },
  testSaved: { covered: netlifyEntries.testSaved },
  checkAccess: { covered: netlifyEntries.checkAccess },
  saveDestination: { covered: netlifyEntries.saveDestination },
};
