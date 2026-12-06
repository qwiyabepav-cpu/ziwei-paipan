/**
 * 零原生依赖内存倒排索引与 256 槽位 LRU 缓存引擎。
 * 提供 32 位 FNV-1a 二元组哈希、有序 Uint32Array 双指针交集与倒排拉链检索。
 */

import type { ZiweiChart } from './types';

export const DEFAULT_LRU_CAPACITY = 256;
export const DEFAULT_BIGRAM_CLEAN_RE = /[\s，。；：！？、“”‘’（）()\[\]【】「」]/g;
export const LIBRARY_BIGRAM_CLEAN_RE = /[\s，。；：！？、“”‘’（）()\[\]【】「」|#*`>-]/g;

const FNV1A_OFFSET_32 = 0x811c9dc5;
const FNV1A_PRIME_32 = 0x01000193;

/**
 * 32-bit FNV-1a hash for a 2-character bigram string or two UTF-16 code units.
 */
export function hashBigram32(bigram: string): number;
export function hashBigram32(code0: number, code1: number): number;
export function hashBigram32(a: string | number, b?: number): number {
  let h = FNV1A_OFFSET_32;
  if (typeof a === 'number') {
    const c0 = a & 0xffff;
    const c1 = (b ?? 0) & 0xffff;
    h = Math.imul(h ^ (c0 & 0xff), FNV1A_PRIME_32);
    h = Math.imul(h ^ ((c0 >>> 8) & 0xff), FNV1A_PRIME_32);
    h = Math.imul(h ^ (c1 & 0xff), FNV1A_PRIME_32);
    h = Math.imul(h ^ ((c1 >>> 8) & 0xff), FNV1A_PRIME_32);
    return h >>> 0;
  }
  for (let i = 0; i < a.length; i += 1) {
    const c = a.charCodeAt(i);
    h = Math.imul(h ^ (c & 0xff), FNV1A_PRIME_32);
    h = Math.imul(h ^ ((c >>> 8) & 0xff), FNV1A_PRIME_32);
  }
  return h >>> 0;
}

/**
 * 32-bit FNV-1a hash for arbitrary UTF-16 strings (used for fast chart/query keys).
 */
export function hashString32(text: string, seed = FNV1A_OFFSET_32): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h = Math.imul(h ^ (c & 0xff), FNV1A_PRIME_32);
    h = Math.imul(h ^ ((c >>> 8) & 0xff), FNV1A_PRIME_32);
  }
  return h >>> 0;
}

/**
 * Extracts sorted, deduplicated 32-bit FNV-1a bigram hashes as a compact `Uint32Array`.
 */
export function extractBigramHashes(
  text: string,
  cleanRe: RegExp = DEFAULT_BIGRAM_CLEAN_RE,
): Uint32Array {
  if (!text) return new Uint32Array(0);
  const clean = text.replace(cleanRe, '');
  const len = clean.length;
  if (len < 2) return new Uint32Array(0);

  const raw = new Uint32Array(len - 1);
  for (let i = 0; i < len - 1; i += 1) {
    raw[i] = hashBigram32(clean.charCodeAt(i), clean.charCodeAt(i + 1));
  }
  raw.sort();

  let unique = 1;
  for (let i = 1; i < raw.length; i += 1) {
    if (raw[i] !== raw[unique - 1]) {
      raw[unique] = raw[i];
      unique += 1;
    }
  }
  return unique === raw.length ? raw : raw.slice(0, unique);
}

/**
 * Two-pointer intersection count on two ascending sorted unique `Uint32Array` arrays.
 */
