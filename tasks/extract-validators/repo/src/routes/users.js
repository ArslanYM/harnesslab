// POST /users
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function badRequest(message) {
  return { status: 400, body: { error: message } };
}

export function createUser(body, db) {
  if (typeof body.name !== 'string' || body.name.trim() === '') {
    return badRequest('name is required');
  }
  if (typeof body.email !== 'string' || !EMAIL_PATTERN.test(body.email)) {
    return badRequest('email must be a valid email address');
  }
  if (body.age !== undefined && !(Number.isInteger(body.age) && body.age > 0)) {
    return badRequest('age must be a positive integer');
  }
  const user = db.insert('users', {
    name: body.name.trim(),
    email: body.email,
    ...(body.age !== undefined ? { age: body.age } : {}),
  });
  return { status: 201, body: user };
}
