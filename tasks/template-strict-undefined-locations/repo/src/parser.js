import { TemplateSyntaxError } from './errors.js';
import { T, tokenize, describeToken } from './lexer.js';

/**
 * Recursive-descent parser.
 *
 * Template nodes:
 *   Text { value }               Output { expr }
 *   If { branches: [{ test, body }], otherwise }
 *   For { targets: [name...], iter, body, otherwise }
 *   Set { name, expr }
 *
 * Expression nodes:
 *   Literal { value }            Name { name, pos }
 *   List { items }               Getattr { object, attr }
 *   Getitem { object, key }      Filter { name, input, args }
 *   Unary { op, operand, pos }   Not { operand }
 *   Binary { op, left, right, pos }
 *   Logical { op, left, right }
 *
 * Precedence, loosest first: or, and, not, comparisons (== != < > <= >= in,
 * not in), ~, + -, * / %, unary -, filters, postfix (. and []).
 */

const COMPARE_OPS = new Set(['==', '!=', '<', '>', '<=', '>=']);
const END_TAGS = new Set(['elif', 'else', 'endif', 'endfor']);

export function parse(source) {
  return new Parser(tokenize(source)).parseTemplate();
}

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.index = 0;
  }

  peek(offset = 0) {
    return this.tokens[Math.min(this.index + offset, this.tokens.length - 1)];
  }

  next() {
    const token = this.tokens[this.index];
    if (this.index < this.tokens.length - 1) this.index++;
    return token;
  }

  at(type, value) {
    const t = this.peek();
    return t.type === type && (value === undefined || t.value === value);
  }

  atName(value) {
    return this.at(T.NAME, value);
  }

  expect(type, value) {
    const t = this.peek();
    if (t.type !== type || (value !== undefined && t.value !== value)) {
      const wanted = value !== undefined ? `"${value}"` : type === T.NAME ? 'a name' : type;
      throw new TemplateSyntaxError(`Expected ${wanted}, got ${describeToken(t)}`, t.pos);
    }
    return this.next();
  }

  // ------------------------------------------------------------ template

  parseTemplate() {
    const { body } = this.parseBody([]);
    return { type: 'Template', body };
  }

  /** Parse until a block tag whose name is in `endTags`; consumes `{%` and the name. */
  parseBody(endTags) {
    const body = [];
    for (;;) {
      const t = this.peek();
      if (t.type === T.EOF) {
        if (endTags.length > 0) {
          throw new TemplateSyntaxError(
            `Unexpected end of template, expected ${endTags.map((n) => `"${n}"`).join(' or ')}`,
            t.pos,
          );
        }
        return { body, end: null };
      }
      if (t.type === T.TEXT) {
        this.next();
        body.push({ type: 'Text', value: t.value });
        continue;
      }
      if (t.type === T.VAR_START) {
        this.next();
        const expr = this.parseExpression();
        this.expect(T.VAR_END);
        body.push({ type: 'Output', expr });
        continue;
      }
      // block tag
      this.expect(T.BLOCK_START);
      const name = this.expect(T.NAME);
      if (endTags.includes(name.value)) return { body, end: name };
      body.push(this.parseTag(name));
    }
  }

  parseTag(name) {
    switch (name.value) {
      case 'if':
        return this.parseIf();
      case 'for':
        return this.parseFor();
      case 'set': {
        const target = this.expect(T.NAME);
        this.expect(T.OP, '=');
        const expr = this.parseExpression();
        this.expect(T.BLOCK_END);
        return { type: 'Set', name: target.value, expr };
      }
      default:
        if (END_TAGS.has(name.value)) {
          throw new TemplateSyntaxError(`Unexpected "${name.value}"`, name.pos);
        }
        throw new TemplateSyntaxError(`Unknown tag "${name.value}"`, name.pos);
    }
  }

  parseIf() {
    const branches = [];
    let test = this.parseExpression();
    this.expect(T.BLOCK_END);
    let otherwise = null;
    for (;;) {
      const { body, end } = this.parseBody(['elif', 'else', 'endif']);
      branches.push({ test, body });
      if (end.value === 'elif') {
        test = this.parseExpression();
        this.expect(T.BLOCK_END);
        continue;
      }
      this.expect(T.BLOCK_END);
      if (end.value === 'else') {
        otherwise = this.parseBody(['endif']).body;
        this.expect(T.BLOCK_END);
      }
      return { type: 'If', branches, otherwise };
    }
  }

  parseFor() {
    const targets = [this.expect(T.NAME).value];
    while (this.at(T.OP, ',')) {
      this.next();
      targets.push(this.expect(T.NAME).value);
    }
    this.expect(T.NAME, 'in');
    const iter = this.parseExpression();
    this.expect(T.BLOCK_END);
    const first = this.parseBody(['else', 'endfor']);
    this.expect(T.BLOCK_END);
    let otherwise = null;
    if (first.end.value === 'else') {
      otherwise = this.parseBody(['endfor']).body;
      this.expect(T.BLOCK_END);
    }
    return { type: 'For', targets, iter, body: first.body, otherwise };
  }

  // ---------------------------------------------------------- expressions

  parseExpression() {
    return this.parseOr();
  }

  parseOr() {
    let left = this.parseAnd();
    while (this.atName('or')) {
      this.next();
      left = { type: 'Logical', op: 'or', left, right: this.parseAnd() };
    }
    return left;
  }

  parseAnd() {
    let left = this.parseNot();
    while (this.atName('and')) {
      this.next();
      left = { type: 'Logical', op: 'and', left, right: this.parseNot() };
    }
    return left;
  }

  parseNot() {
    if (this.atName('not')) {
      this.next();
      return { type: 'Not', operand: this.parseNot() };
    }
    return this.parseCompare();
  }

  parseCompare() {
    const left = this.parseConcat();
    const t = this.peek();
    if (t.type === T.OP && COMPARE_OPS.has(t.value)) {
      this.next();
      return { type: 'Binary', op: t.value, left, right: this.parseConcat(), pos: t.pos };
    }
    if (this.atName('in')) {
      this.next();
      return { type: 'Binary', op: 'in', left, right: this.parseConcat(), pos: t.pos };
    }
    if (this.atName('not') && this.peek(1).type === T.NAME && this.peek(1).value === 'in') {
      this.next();
      this.next();
      const test = { type: 'Binary', op: 'in', left, right: this.parseConcat(), pos: t.pos };
      return { type: 'Not', operand: test };
    }
    return left;
  }

  parseConcat() {
    let left = this.parseAdditive();
    while (this.at(T.OP, '~')) {
      const op = this.next();
      left = { type: 'Binary', op: '~', left, right: this.parseAdditive(), pos: op.pos };
    }
    return left;
  }

  parseAdditive() {
    let left = this.parseMultiplicative();
    while (this.at(T.OP, '+') || this.at(T.OP, '-')) {
      const op = this.next();
      left = { type: 'Binary', op: op.value, left, right: this.parseMultiplicative(), pos: op.pos };
    }
    return left;
  }

  parseMultiplicative() {
    let left = this.parseUnary();
    while (this.at(T.OP, '*') || this.at(T.OP, '/') || this.at(T.OP, '%')) {
      const op = this.next();
      left = { type: 'Binary', op: op.value, left, right: this.parseUnary(), pos: op.pos };
    }
    return left;
  }

  parseUnary() {
    if (this.at(T.OP, '-')) {
      const op = this.next();
      return { type: 'Unary', op: '-', operand: this.parseUnary(), pos: op.pos };
    }
    return this.parseFiltered();
  }

  parseFiltered() {
    let node = this.parsePostfix();
    while (this.at(T.OP, '|')) {
      this.next();
      const name = this.expect(T.NAME);
      const args = [];
      if (this.at(T.OP, '(')) {
        this.next();
        if (!this.at(T.OP, ')')) {
          args.push(this.parseExpression());
          while (this.at(T.OP, ',')) {
            this.next();
            args.push(this.parseExpression());
          }
        }
        this.expect(T.OP, ')');
      }
      node = { type: 'Filter', name: name.value, input: node, args };
    }
    return node;
  }

  parsePostfix() {
    let node = this.parsePrimary();
    for (;;) {
      if (this.at(T.OP, '.')) {
        this.next();
        const attr = this.expect(T.NAME);
        node = { type: 'Getattr', object: node, attr: attr.value };
      } else if (this.at(T.OP, '[')) {
        this.next();
        const key = this.parseExpression();
        this.expect(T.OP, ']');
        node = { type: 'Getitem', object: node, key };
      } else {
        return node;
      }
    }
  }

  parsePrimary() {
    const t = this.peek();
    if (t.type === T.NUMBER || t.type === T.STRING) {
      this.next();
      return { type: 'Literal', value: t.value };
    }
    if (t.type === T.NAME) {
      this.next();
      if (t.value === 'true') return { type: 'Literal', value: true };
      if (t.value === 'false') return { type: 'Literal', value: false };
      if (t.value === 'none') return { type: 'Literal', value: null };
      return { type: 'Name', name: t.value, pos: t.pos };
    }
    if (t.type === T.OP && t.value === '(') {
      this.next();
      const inner = this.parseExpression();
      this.expect(T.OP, ')');
      return inner;
    }
    if (t.type === T.OP && t.value === '[') {
      this.next();
      const items = [];
      if (!this.at(T.OP, ']')) {
        items.push(this.parseExpression());
        while (this.at(T.OP, ',')) {
          this.next();
          items.push(this.parseExpression());
        }
      }
      this.expect(T.OP, ']');
      return { type: 'List', items };
    }
    throw new TemplateSyntaxError(`Unexpected ${describeToken(t)}`, t.pos);
  }
}
