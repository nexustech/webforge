import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { type AssistantRequests, createAssistantMcpServer } from "./mcp-server.js";

const INFO = { name: "Webforge", version: "1.0.0" };

/**
 * A client of the assistant's own tools (6.9b), through an in-memory pair, each call asked of
 * `ask` as the window is, carrying `requests`.
 */
export async function assistantClient(
  ask: Parameters<typeof createAssistantMcpServer>[1],
  requests: AssistantRequests = { told: () => [] },
): Promise<{ readonly client: Client; close(): Promise<void> }> {
  const server = createAssistantMcpServer(INFO, ask, requests);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client(INFO);
  await client.connect(clientSide);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}
