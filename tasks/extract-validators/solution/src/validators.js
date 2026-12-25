// Shared request-body validators. Each returns null when valid,
// or an error message string when invalid.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateRequiredString(value, field) {
  if (typeof value !== 'string' || value.trim() === '') return `${field} is required`;
  return null;
}

export function validateEmail(value, field) {
  if (typeof value !== 'string' || !EMAIL_PATTERN.test(value)) {
    return `${field} must be a valid email address`;
  }
  return null;
}

export function validatePositiveInt(value, field) {
  if (!(Number.isInteger(value) && value > 0)) return `${field} must be a positive integer`;
  return null;
}
