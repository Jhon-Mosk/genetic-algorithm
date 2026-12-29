import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(import.meta.dirname, '../src');

/** Из какой папки src что можно импортировать. */
const ALLOWED: Record<string, string[]> = {
  engine: [],
  worker: ['engine'],
  render: ['engine'],
};

/** Math из этого списка считает одинаково во всех браузерах, остальное (sin, exp, pow…) нет. */
const EXACT_MATH = 'abs|ceil|clz32|floor|fround|imul|max|min|round|sign|sqrt|trunc';
const FORBIDDEN_IN_ENGINE: [name: string, pattern: RegExp][] = [
  ['Math с неточным или случайным результатом', new RegExp(`\\bMath\\b(?!\\.(${EXACT_MATH})\\b)`)],
  ['возведение в степень', /\*\*/],
  ['время', /\b(Date|performance|Temporal|setTimeout|setInterval)\b/],
  ['посторонний источник случайности', /\bcrypto\b/],
];

const stripComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

function sources(folder: string) {
  const path = join(SRC, folder);
  if (!existsSync(path)) return [];
  return readdirSync(path, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
    .map((name) => {
      const file = join(path, name);
      return { file, code: stripComments(readFileSync(file, 'utf8')) };
    });
}

const importsOf = (code: string) =>
  [...code.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]);

describe('границы папок', () => {
  for (const [folder, allowed] of Object.entries(ALLOWED)) {
    it(`src/${folder} импортирует только разрешённое`, () => {
      for (const { file, code } of sources(folder)) {
        for (const target of importsOf(code)) {
          const label = `${relative(SRC, file)} → ${target}`;
          expect(target.startsWith('.'), `${label}: импорт только от корня, #/src/...`).toBe(false);
          if (!target.startsWith('#/')) {
            expect(folder, `${label}: движку пакеты запрещены`).not.toBe('engine');
            continue;
          }
          const [root, top, ...rest] = target.slice(2).split('/');
          expect(root, `${label}: импорт только из src`).toBe('src');
          if (top === folder) continue;
          expect(allowed, label).toContain(top);
          expect(rest.join('/'), `${label}: снаружи доступен только index.ts`).toBe('index.ts');
        }
      }
    });
  }

  it('в движке нет случайности, времени и неточной математики', () => {
    const files = sources('engine');
    expect(files.length).toBeGreaterThan(0);
    for (const { file, code } of files) {
      for (const [name, pattern] of FORBIDDEN_IN_ENGINE) {
        expect(pattern.test(code), `${relative(SRC, file)}: ${name}`).toBe(false);
      }
    }
  });
});
