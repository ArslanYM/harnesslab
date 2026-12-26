// A local HTTP server that plays the provider: it records every request and answers from a script.
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface SeenRequest { url: string; headers: IncomingHttpHeaders; body: any; raw: string }
export interface Reply { status?: number; headers?: Record<string, string>; body: unknown }

export async function mockServer(answer: (req: SeenRequest, n: number) => Reply) {
  const seen: SeenRequest[] = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', d => { raw += d; });
    req.on('end', () => {
      const r: SeenRequest = { url: req.url!, headers: req.headers, raw, body: raw ? JSON.parse(raw) : undefined };
      seen.push(r);
      const { status = 200, headers = {}, body } = answer(r, seen.length - 1);
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    });
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, seen, close: () => new Promise<void>(r => { server.closeAllConnections(); server.close(() => r()); }) };
}
