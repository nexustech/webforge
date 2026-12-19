import { isIPv4 } from "node:net";
import { type NetworkInterfaceInfo, networkInterfaces } from "node:os";
import { e2eSwitch } from "./e2e-hooks.js";

/** A private IPv4 address (RFC 1918): one a home or office network gives its devices. */
const PRIVATE = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/;

/** This computer (127.0.0.0/8) or a link-local IPv4 address (169.254.0.0/16), as a network with no router gives. */
const LOOPBACK_OR_LINK_V4 = /^(?:127\.|169\.254\.)/;

/** This computer (`::1`), or a link-local (fe80::/10) or unique local (fc00::/7) IPv6 address. */
const LOCAL_V6 = /^(?:::1$|fe[89ab][0-9a-f]:|f[cd][0-9a-f]{2}:)/;

/**
 * The names a home or office network gives its computers: mDNS's `.local`, the routers' `.lan`
 * and `.home`, `.home.arpa` (RFC 8375) and `.internal` (ICANN, 2024). None is on the internet.
 */
const LOCAL_NAME = /\.(?:local|lan|home|home\.arpa|internal)$/;

/** A name with no dot, as a router gives a computer on its network (`my-mac`), `localhost` too. */
const SINGLE_LABEL = /^[a-z0-9-]+$/;

/**
 * Whether `url` is on this computer or its local network, by its host alone (#2650): a loopback,
 * private or link-local address, IPv4 or IPv6, or a name only a local network gives. The name
 * isn't looked up: a server on the network that has an internet name counts as on the internet.
 * Wider than {@link localNetworkAddress}'s test, which is for a phone, on IPv4 only. Not for
 * whether a key may go over plain `http:` or consent is needed: that's this computer only
 * (`isLoopback` in `assistant/chat-client.ts`).
 */
export function onLocalNetwork(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.replace(/\.$/, "");
  } catch {
    return false;
  }
  // The URL parser only takes a bracketed host that is an IPv6 address.
  if (host.startsWith("[")) return LOCAL_V6.test(host.slice(1, -1));
  if (isIPv4(host)) return PRIVATE.test(host) || LOOPBACK_OR_LINK_V4.test(host);
  return LOCAL_NAME.test(host) || SINGLE_LABEL.test(host);
}

/**
 * Adapters that aren't the computer's own Wi-Fi or Ethernet, by name on Windows, macOS and Linux:
 * containers and virtual machines (Docker, WSL, Hyper-V, VirtualBox, VMware, Parallels, libvirt)
 * and VPNs (WireGuard, Tailscale, ZeroTier, OpenVPN's TAP and TUN, PPP). A phone can't reach the
 * preview there, and a VPN's other computers could (S9).
 */
const VIRTUAL =
  /docker|^br-|^veth|^virbr|vethernet|hyper-v|wsl|virtualbox|vboxnet|vmware|vmnet|parallels|^vnic|^utun|^tun|^tap|^ppp|wireguard|^wg|tailscale|zerotier|^zt|openvpn|nordlynx|vpn/i;

/** The computer's own Wi-Fi or Ethernet, by name: chosen before any other adapter. */
const PHYSICAL = /wi-?fi|wireless|wlan|^wl|ethernet|^eth|^en/i;

/**
 * This computer's address on its local network, for a phone to open the preview at (3.2): a private
 * IPv4 address on its Wi-Fi or Ethernet first, never a virtual adapter's or a VPN's (S9). None when
 * it has none, on no network or only a public one: the preview is never offered there, where
 * strangers could reach it.
 */
export function localNetworkAddress(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
): string | undefined {
  const candidates = Object.entries(interfaces)
    .filter(([name]) => !VIRTUAL.test(name))
    .flatMap(([name, each]) =>
      (each ?? [])
        .filter((info) => info.family === "IPv4" && !info.internal && PRIVATE.test(info.address))
        .map((info) => ({ name, address: info.address })),
    );
  return (candidates.find(({ name }) => PHYSICAL.test(name)) ?? candidates[0])?.address;
}

/** Whether `address` is still one of this computer's: a phone preview there stops once it isn't. */
export function hasAddress(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
  address: string,
): boolean {
  return Object.values(interfaces).some((each) => each?.some((info) => info.address === address));
}

/**
 * Where a phone preview listens: {@link localNetworkAddress} from this computer's adapters, as they
 * are when it starts. In an unpackaged app launched with `WEBFORGE_E2E_PHONE=1`, as the E2E tests
 * launch it, `127.0.0.1` instead: nothing the tests start listens beyond this computer, so Windows
 * Firewall doesn't ask about each worktree's Electron (#748). Never in the installed app, nor in
 * `pnpm dev`.
 */
export function phoneAddressFor(
  packaged: boolean,
  env: NodeJS.ProcessEnv = process.env,
  interfaces: () => NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces,
): () => string | undefined {
  if (e2eSwitch("phone", packaged, env)) return () => "127.0.0.1";
  return () => localNetworkAddress(interfaces());
}
