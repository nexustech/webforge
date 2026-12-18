import { clientOf } from "../../shared/ai-clients/index.js";
import type { McpAddResult, McpInstallResult, McpStatus } from "../../shared/ipc/mcp.js";
import { mcpChannels } from "../../shared/ipc/mcp.js";
import type { ClientInstalls } from "../ai-clients/index.js";
import type { CallsFeature } from "../app-feature.js";
import { registerDomain } from "../ipc.js";
import { logFailure } from "../log.js";
import { MCP_HOST, MCP_PATH } from "./mcp-address.js";
import type { McpService } from "./mcp-service.js";

/** The address AI apps reach Webforge at on `port`. */
const addressAt = (port: number) => `http://${MCP_HOST}:${port}${MCP_PATH}`;

/** AI apps as the window shows them: the service's status, with each paired app. */
async function statusOf(service: McpService): Promise<McpStatus> {
  const [status, apps] = await Promise.all([service.status(), service.list()]);
  const connected = new Set(status.connected);
  return {
    enabled: status.enabled,
    address: status.port === null ? null : addressAt(status.port),
    moved: status.moved,
    apps: apps.map((app) => ({
      id: app.id,
      name: app.name,
      claimed: app.claimedAt !== null,
      connected: connected.has(app.id),
      unaskedUntil: status.unasked.get(app.id) ?? null,
    })),
  };
}

/** What AI apps' MCP calls work with (#2003). */
export type McpDeps = {
  readonly service: McpService;
  readonly installs: ClientInstalls;
};

/**
 * Registers the `mcp` IPC calls (4.9): AI apps on or off, paired, listed and removed, through
 * `service`; and installed in an app as its kind does, through `installs` (#980): Claude Desktop's
 * extension, VS Code's install link. A key leaves main once, in *Add AI app*'s answer, for the
 * person to copy; nothing of it is logged.
 */
export function mcpFeature(deps: McpDeps): CallsFeature {
  return {
    register(ipc, isTrustedSender) {
      const { service, installs } = deps;
      registerDomain(ipc, isTrustedSender, mcpChannels, {
        status: () => statusOf(service),
        setEnabled: async (enabled) => {
          try {
            await service.setEnabled(enabled);
          } catch (error) {
            // No free port, or the listener couldn't start: the status says it isn't listening.
            logFailure("Webforge could not turn AI apps on or off", error);
          }
          return statusOf(service);
        },
        setUnasked: async (id, minutes) => {
          service.setUnasked(id, minutes);
          return statusOf(service);
        },
        seenMoved: async () => {
          await service.seenMoved();
        },
        add: async (name, kind): Promise<McpAddResult> => {
          const status = await service.status();
          if (status.port === null) return { status: "off" };
          try {
            const pairing = await service.add(name, kind);
            if (pairing.status !== "paired") return { status: pairing.status };
            return {
              status: "paired",
              app: {
                id: pairing.app.id,
                name: pairing.app.name,
                claimed: false,
                connected: false,
                unaskedUntil: null,
              },
              key: pairing.key,
              address: addressAt(status.port),
            };
          } catch (error) {
            // The credential store couldn't keep the key (CredentialError): nothing is paired.
            logFailure("Webforge could not pair an AI app", error);
            return { status: "failed" };
          }
        },
        install: async (id): Promise<McpInstallResult> => {
          const { port } = await service.status();
          if (port === null) return { status: "off" };
          // Not listed: removed, or its key waited too long and it went.
          const app = (await service.list()).find((each) => each.id === id);
          const proof = app === undefined ? null : await service.proofOf(id);
          // A kind main doesn't install, such as an app set up by hand, is none it knows to
          // install.
          const install = app === undefined ? undefined : installs[clientOf(app.kind).id];
          if (app === undefined || proof === null || install === undefined)
            return { status: "unknown" };
          try {
            const outcome = await install.install({
              appId: id,
              address: addressAt(port),
              proof,
              pairedAt: app.pairedAt,
            });
            return { status: outcome };
          } catch (error) {
            // The extension couldn't be written, or nothing opens VS Code's link: not installed?
            logFailure("Webforge could not set up an AI app's connection", error);
            return { status: "failed" };
          }
        },
        remove: async (id) => {
          await service.remove(id);
          // What its install left goes too, such as an extension with its proof: whichever kind it
          // was, as an app paired before kinds were kept has none (#794).
          for (const install of Object.values(installs)) {
            await install
              .remove?.(id)
              .catch((error: unknown) =>
                logFailure("Webforge could not remove what an AI app's setup left", error),
              );
          }
          return statusOf(service);
        },
      });
    },
  };
}
