import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach } from "vitest";
import type { FakeTurn, ModelRequest } from "./fake-runtime-process.test-helper.js";

/**
 * The model behind {@link fakeRuntime}'s sessions (6.37c), which `answer` plays in the test itself,
 * given each call's number, from 1, and what it was sent. Closed as the test ends.
 */
export async function fakeModel(
  answer: (call: number, request: ModelRequest) => FakeTurn | Promise<FakeTurn>,
) {
  /** What it was sent at each call, oldest first. */
  const requests: ModelRequest[] = [];
  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part);
    const body: ModelRequest = JSON.parse(Buffer.concat(parts).toString("utf8"));
    requests.push(body);
    response.end(JSON.stringify(await answer(requests.length, body)));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  open.push(server);
  const { port } = server.address() as AddressInfo;
  return { address: `http://127.0.0.1:${port}/`, requests };
}

const open: Server[] = [];
afterEach(() => {
  for (const server of open.splice(0)) {
    server.close();
    server.closeAllConnections();
  }
});
