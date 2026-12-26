// Which key goes where. Keys are read by this process only (./.env first, then the environment), never put into
// any environment, and a vendor's key only travels to that vendor's own hosts: harnesslab.models.json may come with
// someone else's repo, and must not be able to point your OpenAI key at its own server.
import { existsSync, readFileSync } from 'node:fs';
import { redactSecrets } from '../trace/tracer.ts';
import type { ModelSpec } from '../types.ts';
import { LOCAL_HOSTS, PRESETS } from './presets.ts';

/** The pre-1.2 variable. It may be a DeepSeek key and nothing else, so it only ever goes to DeepSeek. */
const LEGACY = 'HARNESSLAB_API_KEY';
const DEEPSEEK_HOST = 'api.deepseek.com';

type KeyTarget = Pick<ModelSpec, 'label' | 'baseURL' | 'provider' | 'apiKeyEnv'>;
/** `names`: env vars to try in order (none: no key is sent). */
export interface KeyRule { names: string[]; host: string; notice?: string }

export class MissingKeyError extends Error {
  constructor(readonly model: string, readonly names: string[], readonly host: string) {
    super(`no API key for "${model}": set ${names.join(' or ')} (exported, or in ./.env)`);
    this.name = 'MissingKeyError';
  }
}

const presetFor = (m: KeyTarget, host: string) => {
  const name = m.provider ?? Object.keys(PRESETS).find(p => PRESETS[p]!.hosts.includes(host));
  return name && Object.hasOwn(PRESETS, name) ? { name, ...PRESETS[name]! } : undefined;
};

export function keyRule(m: KeyTarget): KeyRule {
  const url = new URL(m.baseURL);
  const host = url.hostname;
  const local = LOCAL_HOSTS.includes(host);
  const preset = presetFor(m, host);
  let names: string[];
  let notice: string | undefined;
  if (m.apiKeyEnv) {
    if (m.apiKeyEnv === LEGACY && host !== DEEPSEEK_HOST) throw new Error(`model "${m.label}": ${LEGACY} is only ever sent to ${DEEPSEEK_HOST}`);
    names = [m.apiKeyEnv];
    const owner = Object.keys(PRESETS).find(p => PRESETS[p]!.keyEnv === m.apiKeyEnv);
    if (owner && !local && !PRESETS[owner]!.hosts.includes(host)) {
      throw new Error(`model "${m.label}": ${m.apiKeyEnv} is only sent to ${owner}'s own address, not ${host}. Put the key for ${host} in a variable of its own and name that in "apiKeyEnv".`);
    }
    if (!owner && !local) notice = `${m.label}: sending ${m.apiKeyEnv} to ${host}`;
  } else if (preset?.keyEnv && preset.hosts.includes(host)) {
    names = [preset.keyEnv];
  } else if (preset?.keyEnv && !local) {
    throw new Error(`model "${m.label}": your ${preset.name} key is not sent to ${host}. Name the key for that host with "apiKeyEnv" in harnesslab.models.json.`);
  } else if (!preset && !local) {
    throw new Error(`model "${m.label}": say which env var holds the key for ${host}, with "apiKeyEnv" in harnesslab.models.json.`);
  } else {
    return { names: [], host };
  }
  if (url.protocol !== 'https:' && !local) throw new Error(`model "${m.label}": refusing to send a key over plain http to ${host}`);
  if (host === DEEPSEEK_HOST && names[0] === PRESETS.deepseek!.keyEnv) names.push(LEGACY);
  return { names, host, notice };
}

export class KeyStore {
  private readonly loaded = new Set<string>();
  constructor(private readonly envFile: string, private readonly env: NodeJS.ProcessEnv = process.env) {}

  private fromFile(name: string): string | undefined {
    if (!existsSync(this.envFile)) return undefined;
    const pattern = new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=`);
    const line = readFileSync(this.envFile, 'utf8').split('\n').find(l => pattern.test(l));
    return line?.slice(line.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/, '$2') || undefined;
  }

  private fromEnv(name: string): string | undefined {
    return this.env[name]?.trim() || undefined;
  }

  /**
   * The variable that would be used, or undefined if none is set. Never the value. Anything in ./.env wins over the
   * environment, so an old .env with HARNESSLAB_API_KEY is not overruled by an exported DEEPSEEK_API_KEY.
   */
  which(names: string[]): string | undefined {
    return names.find(n => this.fromFile(n)) ?? names.find(n => this.fromEnv(n));
  }

  /** The key for a model ('' when it needs none). */
  keyFor(m: KeyTarget): { key: string; name?: string; notice?: string } {
    const rule = keyRule(m);
    if (!rule.names.length) return { key: '' };
    const name = this.which(rule.names);
    if (!name) throw new MissingKeyError(m.label, rule.names, rule.host);
    const key = (this.fromFile(name) ?? this.fromEnv(name))!;
    this.loaded.add(key);
    return { key, name, notice: rule.notice };
  }

  /** Every key handed out so far: the tracer and error messages strip them. */
  secrets(): string[] {
    return [...this.loaded];
  }

  redact(text: string): string {
    return redactSecrets(text, this.secrets());
  }
}
