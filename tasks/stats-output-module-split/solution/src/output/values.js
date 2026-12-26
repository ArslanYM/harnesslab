// Cell value formatting and the registry of custom formats.
import { OutputError } from './errors.js';

const customFormats = new Map();
const BUILTIN_FORMATS = ['text', 'number', 'integer', 'percent', 'bytes', 'duration'];
const NUMERIC_FORMATS = new Set(['number', 'integer', 'percent', 'bytes', 'duration']);
const BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];

function groupDigits(digits) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 1234.5 -> "1,234.50". Negative zero prints as "0". */
export function formatNumber(value, { decimals = 2, thousands = true } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  let fixed = value.toFixed(decimals);
  if (/^-0(\.0+)?$/.test(fixed)) fixed = fixed.slice(1);
  const negative = fixed.startsWith('-');
  const body = negative ? fixed.slice(1) : fixed;
  const [int, frac] = body.split('.');
  const grouped = thousands ? groupDigits(int) : int;
  return (negative ? '-' : '') + grouped + (frac === undefined ? '' : `.${frac}`);
}

/** 0.125 -> "12.5%". */
export function formatPercent(ratio, decimals = 1) {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return '';
  return `${formatNumber(ratio * 100, { decimals })}%`;
}

/** 1536 -> "1.5 KiB"; whole bytes below 1024 print without decimals ("512 B"). */
export function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return '';
  const sign = bytes < 0 ? '-' : '';
  let n = Math.abs(bytes);
  let unit = 0;
  while (n >= 1024 && unit < BYTE_UNITS.length - 1) {
    n /= 1024;
    unit++;
  }
  if (unit === 0) return `${sign}${Math.round(n)} B`;
  return `${sign}${n.toFixed(1)} ${BYTE_UNITS[unit]}`;
}

/** Milliseconds -> "850ms", "1.25s", "2m 05s", "1h 02m". */
export function formatDuration(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '';
  if (ms < 0) return `-${formatDuration(-ms)}`;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(2).replace(/\.?0+$/, '')}s`;
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 3600) {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}m ${String(s).padStart(2, '0')}s`;
  }
  const totalMinutes = Math.round(ms / 60_000);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

/** Register a named cell format: fn(value, column) -> string. Built-in names cannot be replaced. */
export function registerFormat(name, fn, { numeric = false } = {}) {
  if (typeof name !== 'string' || !/^[a-z][a-z0-9-]*$/.test(name)) {
    throw new OutputError(`Invalid format name "${name}"`, 'EFORMAT');
  }
  if (BUILTIN_FORMATS.includes(name)) throw new OutputError(`Format "${name}" is built in`, 'EFORMAT');
  if (typeof fn !== 'function') throw new OutputError(`Format "${name}" needs a function`, 'EFORMAT');
  customFormats.set(name, { fn, numeric });
}

export function isKnownFormat(name) {
  return BUILTIN_FORMATS.includes(name) || customFormats.has(name);
}

export function isNumericFormat(name) {
  return NUMERIC_FORMATS.has(name) || customFormats.get(name)?.numeric === true;
}

/** Format one cell. null/undefined -> "". Unknown format -> OutputError (code EFORMAT). */
export function formatCell(value, format = 'text', column = {}) {
  if (value === null || value === undefined) return '';
  const custom = customFormats.get(format);
  if (custom) return String(custom.fn(value, column));
  switch (format) {
    case 'text':
      return typeof value === 'number' ? formatNumber(value, { decimals: column.decimals ?? 2 }) : String(value);
    case 'number':
      return typeof value === 'number' ? formatNumber(value, { decimals: column.decimals ?? 2 }) : String(value);
    case 'integer':
      return typeof value === 'number' ? formatNumber(Math.round(value), { decimals: 0 }) : String(value);
    case 'percent':
      return typeof value === 'number' ? formatPercent(value, column.decimals ?? 1) : String(value);
    case 'bytes':
      return typeof value === 'number' ? formatBytes(value) : String(value);
    case 'duration':
      return typeof value === 'number' ? formatDuration(value) : String(value);
    default:
      throw new OutputError(`Unknown format "${format}"`, 'EFORMAT');
  }
}
