// Shopping cart stored as { items: [{ sku, qty, priceCents }] } under "cart:<userId>".

export async function addItem(store, userId, item) {
  if (!item || !Number.isInteger(item.qty) || item.qty <= 0) {
    throw new Error('Invalid item');
  }
  const key = `cart:${userId}`;
  let current;
  try {
    current = await store.get(key);
  } catch (err) {
    if (!err.message.startsWith('Key not found')) throw err;
    current = { items: [] };
  }
  const existing = current.items.find(i => i.sku === item.sku);
  if (existing) existing.qty += item.qty;
  else current.items.push({ sku: item.sku, qty: item.qty, priceCents: item.priceCents });
  await store.set(key, current);
  return current;
}

export async function cartTotal(store, userId) {
  let cart;
  try {
    cart = await store.get(`cart:${userId}`);
  } catch {
    return 0;
  }
  return cart.items.reduce((sum, i) => sum + i.qty * i.priceCents, 0);
}
