// POST /orders
function isEmail(value) {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function createOrder(body, db) {
  if (typeof body.sku !== 'string' || body.sku.trim().length === 0) {
    return { status: 400, body: { error: 'sku is required' } };
  }
  if (typeof body.quantity !== 'number' || !Number.isInteger(body.quantity) || body.quantity <= 0) {
    return { status: 400, body: { error: 'quantity must be a positive integer' } };
  }
  if (!isEmail(body.contactEmail)) {
    return { status: 400, body: { error: 'contactEmail must be a valid email address' } };
  }
  const order = db.insert('orders', {
    sku: body.sku.trim(),
    quantity: body.quantity,
    contactEmail: body.contactEmail,
  });
  return { status: 201, body: order };
}
