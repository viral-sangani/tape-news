"use node";

// Fetch a publisher page once and pull out the article text and its share image.
// Uses node:dns and undici, so only "use node" modules can import it.

import dns from "node:dns";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { Agent, fetch as undiciFetch } from "undici";

const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

const MAX_REDIRECTS = 4;

/** Structural check: only globally routable unicast addresses are allowed. */
export function isPublicAddress(ip: string): boolean {
  try {
    let addr: ipaddr.IPv4 | ipaddr.IPv6 = ipaddr.parse(ip);
    if (addr.kind() === "ipv6") {
      const v6 = addr as ipaddr.IPv6;
      if (v6.isIPv4MappedAddress()) addr = v6.toIPv4Address();
      else if (v6.parts.slice(0, 6).every((p) => p === 0)) {
        // Deprecated IPv4-compatible form (::a.b.c.d) still embeds an IPv4 target.
        const [hi, lo] = v6.parts.slice(6);
        addr = ipaddr.IPv4.parse(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
      }
    }
    return addr.range() === "unicast";
  } catch {
    return false;
  }
}

/**
 * The connection's own DNS lookup rejects non-public answers, so the checked address is the
 * connected address. A DNS rebind between the check and the fetch cannot slip through.
 */
const safeAgent = new Agent({
  connect: {
    lookup: (hostname, options, callback) => {
      dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
        if (err) return callback(err, "", 4);
        const list = addresses as dns.LookupAddress[];
        if (!list.length || !list.every((a) => isPublicAddress(a.address))) {
          return callback(new Error(`blocked non-public host ${hostname}`), "", 4);
        }
        if ((options as dns.LookupOptions).all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
        return callback(null, list[0].address, list[0].family);
      });
    },
  },
});

/** Links come from third-party feeds. Allow only http and https, no credentials, and no non-public IP literals. */
function assertFetchable(url: URL): void {
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("bad scheme");
  if (url.username || url.password) throw new Error("credentials in URL");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  // IP literals skip DNS, so check them here; hostnames are checked in safeAgent's lookup.
  if (isIP(host) && !isPublicAddress(host)) throw new Error("non-public host");
}

export async function fetchPage(link: string | undefined): Promise<{ html: string; url: string } | null> {
  if (!link) return null;
  try {
    let url = new URL(link);
    const deadline = AbortSignal.timeout(8000);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      assertFetchable(url);
      const res = await undiciFetch(url, {
        headers: { "user-agent": UA },
        redirect: "manual",
        signal: deadline,
        dispatcher: safeAgent,
      });
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get("location");
        await res.body?.cancel();
        if (!next) return null;
        url = new URL(next, url);
        continue;
      }
      if (!res.ok) return null;
      const html = (await res.text()).slice(0, 600_000);
      return { html, url: url.toString() };
    }
    return null; // too many redirects
  } catch {
    return null;
  }
}

const decode = (s: string) =>
  s
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ");

export function pageText(html: string): string {
  return [...html.matchAll(/<p(?: [^>]*)?>([\s\S]{40,1500}?)<\/p>/g)]
    .map((m) => decode(m[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim())
    .filter((p) => p.length > 60 && !/newsletter|sign up|subscribe|inbox/i.test(p))
    .join("\n")
    .slice(0, 6000);
}

// Site-wide default images and logos say nothing about the story, so skip them.
const GENERIC = /logo|default|placeholder|favicon|sprite|avatar|blank|1x1|social-share|og-image\.(png|jpg)/i;

export function isUsableImage(url: string | undefined): url is string {
  return !!url && /^https:\/\//.test(url) && !GENERIC.test(url);
}

export function pageImage(html: string, baseUrl: string): string | undefined {
  const patterns = [
    /<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["'][^>]*content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["']/i,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (!m) continue;
    try {
      const url = new URL(decode(m[1]), baseUrl).toString();
      if (isUsableImage(url)) return url;
    } catch {
      // ignore malformed URLs
    }
  }
  return undefined;
}

/** The article's own publish time from its meta tags or JSON-LD, in ms. */
export function pagePublished(html: string): number | undefined {
  // Read only the primary date, in priority order. Scanning every <time> tag would pick up related articles.
  const patterns = [
    /<meta[^>]+(?:property|name|itemprop)=["'](?:article:published_time|og:published_time|datePublished|parsely-pub-date|sailthru\.date)["'][^>]*content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name|itemprop)=["'](?:article:published_time|og:published_time|datePublished)["']/i,
    /"datePublished"\s*:\s*"([^"]+)"/i,
  ];
  const now = Date.now();
  for (const re of patterns) {
    const m = html.match(re);
    const t = m ? Date.parse(m[1]) : NaN;
    if (Number.isFinite(t) && t > now - 365 * 864e5 && t <= now + 5 * 60e3) return t;
  }
  return undefined;
}

/** Feed timestamps can lag the original publication. Keep the earlier time when it is plausible. */
export function earliest(feedTime: number, pageTime: number | undefined): number {
  if (!pageTime) return feedTime;
  // Ignore page dates more than 3 days older than the feed item, such as a site's first post date.
  if (pageTime < feedTime - 3 * 864e5) return feedTime;
  return Math.min(feedTime, pageTime);
}
