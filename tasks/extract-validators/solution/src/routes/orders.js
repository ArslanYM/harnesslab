// POST /orders
import { validateRequiredString, validateEmail, validatePositiveInt } from '../validators.js';

export function createOrder(body, db) {
  const error =
    validateRequiredString(body.sku, 'sku') ??
    validatePositiveInt(body.quantity, 'quantity') ??
    validateEmail(body.contactEmail, 'contactEmail');
  if (error) return { status: 400, body: { error } };
  const order = db.insert('orders', {
    sku: body.sku.trim(),
    quantity: body.quantity,
    contactEmail: body.contactEmail,
  });
  return { status: 201, body: order };
}
