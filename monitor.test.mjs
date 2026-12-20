import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProducts } from './monitor.mjs';

function product(name, sku = 'TEST/A') {
  return { '@type': 'Product', name, url: 'https://www.apple.com/jp/shop/product/test/a',
    offers: [{ sku, price: 123800, priceCurrency: 'JPY' }] };
}
function page(items) {
  return [...items, ...Array.from({ length: 5 }, () => product('MacBook Air'))]
    .map(p => `<script type="application/ld+json">${JSON.stringify(p)}</script>`).join('');
}
test('only requested models, with distinct SKUs', () => {
  const found = parseProducts(page([
    product('Mac mini [整備済製品] Apple M4チップ', 'A'),
    product('Mac mini [整備済製品] Apple M4 Proチップ', 'B'),
    product('Mac Studio [整備済製品] Apple M4 Maxチップ', 'C'),
    product('Mac Studio [整備済製品] Apple M3 Ultraチップ', 'D'),
    product('MacBook Pro Apple M4 Maxチップ', 'E'),
    product('Mac mini Apple M5チップ', 'F')
  ]));
  assert.deepEqual(found.map(p => p.id), ['A', 'B', 'C']);
});
test('rejects an empty or error page', () => {
  assert.throws(() => parseProducts('<html>Error</html>'));
});
