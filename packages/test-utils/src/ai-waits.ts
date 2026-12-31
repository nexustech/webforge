/**
 * The limits of the E2E test that outwaits an AI app's timeouts (#1252), short enough to wait out:
 * the MCP client's for an answer, main's for a command (`WEBFORGE_E2E_AI_COMMAND_WAIT`), and when
 * the person then chooses their files. In the real ones' order, which `ai-ipc.test.ts` holds both
 * to: past the 25 s after which Webforge's window says it's still waiting, the client's, then
 * main's. Each a few seconds after the last, for a slow runner.
 */
export const SHORT_AI_WAITS = { clientMs: 33_000, commandMs: 36_000, chosenMs: 38_000 } as const;
