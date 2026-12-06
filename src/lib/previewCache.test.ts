import { describe, expect, it, vi } from 'vitest';
import {
  binaryPreviewCache,
  buildFileCacheKey,
  clearAllPreviewCaches,
  docxHtmlCache,
  getPreviewCacheSnapshot,
  LruCache,
  pdfThumbnailCache,
} from './previewCache';

describe('LruCache & PreviewCache', () => {
  it('enforces maxEntries and promotes MRU items on get', () => {
    const evicted: string[] = [];
    const cache = new LruCache<string>({
      maxEntries: 2,
      maxBytes: 1024,
      onEvict: (key) => evicted.push(key),
    });

    expect(cache.set('a', 'alpha', 10)).toBe(true);
    expect(cache.set('b', 'beta', 10)).toBe(true);
    // Access 'a' so 'b' becomes least-recently-used.
    expect(cache.get('a')).toBe('alpha');
    expect(cache.set('c', 'gamma', 10)).toBe(true);

    expect(evicted).toEqual(['b']);
    expect(cache.has('b')).toBe(false);
    expect(cache.get('a')).toBe('alpha');
    expect(cache.get('c')).toBe('gamma');
    expect(cache.stats().evictions).toBe(1);
    expect(cache.stats().hits).toBe(3);
    expect(cache.stats().misses).toBe(0);
  });

  it('evicts oldest items to stay within maxBytes budget and rejects oversized entries', () => {
    const onEvict = vi.fn();
    const cache = new LruCache<string>({
      maxEntries: 10,
      maxBytes: 100,
      onEvict,
    });

    expect(cache.set('k1', '1', 60)).toBe(true);
    expect(cache.set('k2', '2', 30)).toBe(true);
    expect(cache.stats().totalBytes).toBe(90);

    // Adding 50 bytes must evict k1 (60 bytes) so total becomes 30 + 50 = 80 <= 100.
    expect(cache.set('k3', '3', 50)).toBe(true);
    expect(onEvict).toHaveBeenCalledWith('k1', '1');
    expect(cache.has('k1')).toBe(false);
    expect(cache.stats().totalBytes).toBe(80);

    // Entry larger than maxBytes is rejected without clearing valid items.
    expect(cache.set('too-big', 'x', 200)).toBe(false);
    expect(cache.has('k2')).toBe(true);
    expect(cache.has('k3')).toBe(true);
  });

  it('tracks global preview cache snapshot and clears cleanly', () => {
    clearAllPreviewCaches();
    expect(getPreviewCacheSnapshot().entries).toBe(0);

    const bytes = new Uint8Array(128);
    binaryPreviewCache.set('bin-1', { bytes, mimeType: 'image/png' }, bytes.byteLength);
    docxHtmlCache.set('docx-1', { html: '<p>ok</p>', warningsCount: 0 }, 24);
    pdfThumbnailCache.set('thumb-1', 'data:image/jpeg;base64,abc', 64);

    const snap = getPreviewCacheSnapshot();
    expect(snap.entries).toBe(3);
    expect(snap.totalBytes).toBe(128 + 24 + 64);
    expect(
      buildFileCacheKey({ id: 'f1', modifiedAt: '2026-12-06T00:00:00Z', sizeBytes: 512 }),
    ).toBe('f1:2026-12-06T00:00:00Z:512');

    clearAllPreviewCaches();
    const cleared = getPreviewCacheSnapshot();
    expect(cleared.entries).toBe(0);
    expect(cleared.totalBytes).toBe(0);
    expect(cleared.hits).toBe(0);
    expect(cleared.misses).toBe(0);
  });
});
