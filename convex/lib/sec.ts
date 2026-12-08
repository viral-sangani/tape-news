"use node";

import { XMLParser } from "fast-xml-parser";
import { HOUR } from "./events";
import { htmlToText } from "./text";

const parser = new XMLParser({ processEntities: false, parseTagValue: false });
const SEC = "https://www.sec.gov";
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function secClient(email: string) {
  return async (url: string) => {
    const res = await fetch(url, {
      headers: { "User-Agent": `Tape News ${email}` },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) throw new Error(`EDGAR HTTP ${res.status}`);
    return res;
  };
}

type FilingItem = {
  newsId: string;
  symbol: string;
  headline: string;
  publisher: string;
  link: string;
  publishedAt: number;
  receivedAt: number;
  source: string;
  body: string;
};

type Recent = {
  form: string[];
  accessionNumber: string[];
  primaryDocument: string[];
  acceptanceDateTime: string[];
  items: string[];
};

type Owner = {
  reportingOwnerId?: { rptOwnerName?: string };
  reportingOwnerRelationship?: { isDirector?: string; isOfficer?: string };
};

type Trade = {
  transactionDate?: { value?: string };
  transactionCoding?: { transactionCode?: string };
  transactionAmounts?: {
    transactionShares?: { value?: string };
    transactionPricePerShare?: { value?: string };
    transactionAcquiredDisposedCode?: { value?: string };
  };
};

function list<T>(value: T | T[] | undefined) {
  return Array.isArray(value) ? value : value ? [value] : [];
}

export function insiderTrade(xml: string, cik: number) {
  const doc = parser.parse(xml).ownershipDocument as {
    issuer?: { issuerCik?: string };
    reportingOwner?: Owner | Owner[];
    nonDerivativeTable?: { nonDerivativeTransaction?: Trade | Trade[] };
    aff10b5One?: string;
  } | undefined;
  if (!doc || Number(doc.issuer?.issuerCik) !== cik) return null;
  const owners = list(doc.reportingOwner);
  if (!owners.length || !owners.every(({ reportingOwnerRelationship: rel }) =>
    [rel?.isDirector, rel?.isOfficer].some((value) => value === "1" || value === "true"))) return null;
  const trades = list(doc.nonDerivativeTable?.nonDerivativeTransaction).flatMap((t) => {
    const code = t.transactionCoding?.transactionCode;
    const fields = t.transactionAmounts;
    const side = fields?.transactionAcquiredDisposedCode?.value;
    const shares = Number(fields?.transactionShares?.value);
    const price = Number(fields?.transactionPricePerShare?.value);
    return (code === "P" && side === "A" || code === "S" && side === "D")
      && Number.isFinite(shares * price) && shares > 0 && price > 0
      ? [{ side: code === "P" ? "purchase" : "sale", shares, price, date: t.transactionDate?.value }]
      : [];
  });
  const planned = doc.aff10b5One === "1" || doc.aff10b5One === "true" || /10b5-1/i.test(xml);
  const total = (side: string) => trades.filter((t) => t.side === side).reduce((sum, t) => sum + t.shares * t.price, 0);
  const purchases = total("purchase");
  const sales = total("sale");
  if (Math.max(purchases, sales) < 1_000_000) return null;
  const names = owners.map((o) => o.reportingOwnerId?.rptOwnerName).filter(Boolean).join(", ");
  const headline = `$${(Math.max(purchases, sales) / 1e6).toFixed(2)}M insider ${purchases >= sales ? "purchase" : planned ? "planned sale" : "sale"}`;
  return { headline, body: JSON.stringify({ names, planned, purchases, sales, trades }) };
}

let tickerCache: { until: number; tickers: Map<string, number> } | undefined;

export async function secNews(
  stocks: { symbol: string; name: string }[], email: string, now: number,
): Promise<FilingItem[]> {
  const get = secClient(email);
  if (!tickerCache || tickerCache.until <= now) {
    const rows: Record<string, { ticker: string; cik_str: number }> = await (await get(`${SEC}/files/company_tickers.json`)).json();
    tickerCache = { until: now + 24 * HOUR, tickers: new Map(Object.values(rows).map((r) => [r.ticker.replace(/\./g, "-"), r.cik_str])) };
  }

  const out: FilingItem[] = [];
  for (const { symbol, name } of stocks) {
    const cik = tickerCache.tickers.get(symbol);
    if (!cik) continue;
    try {
      const submission: { filings: { recent: Recent } } = await (await get(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`)).json();
      const receivedAt = Date.now();
      const recent = submission.filings.recent;
      for (const [i, form] of recent.form.slice(0, 40).entries()) {
        const publishedAt = Date.parse(recent.acceptanceDateTime[i]);
        if (!Number.isFinite(publishedAt) || now - publishedAt > 36 * HOUR || !["8-K", "4"].includes(form)) continue;
        const accession = recent.accessionNumber[i];
        const file = recent.primaryDocument[i].split("/").at(-1);
        if (!/^\d{10}-\d{2}-\d{6}$/.test(accession) || !file || !/^[\w.-]+$/.test(file)) continue;
        const root = `${SEC}/Archives/edgar/data/${cik}/${accession.replace(/-/g, "")}`;
        const link = `${root}/${accession}-index.htm`;
        await pause(300);
        if (form === "4") {
          const trade = insiderTrade(await (await get(`${root}/${file}`)).text(), cik);
          if (trade) out.push({
            newsId: `sec:${accession}:${symbol}`, symbol, publisher: "SEC EDGAR", link, publishedAt, receivedAt, source: "sec-form4", ...trade,
          });
        } else {
          const sections = recent.items[i];
          const filing = await (await get(`${root}/${file}`)).text();
          let exhibit = "";
          if (sections?.includes("2.02")) {
            const files: { directory: { item: { name: string }[] } } = await (await get(`${root}/index.json`)).json();
            const release = files.directory.item.find(({ name }) => /(?:99[._-]?1|exhibit99|pressrelease).*\.html?$/i.test(name));
            if (release && /^[\w.-]+$/.test(release.name)) {
              await pause(300);
              exhibit = htmlToText(await (await get(`${root}/${release.name}`)).text()).slice(0, 9000);
            }
          }
          out.push({
            newsId: `sec:${accession}:${symbol}`, symbol, headline: `${name} files an 8-K${sections ? ` (items ${sections})` : ""}`,
            publisher: "SEC EDGAR", link, publishedAt, receivedAt, source: "sec-8k",
            body: `${htmlToText(filing).slice(0, 4000)}\n${exhibit}`,
          });
        }
      }
    } catch (error) {
      console.warn(`EDGAR ${symbol}:`, error instanceof Error ? error.message.slice(0, 100) : "request failed");
    }
    await pause(300);
  }
  return out;
}
