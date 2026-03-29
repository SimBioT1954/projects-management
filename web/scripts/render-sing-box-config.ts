import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

type Args = {
  uri: string;
  configPath: string;
  envPath?: string;
  httpPort: number;
  socksPort: number;
};

function parseArgs(argv: string[]): Args {
  let uri = process.env.VLESS_URI ?? "";
  let configPath = process.env.SING_BOX_CONFIG_PATH ?? "";
  let envPath = process.env.AGENT_PROXY_ENV_PATH;
  let httpPort = Number(process.env.SING_BOX_HTTP_PORT ?? 2080);
  let socksPort = Number(process.env.SING_BOX_SOCKS_PORT ?? 2081);

  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    const next = argv[index + 1];
    if (value === "--uri" && next) {
      uri = next;
      index += 1;
    } else if (value === "--config-path" && next) {
      configPath = next;
      index += 1;
    } else if (value === "--env-path" && next) {
      envPath = next;
      index += 1;
    } else if (value === "--http-port" && next) {
      httpPort = Number(next);
      index += 1;
    } else if (value === "--socks-port" && next) {
      socksPort = Number(next);
      index += 1;
    }
  }

  if (!uri) {
    throw new Error("Missing VLESS URI. Pass --uri or set VLESS_URI.");
  }
  if (!configPath) {
    throw new Error("Missing config path. Pass --config-path or set SING_BOX_CONFIG_PATH.");
  }
  if (!Number.isFinite(httpPort) || !Number.isFinite(socksPort)) {
    throw new Error("Invalid proxy port.");
  }

  return {
    uri,
    configPath,
    envPath,
    httpPort,
    socksPort,
  };
}

function decodePath(value: string | null) {
  if (!value) {
    return "";
  }
  return decodeURIComponent(value);
}

function buildConfig(uri: string, httpPort: number, socksPort: number) {
  const parsed = new URL(uri);
  if (parsed.protocol !== "vless:") {
    throw new Error("URI must use the vless:// scheme.");
  }

  const uuid = parsed.username;
  if (!uuid) {
    throw new Error("VLESS URI is missing UUID.");
  }

  const server = parsed.hostname;
  const serverPort = Number(parsed.port || 443);
  const security = parsed.searchParams.get("security");
  const sni = parsed.searchParams.get("sni") || server;
  const transportType = parsed.searchParams.get("type") || "tcp";
  const host = parsed.searchParams.get("host");
  const path = decodePath(parsed.searchParams.get("path"));
  const flow = parsed.searchParams.get("flow");

  const outbound: Record<string, unknown> = {
    type: "vless",
    tag: "proxy",
    server,
    server_port: serverPort,
    uuid,
  };

  if (flow) {
    outbound.flow = flow;
  }

  if (security === "tls") {
    outbound.tls = {
      enabled: true,
      server_name: sni,
    };
  }

  if (transportType === "ws") {
    outbound.transport = {
      type: "ws",
      path: path || "/",
      headers: host ? { Host: host } : undefined,
    };
  }

  return {
    log: {
      level: "info",
    },
    inbounds: [
      {
        type: "mixed",
        tag: "mixed-in",
        listen: "127.0.0.1",
        listen_port: httpPort,
      },
      {
        type: "socks",
        tag: "socks-in",
        listen: "127.0.0.1",
        listen_port: socksPort,
      },
    ],
    outbounds: [
      outbound,
      {
        type: "direct",
        tag: "direct",
      },
      {
        type: "block",
        tag: "block",
      },
    ],
    route: {
      auto_detect_interface: true,
      final: "proxy",
    },
  };
}

function renderEnv(httpPort: number, socksPort: number) {
  return [
    `AGENT_HTTP_PROXY=http://127.0.0.1:${httpPort}`,
    `AGENT_HTTPS_PROXY=http://127.0.0.1:${httpPort}`,
    `AGENT_ALL_PROXY=socks5://127.0.0.1:${socksPort}`,
    "AGENT_NO_PROXY=127.0.0.1,localhost",
    "",
  ].join("\n");
}

const args = parseArgs(process.argv.slice(2));
const absoluteConfigPath = resolve(args.configPath);
mkdirSync(dirname(absoluteConfigPath), { recursive: true });
writeFileSync(absoluteConfigPath, `${JSON.stringify(buildConfig(args.uri, args.httpPort, args.socksPort), null, 2)}\n`);

if (args.envPath) {
  const absoluteEnvPath = resolve(args.envPath);
  mkdirSync(dirname(absoluteEnvPath), { recursive: true });
  writeFileSync(absoluteEnvPath, renderEnv(args.httpPort, args.socksPort));
}

console.log(`Wrote sing-box config to ${absoluteConfigPath}`);
if (args.envPath) {
  console.log(`Wrote agent proxy env to ${resolve(args.envPath)}`);
}
