import { paginate } from './paginate.js';
import { pageSummary } from './summary.js';
import { sortBy } from './sort.js';

const DEFAULT_PER_PAGE = 20;

// Handle GET /users?page=2&per_page=10&sort=name
export function listUsers(users, query = {}) {
  const page = query.page ? Number(query.page) : 1;
  const perPage = query.per_page ? Number(query.per_page) : DEFAULT_PER_PAGE;
  const sorted = query.sort ? sortBy(users, query.sort) : users;
  const result = paginate(sorted, page, perPage);
  return { ...result, summary: pageSummary(result) };
}
