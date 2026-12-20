import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const LIST_URL = 'https://www.apple.com/jp/shop/refurbished/mac';

export function parseProducts(html) {
  const products = [];
  const scripts = html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const match of scripts) {
    let data;
    try { data = JSON.parse(match[1]); } catch { continue; }
    if (data['@type'] !== 'Product' || typeof data.name !== 'string') continue;
    products.push(data);
  }
  // A missing product list can indicate a changed page or an error response.
  if (products.length < 5) throw new Error('Appleの商品一覧を確認できませんでした。状態は更新しません。');
  const targets = new Map();
  for (const p of products) {
    const name = p.name;
    const mini = /^Mac mini\b/i.test(name) && /\bM4(?:\s+Pro)?\s*チップ/i.test(name);
    const studio = /^Mac Studio\b/i.test(name) && /\bM4\s+Max\s*チップ/i.test(name);
    if (!mini && !studio) continue;
    const offer = Array.isArray(p.offers) ? p.offers[0] : p.offers;
    const id = offer?.sku;
    let url;
    try { url = new URL(p.url); } catch { throw new Error('商品URLを解析できませんでした。'); }
    if (!id || url.protocol !== 'https:' || url.hostname !== 'www.apple.com' ||
        !url.pathname.startsWith('/jp/shop/product/') || offer?.priceCurrency !== 'JPY' ||
        !Number.isFinite(Number(offer.price))) {
      throw new Error('対象商品の品番、URL、価格を確認できませんでした。');
    }
    targets.set(id, { id, name, price: Number(offer.price), url: url.origin + url.pathname });
  }
  return [...targets.values()];
}

export async function main() {
  const webhook = process.env.DISCORD_WEBHOOK_URL;
  if (!webhook) throw new Error('DISCORD_WEBHOOK_URL を設定してください。');
  let previous = [];
  try {
    previous = JSON.parse(await readFile('state.json', 'utf8'));
    if (!Array.isArray(previous)) throw new Error('Invalid state');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const response = await fetch(LIST_URL, {
    headers: { 'User-Agent': 'Mozilla/5.0 AppleRefurbPersonalMonitor/1.0', 'Accept-Language': 'ja-JP,ja;q=0.9' },
    signal: AbortSignal.timeout(45000)
  });
  if (!response.ok) throw new Error(`Apple page HTTP ${response.status}`);
  const products = parseProducts(await response.text());
  const seen = new Set(previous);
  const added = products.filter(p => !seen.has(p.id));
  for (const p of added) {
    let sent;
    try {
      sent = await fetch(webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: `🍎 Apple認定整備済製品を検出\n${p.name}\n価格 ¥${p.price.toLocaleString('ja-JP')}\n${p.url}`,
          allowed_mentions: { parse: [] }
        }),
        signal: AbortSignal.timeout(30000)
      });
    } catch { throw new Error('Discordへの送信に失敗しました。'); }
    if (!sent.ok) throw new Error(`Discord HTTP ${sent.status}`);
    // Save after each successful delivery so a later failure can be retried.
    seen.add(p.id);
    await writeFile('state.json', JSON.stringify([...seen].sort(), null, 2) + '\n');
    await new Promise(resolve => setTimeout(resolve, 1200));
  }
  await writeFile('state.json', JSON.stringify(products.map(p => p.id).sort(), null, 2) + '\n');
  console.log(`対象 ${products.length} 件、新規通知 ${added.length} 件`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => { console.error(e.message); process.exitCode = 1; });
}
