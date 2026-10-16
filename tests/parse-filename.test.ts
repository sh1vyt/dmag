import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseContentFilename,
  tryParseContentFilename,
  FilenameParseError,
} from '../src/core/parse-filename.ts';

describe('parseContentFilename', () => {
  it('parses a 2026 baseline filename with year prefix', () => {
    const parsed = parseContentFilename('2026 抖音创作指南必发网络彩票平台--昌源财经.md');
    assert.equal(parsed.year, '2026');
    assert.equal(parsed.title, '2026 抖音创作指南必发网络彩票平台');
    assert.equal(parsed.source, '昌源财经');
    assert.equal(parsed.stem, '2026 抖音创作指南必发网络彩票平台--昌源财经');
  });

  it('parses a filename without a year prefix', () => {
    const parsed = parseContentFilename('总结指南：快3大小计划网--网易食品.md');
    assert.equal(parsed.year, null);
    assert.equal(parsed.title, '总结指南：快3大小计划网');
    assert.equal(parsed.source, '网易食品');
  });

  it('trims whitespace around title and source suffix', () => {
    const parsed = parseContentFilename('  2026 标题  --  某财经  .md');
    assert.equal(parsed.title, '2026 标题');
    assert.equal(parsed.source, '某财经');
  });

  it('supports a custom separator', () => {
    const parsed = parseContentFilename('2026 标题@@来源.md', '@@');
    assert.equal(parsed.title, '2026 标题');
    assert.equal(parsed.source, '来源');
  });

  it('rejects non-markdown, empty and malformed names', () => {
    assert.throws(() => parseContentFilename('2026 标题--来源.txt'), FilenameParseError);
    assert.throws(() => parseContentFilename(''), FilenameParseError);
    assert.throws(() => parseContentFilename('2026 标题.md'), FilenameParseError);
    assert.throws(() => parseContentFilename('2026 --来源.md'), FilenameParseError);
    assert.throws(() => parseContentFilename('2026 标题--.md'), FilenameParseError);
    assert.throws(() => parseContentFilename('2026 标题--A--B.md'), FilenameParseError);
  });

  it('tryParse returns null on failure instead of throwing', () => {
    assert.equal(tryParseContentFilename('not-a-match.md'), null);
    assert.equal(tryParseContentFilename('2026 标题--来源.md')?.source, '来源');
  });
});