export function countSortedOverlap(a: Uint32Array, b: Uint32Array): number {
  const lenA = a.length;
  const lenB = b.length;
  if (lenA === 0 || lenB === 0) return 0;

  let i = 0;
  let j = 0;
  let count = 0;
  while (i < lenA && j < lenB) {
    const va = a[i];
    const vb = b[j];
    if (va === vb) {
      count += 1;
      i += 1;
      j += 1;
    } else if (va < vb) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return count;
}

/**
 * Jaccard similarity between two sorted unique `Uint32Array` bigram hash arrays.
 */
export function bigramHashSimilarity(a: Uint32Array, b: Uint32Array): number {
  if (a.length === 0 || b.length === 0) return 0;
  const inter = countSortedOverlap(a, b);
  if (inter === 0) return 0;
  return inter / (a.length + b.length - inter);
}

/**
 * Fixed-capacity O(1) LRU cache backed by JS `Map` insertion ordering.
 */
export class FastLruCache<V> {
  private readonly maxEntries: number;
  private readonly map = new Map<string, V>();

  constructor(maxEntries = DEFAULT_LRU_CAPACITY) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  get capacity(): number {
    return this.maxEntries;
  }

  get size(): number {
    return this.map.size;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  get(key: string): V | undefined {
    const value = this.map.get(key);
    if (value === undefined && !this.map.has(key)) {
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, value as V);
    return value;
  }

  set(key: string, value: V): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next();
      if (!oldest.done) {
        this.map.delete(oldest.value);
      }
    }
    this.map.set(key, value);
  }

  delete(key: string): boolean {
    return this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }
}

export type FastPostingField =
  | 'stars'
  | 'palaces'
  | 'sihua'
  | 'topics'
  | 'tiers'
  | 'patterns'
  | 'ziweiBranch'
  | 'keywords'
  | 'headingStars'
  | 'headingPalaces';

const ALL_POSTING_FIELDS: readonly FastPostingField[] = [
  'stars',
  'palaces',
  'sihua',
  'topics',
  'tiers',
  'patterns',
  'ziweiBranch',
  'keywords',
  'headingStars',
  'headingPalaces',
];

export interface FastIndexDocInput {
  stars?: Iterable<string>;
  palaces?: Iterable<string>;
  sihua?: Iterable<string>;
  topics?: Iterable<string>;
  tiers?: Iterable<string>;
  patterns?: Iterable<string>;
  ziweiBranch?: Iterable<string> | string;
  keywords?: Iterable<string>;
  headingStars?: Iterable<string>;
  headingPalaces?: Iterable<string>;
  bigramHashes: Uint32Array;
}

export interface FastPostingQuery {
  stars?: Iterable<string>;
  palaces?: Iterable<string>;
  sihua?: Iterable<string>;
  topics?: Iterable<string>;
  tiers?: Iterable<string>;
  patterns?: Iterable<string>;
  ziweiBranch?: Iterable<string> | string;
  keywords?: Iterable<string>;
  headingStars?: Iterable<string>;
  headingPalaces?: Iterable<string>;
  bigramHashes?: Uint32Array;
  extraDocIndices?: Iterable<number>;
}

/**
 * In-memory inverted posting-list index storing compact `Uint32Array` posting lists
 * for structured tags and 32-bit FNV-1a bigrams, plus per-document sorted unique bigram hashes.
 */
export class FastInvertedIndex {
  readonly docCount: number;
  readonly docBigrams: Uint32Array[];

  private readonly fieldPostings: Record<FastPostingField, Map<string, Uint32Array>>;
  private readonly bigramPostings: Map<number, Uint32Array>;
  private readonly seenGen: Uint32Array;
  private currentGen = 0;

