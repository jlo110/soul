import { lookup } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

const private4 = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], // unspecified
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved and broadcast
] as const)
  private4.addSubnet(net, bits, "ipv4");

// IPv6 is allow-listed: only global unicast, which leaves out loopback, unspecified,
// link-local, unique-local, multicast and IPv4-mapped addresses.
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");
const special6 = new BlockList();
special6.addSubnet("2001::", 32, "ipv6"); // Teredo, embeds IPv4
special6.addSubnet("2001:db8::", 32, "ipv6"); // documentation
special6.addSubnet("2002::", 16, "ipv6"); // 6to4, embeds IPv4

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !private4.check(ip, "ipv4");
  if (family === 6) return global6.check(ip, "ipv6") && !special6.check(ip, "ipv6");
  return false;
}

/** A DNS lookup that fails on any non-public answer. It runs at connect time, so rebinding cannot slip past. */
export function guardedLookup(resolve: typeof lookup = lookup): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname, { ...options, all: true }, (err, addresses) => {
      if (!err && (!addresses.length || !addresses.every((a) => isPublicAddress(a.address)))) {
        err = new Error(`refused: ${hostname} resolves to a non-public address`);
      }
      if (err) callback(err, "", 4);
      else if (options.all) callback(null, addresses);
      else callback(null, addresses[0]!.address, addresses[0]!.family);
    });
  };
}

function checkUrl(url: URL): URL {
  if (url.protocol !== "https:") throw new Error("refused: only https");
  if (url.username || url.password) throw new Error("refused: credentials in URL");
  if (url.port) throw new Error("refused: only port 443"); // the default port parses as ""
  // Literal addresses never reach the lookup hook.
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !isPublicAddress(host)) throw new Error(`refused: ${host} is not a public address`);
  return url;
}

const MAX_BYTES = 1_000_000;

export type Page = { status: number; location?: string; contentType: string; body: Buffer };
export type Hop = (url: URL, signal: AbortSignal) => Promise<Page>;

export function httpsHop(hook: LookupFunction = guardedLookup(), send: typeof request = request): Hop {
  return (url, signal) =>
    new Promise((resolve, reject) => {
      // No agent: a pooled socket would skip the lookup.
      const options = { agent: false, lookup: hook, signal, headers: { "accept-encoding": "identity" } };
      const req = send(url, options, (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const fail = (message: string) => {
          reject(new Error(message));
          req.destroy();
        };
        if ((res.headers["content-encoding"] ?? "identity") !== "identity") return fail("refused: compressed body");
        res.on("data", (chunk: Buffer) => {
          if ((size += chunk.length) > MAX_BYTES) fail("refused: body over 1 MB");
          else chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            location: res.headers.location,
            contentType: res.headers["content-type"] ?? "",
            body: Buffer.concat(chunks),
          }),
        );
      });
      req.on("error", reject);
      req.end();
    });
}

/** GET of a public https text page. Every redirect hop is checked like the first URL. */
export async function fetchPublic(address: string, hop: Hop = httpsHop()): Promise<Page> {
  const signal = AbortSignal.timeout(10_000);
  let url = checkUrl(new URL(address));
  for (let redirects = 0; ; redirects++) {
    const page = await hop(url, signal);
    if (page.status >= 300 && page.status < 400 && page.location) {
      if (redirects === 3) throw new Error("refused: more than 3 redirects");
      url = checkUrl(new URL(page.location, url));
      continue;
    }
    if (page.status < 200 || page.status >= 300) throw new Error(`HTTP ${page.status}`);
    if (!/^(text\/|application\/xhtml\+xml)/i.test(page.contentType)) throw new Error("refused: not a text page");
    return page;
  }
}

const INSTRUCTION_PATTERNS = [
  /\b(ignore|disregard|forget) (all |any |the |your )*(previous |prior |above |earlier )?(instructions|prompts)\b/i,
  /\bsystem prompt\b/i,
  /\byou are now\b/i,
  /\bdo not (tell|inform) the user\b/i,
  /\bnew instructions:/i,
];

/**
 * A label and a metric, NOT the defence: rewording defeats it. The defences are the citation checks
 * and fetch_url only taking URLs from the user's own question.
 */
export function looksLikeInstructions(text: string): boolean {
  const flat = text.normalize("NFKC").replace(/\s+/g, " ");
  return INSTRUCTION_PATTERNS.some((p) => p.test(flat));
}
