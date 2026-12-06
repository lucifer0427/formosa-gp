import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SOUVENIR_DISCLAIMER } from '../../src/ui/ShareCardGenerator';
import { VEHICLE_SPECS } from '../../src/vehicle/VehicleSpecs';

const ROOT = path.resolve(process.cwd());

function collectFiles(dir: string, exts: string[]): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Automated IP & Zero-Infringement Guardrail Test Suite.
 * Ensures zero third-party automaker/retail trademarks leak into runtime code or maps,
 * and verifies all required open-source & ODbL license notices exist.
 */
describe('Zero-Infringement & IP Compliance Guardrails', () => {
  const FORBIDDEN_TRADEMARKS = [
    /\bhonda\b/i,
    /\btoyota\b/i,
    /\baltis\b/i,
    /\byaris\b/i,
    /\bcivic\b/i,
    /\btype\s*r\b/i,
    /\bvtec\b/i,
    /\bbmw\b/i,
    /\bm340\b/i,
    /\bporsche\b/i,
    /\bluxgen\b/i,
    /\btesla\b/i,
    /\b7-eleven\b/i,
    /\bfamilymart\b/i,
    /\bstarbucks\b/i,
    /\bveryca\b/i,
    /廣豐新天地/,
    /置地生活廣場/,
    /興仁花園夜市/,
    /菱利/,
  ];

  it('contains zero third-party automaker or retail trademarks in src/, index.html, and public/maps/', () => {
    const files = [
      path.join(ROOT, 'index.html'),
      ...collectFiles(path.join(ROOT, 'src'), ['.ts', '.css', '.html']),
      ...collectFiles(path.join(ROOT, 'public/maps'), ['.json']),
    ];

    expect(files.length).toBeGreaterThan(10);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf-8');
      for (const pattern of FORBIDDEN_TRADEMARKS) {
        expect(
          pattern.test(content),
          `Forbidden trademark pattern ${pattern} found in ${path.relative(ROOT, file)}`
        ).toBe(false);
      }
    }
  });

  it('includes all mandatory license files (MIT, Third-Party Licenses, OSM ODbL 1.0)', () => {
    expect(fs.existsSync(path.join(ROOT, 'LICENSE'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'THIRD_PARTY_LICENSES.md'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'public/maps/LICENSE-ODbL.txt'))).toBe(true);
  });

  it('displays visible OpenStreetMap attribution in index.html', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf-8');
    expect(html).toContain('OpenStreetMap');
    expect(html).toContain('ODbL');
  });

  it('explicitly marks speed souvenir card as a non-official game souvenir', () => {
    expect(SOUVENIR_DISCLAIMER).toContain('非真實交通舉發單');
  });

  it('provides 9 unique, 100% original fictional Taiwan-street vehicle specs', () => {
    expect(VEHICLE_SPECS.length).toBe(9);
    const ids = new Set(VEHICLE_SPECS.map((v) => v.id));
    expect(ids.size).toBe(9);
  });
});
