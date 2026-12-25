import { cidrContains } from './cidr.js';
import { parsePortRange } from './ports.js';

// A rule looks like { cidr: '10.0.0.0/8', ports: '443' }.
export function isAllowed(rules, ip, port) {
  return rules.some(rule => {
    const { lo, hi } = parsePortRange(rule.ports);
    return port >= lo && port <= hi && cidrContains(rule.cidr, ip);
  });
}
