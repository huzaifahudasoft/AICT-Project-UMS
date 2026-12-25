import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { roles, staffGrants } from '@/lib/auth';
import { collectionsByOwner } from '@/lib/db';

const contract = readFileSync('docs/ARCHITECTURE_CONTRACT.md', 'utf8');
const matrix = readFileSync('docs/TRACEABILITY_MATRIX.md', 'utf8');

describe('v1.0 architecture references', () => {
  it('keeps the collection registry and both persistence tables in agreement', () => {
    const names = Object.values(collectionsByOwner).flat().sort();
    const dictionary = [...contract.matchAll(/^\|\s*\d{2}\s*\|\s*`(\w+)`/gm)].map((row) => row[1]);
    const inventory = matrix.slice(matrix.indexOf('## Persistence trace'));
    const ownedNames = inventory
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .flatMap((line) =>
        [...(line.split('|')[2] ?? '').matchAll(/`(\w+)`/g)].map((name) => name[1]),
      );

    expect(names).toHaveLength(35);
    expect(new Set(names).size).toBe(35);
    expect(dictionary.sort()).toEqual(names);
    expect(ownedNames.sort()).toEqual(names);
  });

  it('locks the four roles and six Staff grants to the decision tables', () => {
    const documentedRoles = [...contract.matchAll(/^\|\s*`([A-Z]+)` →/gm)].map((row) => row[1]);
    const grants = [...contract.matchAll(/^\|\s*`([a-z]+\.[a-z]+)`\s*\|/gm)].map((row) => row[1]);
    expect(roles).toHaveLength(4);
    expect(roles).toEqual(documentedRoles);
    expect(staffGrants).toHaveLength(6);
    expect(staffGrants).toEqual(grants);
  });

  it('preserves all B → F → T links, including the cross-cutting scenarios on SRS p. 10', () => {
    const additional: Record<string, string> = {
      F01: 'T12',
      F08: 'T12',
      F06: 'T13',
      F07: 'T13',
      F11: 'T14',
    };
    const expected = Array.from({ length: 11 }, (_, index) => {
      const id = String(index + 1).padStart(2, '0');
      return [`B${id}`, `F${id}`, `T${id}`, additional[`F${id}`]].filter(Boolean);
    });
    for (const reference of [contract, matrix]) {
      const links = reference
        .split('\n')
        .filter((line) => /^\|\s*B\d{2}\s*\|/.test(line))
        .map((line) => line.match(/\b[BFT]\d{2}\b/g));
      expect(links).toEqual(expected);
    }
  });
});
