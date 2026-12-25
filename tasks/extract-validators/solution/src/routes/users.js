// POST /users
import { validateRequiredString, validateEmail, validatePositiveInt } from '../validators.js';

function badRequest(message) {
  return { status: 400, body: { error: message } };
}

export function createUser(body, db) {
  const error =
    validateRequiredString(body.name, 'name') ??
    validateEmail(body.email, 'email') ??
    (body.age !== undefined ? validatePositiveInt(body.age, 'age') : null);
  if (error) return badRequest(error);
  const user = db.insert('users', {
    name: body.name.trim(),
    email: body.email,
    ...(body.age !== undefined ? { age: body.age } : {}),
  });
  return { status: 201, body: user };
}
