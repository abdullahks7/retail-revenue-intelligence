import { generateDataset } from '../lib/data/generate';

self.onmessage = (e: MessageEvent<{ seed: number }>) => {
  const ds = generateDataset(e.data.seed);
  const L = ds.lines;
  const transfer: Transferable[] = [
    L.day.buffer,
    L.region.buffer,
    L.channel.buffer,
    L.store.buffer,
    L.sku.buffer,
    L.category.buffer,
    L.customer.buffer,
    L.order.buffer,
    L.qty.buffer,
    L.revenue.buffer,
    L.cost.buffer,
    L.priceRatio.buffer,
    L.flags.buffer,
    ds.sessions.buffer,
    ds.marketing.buffer,
    ds.promo.buffer,
  ];
  (self as unknown as Worker).postMessage(ds, transfer);
};
