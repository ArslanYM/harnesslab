// Shopping cart stored as { items: [{ sku, qty, priceCents }] } under "cart:<userId>".

export function addItem(store, userId, item, cb) {
  if (!item || !Number.isInteger(item.qty) || item.qty <= 0) {
    return cb(new Error('Invalid item'));
  }
  const key = `cart:${userId}`;
  store.get(key, (err, cart) => {
    if (err && !err.message.startsWith('Key not found')) return cb(err);
    const current = err ? { items: [] } : cart;
    const existing = current.items.find(i => i.sku === item.sku);
    if (existing) existing.qty += item.qty;
    else current.items.push({ sku: item.sku, qty: item.qty, priceCents: item.priceCents });
    store.set(key, current, err2 => {
      if (err2) return cb(err2);
      cb(null, current);
    });
  });
}

export function cartTotal(store, userId, cb) {
  store.get(`cart:${userId}`, (err, cart) => {
    if (err) return cb(null, 0);
    cb(null, cart.items.reduce((sum, i) => sum + i.qty * i.priceCents, 0));
  });
}
