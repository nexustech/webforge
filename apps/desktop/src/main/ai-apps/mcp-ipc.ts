import { clientOf } from "../../shared/ai-clients/index.js";
import { UNLISTED_APP_ID } from "../../shared/ipc/ai.js";
import type { McpAddResult, McpInstallResult, McpStatus } from "../../shared/ipc/mcp.js";
import { mcpChannels } from "../../shared/ipc/mcp.js";
import type { ClientInstalls } from "../ai-clients/index.js";
import type { CallsFeature } from "../app-feature.js";
import { registerDomain } from "../ipc.js";
import { logFailure } from "../log.js";
import { type OpenProject, withProject } from "../with-site.js";
import type { PairedApp } from "./ai-apps.js";
import { mcpAddress } from "./mcp-address.js";
import type { McpService } from "./mcp-service.js";

/**
 * Where `app` connects on `port`: its own address, whose id names it, for one that connects
 * directly; the server's for a bridge, which names its app by the challenge (AIA-19).
 */
const addressOf = (app: PairedApp, port: number) =>
  mcpAddress(port, clientOf(app.kind).verifiesServer ? undefined : app.id);

/**
 * The address `app`'s row shows (#2665): its own, while `port` listens, for one that connects
 * directly; none for a bridge, whose extension holds the server's.
 */
const rowAddressOf = (app: PairedApp, port: number | null) =>
  port === null || clientOf(app.kind).verifiesServer ? null : addressOf(app, port);

/** AI apps as the window shows them: the service's status, with each paired app. */
async function statusOf(service: McpService): Promise<McpStatus> {
  const [status, apps] = await Promise.all([service.status(), service.list()]);
  const connected = new Set(status.connected);
  return {
    enabled: status.enabled,
    address: status.port === null ? null : mcpAddress(status.port),
    moved: status.moved,
    apps: apps.map((app) => ({
      id: app.id,
      name: app.name,
      claimed: app.claimedAt !== null,
      connected: connected.has(app.id),
      unasked: status.unasked.has(app.id),
      addedWithKey: app.addedWithKey === true,
      address: rowAddressOf(app, status.port),
    })),
    unlisted: connected.has(UNLISTED_APP_ID),
  };
}

/** What AI apps' MCP calls work with (#2003). */
export type McpDeps = {
  readonly service: McpService;
  readonly installs: ClientInstalls;
  /** The open site: whether a tick's opening is still its own (R6), and its project id. */
  readonly site: OpenProject;
};

/**
 * Registers the `mcp` IPC calls (4.9): AI apps on or off, paired, listed and removed, through
 * `service`; and installed in an app as its kind does, through `installs` (#980): Claude Desktop's
 * extension, VS Code's install link. No app has a key (AIA-19); nothing of a pairing is logged.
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
        // For the opening the window was loaded for only (R6): a tick never lands on a site
        // opened meanwhile, which the person never ticked.
        setUnasked: withProject(deps.site, async (projectId, id, on) => {
          try {
            await service.setUnasked(id, projectId, on);
          } catch (error) {
            // AI apps' file couldn't be written: the box stays as it was, and says so.
            logFailure("Webforge could not save whether an AI app works without asking", error);
            return { status: "failed" as const, reason: "unknown" as const };
          }
          return statusOf(service);
        }),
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
                unasked: false,
                addedWithKey: false,
                address: rowAddressOf(pairing.app, status.port),
              },
              address: addressOf(pairing.app, status.port),
            };
          } catch (error) {
            // The credential store couldn't keep the proof (CredentialError): nothing is paired.
            logFailure("Webforge could not pair an AI app", error);
            return { status: "failed" };
          }
        },
        install: async (id): Promise<McpInstallResult> => {
          const { port } = await service.status();
          if (port === null) return { status: "off" };
          // Not listed: removed.
          const app = (await service.list()).find((each) => each.id === id);
          if (app === undefined) return { status: "unknown" };
          const client = clientOf(app.kind);
          const proof = client.verifiesServer ? await service.proofOf(id) : null;
          // A kind main doesn't install, such as an app set up by hand, is none it knows to
          // install; nor is a bridge with no proof to check the server by.
          const install = installs[client.id];
          if (install === undefined || (client.verifiesServer && proof === null))
            return { status: "unknown" };
          try {
            const outcome = await install.install({
              appId: id,
              address: addressOf(app, port),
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
