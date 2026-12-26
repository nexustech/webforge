import { Server } from "node:net";
import { vi } from "vitest";

/** The longest run of ports browsers refuse, which Windows can give one after another (#2931). */
export const REFUSED_IN_A_ROW: readonly number[] = [6665, 6666, 6667, 6668, 6669];

/**
 * Makes the first ports listeners report be {@link REFUSED_IN_A_ROW}, one each time `address()` is
 * read, which browsers and `fetch` refuse (#1492): what `listen(0)` can be given where the system's
 * dynamic port range starts at 1024, as Docker Desktop, WSL or Hyper-V set it. The listeners are
 * really on other ports. Undone by `vi.restoreAllMocks()`.
 */
export function refuseFirstPorts(): void {
  const real = Server.prototype.address;
  const refused = [...REFUSED_IN_A_ROW];
  vi.spyOn(Server.prototype, "address").mockImplementation(function (this: Server) {
    const address = Reflect.apply(real, this, []) as ReturnType<Server["address"]>;
    if (address === null || typeof address === "string") return address;
    return { ...address, port: refused.shift() ?? address.port };
  });
}
