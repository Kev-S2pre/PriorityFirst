import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const root = new URL('../../../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');

describe('Vercel security headers', () => {
  const config = JSON.parse(read('vercel.json'));
  const csp = config.headers.flatMap(h => h.headers).find(h => h.key === 'Content-Security-Policy').value;

  it('CSP allows the inline theme script in index.html by its exact hash', () => {
    const inline = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
    const hash = createHash('sha256').update(inline).digest('base64');
    expect(csp).toContain(`'sha256-${hash}'`);
  });

  it('CSP forbids framing, plugins and foreign scripts', () => {
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toMatch(/script-src 'self' 'sha256-[^']+';/);
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it('does not rewrite asset or file requests to index.html', () => {
    expect(config.rewrites[0].source).toContain('assets/');
  });
});
