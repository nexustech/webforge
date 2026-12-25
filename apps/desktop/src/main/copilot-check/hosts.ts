// THE CHECK (#2865): never merges. Which addresses the runtime contacts, seen in three ways.
import { spawn } from "node:child_process";
import { createServer, request as httpRequest } from "node:http";
import { connect, type Socket } from "node:net";
import { join } from "node:path";

export type SeenBy = "asked" | "proxy" | "model-request";

/** Host names, and which way each was seen. */
export function createHosts() {
  const seen = new Map<string, Set<SeenBy>>();
  return {
    add(host: string, by: SeenBy) {
      const name = /^[a-z0-9.-]{1,100}(:\d{1,5})?$/i.test(host)
        ? host.toLowerCase()
        : "(unreadable)";
      const plain = name.replace(/:443$/, "");
      seen.set(plain, (seen.get(plain) ?? new Set()).add(by));
    },
    list: () => [...seen].map(([host, by]) => ({ host, seenBy: [...by].sort() })),
  };
}
export type Hosts = ReturnType<typeof createHosts>;

/**
 * A pass-through proxy on this computer: it sees the name of each host and nothing inside, as the
 * connection stays sealed end to end. `to` says where a connection goes: a rehearsal's all go to
 * the made-up GitHub, on this computer.
 */
export async function startProxy(
  hosts: Hosts,
  to: (host: string, port: number) => { readonly host: string; readonly port: number },
) {
  const sockets = new Set<Socket>();
  const keep = (socket: Socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    return socket;
  };
  const server = createServer((request, response) => {
    // Plain http: named, and passed on.
    const url = URL.canParse(request.url ?? "") ? new URL(request.url ?? "") : undefined;
    if (url === undefined) {
      response.writeHead(400).end();
      return;
    }
    hosts.add(url.host, "proxy");
    const target = to(url.hostname, Number(url.port || 80));
    const onward = httpRequest(
      {
        ...target,
        path: url.pathname + url.search,
        method: request.method,
        headers: request.headers,
      },
      (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(response);
      },
    );
    onward.on("error", () => response.writeHead(502).end());
    request.pipe(onward);
  });
  server.on("connection", keep);
  server.on("connect", (request, client: Socket, head: Buffer) => {
    const [name = "", port = "443"] = (request.url ?? "").split(":");
    hosts.add(request.url ?? "", "proxy");
    const onward = keep(
      connect({ ...to(name, Number(port)) }, () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length > 0) onward.write(head);
        onward.pipe(client);
        client.pipe(onward);
      }),
    );
    onward.on("error", () => client.destroy());
    client.on("error", () => onward.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return {
    port,
    close: () => {
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}

/** An address the record may hold: a public one, or that it's on this computer or its network. */
function addressOf(remote: string): string {
  const near =
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[(::1|f[cde][0-9a-f]*:.*)\])/i;
  const [port = ""] = /:\d+$/.exec(remote) ?? [];
  return near.test(remote) ? `(this computer or its network)${port}` : remote;
}

/**
 * Windows' own list of the connections that a program and those it starts have open, read about
 * once a second: those that don't go to our proxy are what the other two ways can't explain.
 * Started early, as PowerShell can take many seconds to; it looks once `watch` names the programs.
 */
export function createWatcher() {
  const other = new Set<string>();
  let explained = "";
  let looks = 0;
  let sawProxy = false;
  let udp = false;
  let looked: () => void = () => undefined;
  const firstLook = new Promise<void>((resolve) => {
    looked = resolve;
  });
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
$search = New-Object Management.ManagementObjectSearcher('SELECT ProcessId,ParentProcessId FROM Win32_Process')
$null = $search.Get().Count
$own = @([Console]::In.ReadLine().Split(',') | ForEach-Object { [int]$_ })
while (Get-Process -Id ${process.pid}) {
  $parents = @{}
  foreach ($one in $search.Get()) { $parents[[int]$one.ProcessId] = [int]$one.ParentProcessId }
  $all = New-Object 'Collections.Generic.HashSet[int]'
  $own | ForEach-Object { $null = $all.Add($_) }
  do {
    $before = $all.Count
    foreach ($id in @($parents.Keys)) { if ($all.Contains($parents[$id])) { $null = $all.Add($id) } }
  } while ($all.Count -gt $before)
  foreach ($line in (netstat.exe -ano)) {
    $part = $line.Trim() -split '\\s+'
    if ($part.Count -lt 4) { continue }
    if (-not $all.Contains([int]$part[-1])) { continue }
    if ($part[0] -eq 'UDP') { 'U' } elseif ($part[0] -eq 'TCP') { 'C ' + $part[2] }
  }
  'L'
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 400
}`;
  const shell = spawn(
    join(process.env.SystemRoot ?? "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { stdio: ["pipe", "pipe", "ignore"], windowsHide: true },
  );
  shell.on("error", () => undefined);
  shell.stdin.on("error", () => undefined);
  let rest = "";
  shell.stdout.setEncoding("utf8");
  shell.stdout.on("data", (part: string) => {
    const lines = (rest + part).split(/\r?\n/);
    rest = lines.pop() ?? "";
    for (const line of lines) {
      if (line === "L") {
        looks += 1;
        looked();
      } else if (line === "U") udp = true;
      else if (line === `C ${explained}`) sawProxy = true;
      else if (line.startsWith("C ") && !line.endsWith(":0")) other.add(addressOf(line.slice(2)));
    }
  });
  return {
    /** Begins, and waits for the first look, for a minute at most. */
    watch: async (pids: readonly number[], proxyPort: number) => {
      explained = `127.0.0.1:${proxyPort}`;
      shell.stdin.write(`${pids.join(",")}\n`);
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 60_000);
      });
      await Promise.race([firstLook, late]);
      clearTimeout(timer);
    },
    /**
     * `works`: it looked, and saw the runtime's connection to our proxy. `udp`: a program had a UDP
     * socket, whose far end Windows doesn't list.
     */
    result: () => ({ works: looks > 0 && sawProxy, looks, unexplained: [...other].sort(), udp }),
    close: () => void shell.kill(),
  };
}
export type Connections = ReturnType<ReturnType<typeof createWatcher>["result"]>;