  constructor(docs: FastIndexDocInput[]) {
    this.docCount = docs.length;
    this.docBigrams = new Array<Uint32Array>(docs.length);
    this.seenGen = new Uint32Array(docs.length);

    const tmpFields: Record<FastPostingField, Map<string, number[]>> = {
      stars: new Map(),
      palaces: new Map(),
      sihua: new Map(),
      topics: new Map(),
      tiers: new Map(),
      patterns: new Map(),
      ziweiBranch: new Map(),
      keywords: new Map(),
      headingStars: new Map(),
      headingPalaces: new Map(),
    };
    const tmpBigrams = new Map<number, number[]>();

    const appendTag = (map: Map<string, number[]>, key: string, docIdx: number) => {
      if (!key) return;
      let list = map.get(key);
      if (!list) {
        list = [docIdx];
        map.set(key, list);
      } else if (list[list.length - 1] !== docIdx) {
        list.push(docIdx);
      }
    };

    const appendIterable = (
      map: Map<string, number[]>,
      values: Iterable<string> | string | undefined,
      docIdx: number,
    ) => {
      if (!values) return;
      if (typeof values === 'string') {
        appendTag(map, values, docIdx);
        return;
      }
      for (const v of values) {
        appendTag(map, v, docIdx);
      }
    };

    for (let docIdx = 0; docIdx < docs.length; docIdx += 1) {
      const doc = docs[docIdx];
      appendIterable(tmpFields.stars, doc.stars, docIdx);
      appendIterable(tmpFields.palaces, doc.palaces, docIdx);
      appendIterable(tmpFields.sihua, doc.sihua, docIdx);
      appendIterable(tmpFields.topics, doc.topics, docIdx);
      appendIterable(tmpFields.tiers, doc.tiers, docIdx);
      appendIterable(tmpFields.patterns, doc.patterns, docIdx);
      appendIterable(tmpFields.ziweiBranch, doc.ziweiBranch, docIdx);
      appendIterable(tmpFields.keywords, doc.keywords, docIdx);
      appendIterable(tmpFields.headingStars, doc.headingStars, docIdx);
      appendIterable(tmpFields.headingPalaces, doc.headingPalaces, docIdx);

      const hashes = doc.bigramHashes;
      this.docBigrams[docIdx] = hashes;
      for (let j = 0; j < hashes.length; j += 1) {
        const h = hashes[j];
        let list = tmpBigrams.get(h);
        if (!list) {
          list = [docIdx];
          tmpBigrams.set(h, list);
        } else if (list[list.length - 1] !== docIdx) {
          list.push(docIdx);
        }
      }
    }

    const freezeMap = (src: Map<string, number[]>): Map<string, Uint32Array> => {
      const out = new Map<string, Uint32Array>();
      for (const [k, arr] of src) {
        out.set(k, Uint32Array.from(arr));
      }
      return out;
    };

    this.fieldPostings = {
      stars: freezeMap(tmpFields.stars),
      palaces: freezeMap(tmpFields.palaces),
      sihua: freezeMap(tmpFields.sihua),
      topics: freezeMap(tmpFields.topics),
      tiers: freezeMap(tmpFields.tiers),
      patterns: freezeMap(tmpFields.patterns),
      ziweiBranch: freezeMap(tmpFields.ziweiBranch),
      keywords: freezeMap(tmpFields.keywords),
      headingStars: freezeMap(tmpFields.headingStars),
      headingPalaces: freezeMap(tmpFields.headingPalaces),
    };

    this.bigramPostings = new Map<number, Uint32Array>();
    for (const [h, arr] of tmpBigrams) {
      this.bigramPostings.set(h, Uint32Array.from(arr));
    }
  }

  getPostings(field: FastPostingField, key: string): Uint32Array | undefined {
    return this.fieldPostings[field].get(key);
  }

  hasFieldKey(field: FastPostingField, key: string): boolean {
    return this.fieldPostings[field].has(key);
  }

  getBigramPostings(hash: number): Uint32Array | undefined {
    return this.bigramPostings.get(hash);
  }

  getDocBigrams(docIdx: number): Uint32Array {
    return this.docBigrams[docIdx];
  }

  get uniqueBigramCount(): number {
    return this.bigramPostings.size;
  }

  getFieldKeys(field: FastPostingField): IterableIterator<string> {
    return this.fieldPostings[field].keys();
  }

