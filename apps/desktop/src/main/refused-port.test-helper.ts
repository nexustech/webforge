import { Server } from "node:net";
import { vi } from "vitest";

/**
 * Makes the first port a listener reports be 6000, which browsers and `fetch` refuse (#1492): what
 * `listen(0)` can be given where the system's dynamic port range starts at 1024, as Docker Desktop,
 * WSL or Hyper-V set it. The listener is really on another port. Undone by `vi.restoreAllMocks()`.
 */
export function refuseFirstPort(): void {
  const real = Server.prototype.address;
  let first = true;
  vi.spyOn(Server.prototype, "address").mockImplementation(function (this: Server) {
    const address = Reflect.apply(real, this, []) as ReturnType<Server["address"]>;
    if (!first || address === null || typeof address === "string") return address;
    first = false;
    return { ...address, port: 6000 };
  });
}
