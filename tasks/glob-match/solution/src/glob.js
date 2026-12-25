// Glob matching for ignore rules. See the issue for the full spec.

function segmentToRegex(seg) {
  let re = '';
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (c === '*') {
      while (seg[i + 1] === '*') i++;
      re += '[^/]*';
    } else if (c === '?') {
      re += '[^/]';
    } else if (c === '[') {
      const end = seg.indexOf(']', i + 2);
      if (end === -1) throw new SyntaxError(`Unclosed character class in "${seg}"`);
      let body = seg.slice(i + 1, end);
      let negate = false;
      if (body.startsWith('!')) {
        negate = true;
        body = body.slice(1);
      }
      body = body.replace(/[\\\]^]/g, '\\$&');
      re += negate ? `[^/${body}]` : `[${body}]`;
      i = end;
    } else {
      re += c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`);
}

function matchSegments(pats, pi, segs, si) {
  if (pi === pats.length) return si === segs.length;
  const p = pats[pi];
  if (p.kind === 'globstar') {
    // Try consuming zero or more non-dot segments.
    for (let k = si; k <= segs.length; k++) {
      if (matchSegments(pats, pi + 1, segs, k)) return true;
      if (k < segs.length && segs[k].startsWith('.')) return false;
    }
    return false;
  }
  if (si === segs.length) return false;
  const seg = segs[si];
  if (seg.startsWith('.') && !p.dotLiteral) return false;
  if (!p.re.test(seg)) return false;
  return matchSegments(pats, pi + 1, segs, si + 1);
}

export function globMatch(pattern, path) {
  const pats = pattern.split('/').map(seg =>
    seg === '**'
      ? { kind: 'globstar' }
      : { kind: 'seg', re: segmentToRegex(seg), dotLiteral: seg.startsWith('.') }
  );
  // `dir/**` must match at least one segment below dir.
  if (pats.length > 1 && pats[pats.length - 1].kind === 'globstar') {
    pats[pats.length - 1] = { kind: 'seg', re: /^[\s\S]*$/, dotLiteral: false, plus: true };
    const last = pats.pop();
    pats.push(last, { kind: 'globstar' });
  }
  return matchSegments(pats, 0, path.split('/'), 0);
}