  /**
   * Returns the smallest posting list among the given bigram hashes (for rapid phrase prefiltering).
   */
  findSmallestBigramPosting(hashes: Uint32Array): Uint32Array | undefined {
    if (hashes.length === 0) return undefined;
    let smallest: Uint32Array | undefined;
    for (let i = 0; i < hashes.length; i += 1) {
      const p = this.bigramPostings.get(hashes[i]);
      if (!p) return new Uint32Array(0);
      if (!smallest || p.length < smallest.length) {
        smallest = p;
      }
    }
    return smallest;
  }

  /**
   * Collects unique candidate doc indices matching the union of specified posting lists
   * using an O(1) generation counter (no O(N) array clearing per query).
   */
  collectCandidates(query: FastPostingQuery): number[] {
    this.currentGen += 1;
    if (this.currentGen >= 0xffffffff) {
      this.seenGen.fill(0);
      this.currentGen = 1;
    }
    const gen = this.currentGen;
    const seen = this.seenGen;
    const candidates: number[] = [];

    const addList = (list: Uint32Array | undefined) => {
      if (!list) return;
      for (let i = 0; i < list.length; i += 1) {
        const idx = list[i];
        if (seen[idx] !== gen) {
          seen[idx] = gen;
          candidates.push(idx);
        }
      }
    };

    const addFieldValues = (
      field: FastPostingField,
      values: Iterable<string> | string | undefined,
    ) => {
      if (!values) return;
      const map = this.fieldPostings[field];
      if (typeof values === 'string') {
        addList(map.get(values));
        return;
      }
      for (const v of values) {
        addList(map.get(v));
      }
    };

    for (const field of ALL_POSTING_FIELDS) {
      addFieldValues(field, query[field]);
    }

    if (query.bigramHashes) {
      const hashes = query.bigramHashes;
      for (let i = 0; i < hashes.length; i += 1) {
        addList(this.bigramPostings.get(hashes[i]));
      }
    }

    if (query.extraDocIndices) {
      for (const idx of query.extraDocIndices) {
        if (idx >= 0 && idx < this.docCount && seen[idx] !== gen) {
          seen[idx] = gen;
          candidates.push(idx);
        }
      }
    }

    return candidates;
  }
}

/**
 * Computes a fast deterministic fingerprint for a `ZiweiChart` covering all palace positions,
 * stars, brightness levels, and four-transformations without calling `detectPatterns`.
 */
export function computeChartFingerprint(chart: ZiweiChart): string {
  let h1 = FNV1A_OFFSET_32;
  let h2 = 0x9e3779b9;

  const mixInt = (v: number) => {
    h1 = Math.imul(h1 ^ (v & 0xff), FNV1A_PRIME_32);
    h2 = Math.imul(h2 ^ ((v + 17) & 0xff), 0x85ebca6b);
  };

  const mixStr = (s: string) => {
    for (let i = 0; i < s.length; i += 1) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ (c & 0xff), FNV1A_PRIME_32);
      h1 = Math.imul(h1 ^ ((c >>> 8) & 0xff), FNV1A_PRIME_32);
      h2 = Math.imul(h2 ^ c, 0x85ebca6b);
    }
    mixInt(0x7f);
  };

  mixInt(chart.mingGongBranch);
  mixInt(chart.shenGongBranch);
  mixInt(chart.ziweiPos);
  mixInt(chart.birthInfo.gender === 'male' ? 1 : 2);
  mixInt(chart.lunarInfo?.yearStem ?? 0);

  for (let i = 0; i < chart.palaces.length; i += 1) {
    const p = chart.palaces[i];
    mixInt(p.branch);
    mixStr(p.name);
    for (let j = 0; j < p.stars.length; j += 1) {
      const s = p.stars[j];
      mixStr(s.name);
      mixStr(s.type);
      if (s.siHua) mixStr(s.siHua);
      if (s.brightnessRaw) mixStr(s.brightnessRaw);
      else if (s.brightness) mixStr(s.brightness);
    }
  }

  return `${chart.birthInfo.gender[0]}${chart.mingGongBranch}:${chart.shenGongBranch}:${chart.ziweiPos}:${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
}
