export interface LruCacheOptions<V> {
  maxEntries: number;
  maxBytes: number;
  onEvict?: (key: string, value: V) => void;
  onChange?: (kind: 'mutate' | 'read') => void;
}

export interface LruCacheStats {
  entries: number;
  totalBytes: number;
  maxBytes: number;
  hits: number;
  misses: number;
  evictions: number;
}

interface CacheEntry<V> {
  value: V;
  sizeBytes: number;
}

export class LruCache<V> {
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly onEvict?: (key: string, value: V) => void;
  private readonly onChange?: (kind: 'mutate' | 'read') => void;
  private readonly map = new Map<string, CacheEntry<V>>();

  private totalBytes = 0;
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(options: LruCacheOptions<V>) {
    this.maxEntries = Math.max(1, options.maxEntries);
    this.maxBytes = Math.max(1, options.maxBytes);
    this.onEvict = options.onEvict;
    this.onChange = options.onChange;
  }

  get(key: string): V | undefined {
    const existing = this.map.get(key);
    if (!existing) {
      this.misses += 1;
      this.onChange?.('read');
      return undefined;
    }

    this.hits += 1;
    // Promote to most-recently-used position.
    this.map.delete(key);
    this.map.set(key, existing);
    this.onChange?.('read');
    return existing.value;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  set(key: string, value: V, sizeBytes: number): boolean {
    const normalizedBytes = Math.max(1, Math.floor(sizeBytes));
    if (normalizedBytes > this.maxBytes) {
      return false;
    }

    const previous = this.map.get(key);
    if (previous) {
      this.totalBytes -= previous.sizeBytes;
      this.map.delete(key);
    }

    while (
      this.map.size >= this.maxEntries ||
      this.totalBytes + normalizedBytes > this.maxBytes
    ) {
      const oldestKey = this.map.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      const oldestEntry = this.map.get(oldestKey);
      this.map.delete(oldestKey);
      if (oldestEntry) {
        this.totalBytes -= oldestEntry.sizeBytes;
        this.evictions += 1;
        this.onEvict?.(oldestKey, oldestEntry.value);
      }
    }

    this.map.set(key, { value, sizeBytes: normalizedBytes });
    this.totalBytes += normalizedBytes;
    this.onChange?.('mutate');
    return true;
  }

  delete(key: string): boolean {
    const existing = this.map.get(key);
    if (!existing) return false;
    this.map.delete(key);
    this.totalBytes -= existing.sizeBytes;
    this.onChange?.('mutate');
    return true;
  }

  clear(resetCounters = false): void {
    if (this.onEvict) {
      for (const [k, entry] of this.map.entries()) {
        this.onEvict(k, entry.value);
      }
    }
    this.map.clear();
    this.totalBytes = 0;
    if (resetCounters) {
      this.hits = 0;
      this.misses = 0;
      this.evictions = 0;
    }
    this.onChange?.('mutate');
  }

  stats(): LruCacheStats {
    return {
      entries: this.map.size,
      totalBytes: this.totalBytes,
      maxBytes: this.maxBytes,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
    };
  }
}

export interface BinaryPreviewCacheEntry {
  bytes: Uint8Array;
  mimeType: string | null;
}

export interface DocxHtmlCacheEntry {
  html: string;
  warningsCount: number;
}

export interface PreviewCacheSnapshot {
  entries: number;
  totalBytes: number;
  maxBytes: number;
  hits: number;
  misses: number;
  evictions: number;
}

const listeners = new Set<() => void>();
let readNotifyQueued = false;

function computeSnapshot(): PreviewCacheSnapshot {
  const b = binaryPreviewCache.stats();
  const d = docxHtmlCache.stats();
  const p = pdfThumbnailCache.stats();
  return {
    entries: b.entries + d.entries + p.entries,
    totalBytes: b.totalBytes + d.totalBytes + p.totalBytes,
    maxBytes: b.maxBytes + d.maxBytes + p.maxBytes,
    hits: b.hits + d.hits + p.hits,
    misses: b.misses + d.misses + p.misses,
    evictions: b.evictions + d.evictions + p.evictions,
  };
}

let cachedSnapshot: PreviewCacheSnapshot = {
  entries: 0,
  totalBytes: 0,
  maxBytes: (24 + 8 + 6) * 1024 * 1024,
  hits: 0,
  misses: 0,
  evictions: 0,
};

function emitListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function handleCacheChange(kind: 'mutate' | 'read'): void {
  cachedSnapshot = computeSnapshot();
  if (kind === 'mutate') {
    emitListeners();
    return;
  }
  if (!readNotifyQueued) {
    readNotifyQueued = true;
    queueMicrotask(() => {
      readNotifyQueued = false;
      emitListeners();
    });
  }
}

export const binaryPreviewCache = new LruCache<BinaryPreviewCacheEntry>({
  maxEntries: 16,
  maxBytes: 24 * 1024 * 1024,
  onChange: handleCacheChange,
});

export const docxHtmlCache = new LruCache<DocxHtmlCacheEntry>({
  maxEntries: 20,
  maxBytes: 8 * 1024 * 1024,
  onChange: handleCacheChange,
});

export const pdfThumbnailCache = new LruCache<string>({
  maxEntries: 100,
  maxBytes: 6 * 1024 * 1024,
  onChange: handleCacheChange,
});

cachedSnapshot = computeSnapshot();

export function buildFileCacheKey(file: {
  id: string;
  modifiedAt: string | null;
  sizeBytes: number;
}): string {
  return `${file.id}:${file.modifiedAt ?? 'none'}:${file.sizeBytes}`;
}

export function subscribePreviewCache(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPreviewCacheSnapshot(): PreviewCacheSnapshot {
  return cachedSnapshot;
}

export function clearAllPreviewCaches(): void {
  binaryPreviewCache.clear(true);
  docxHtmlCache.clear(true);
  pdfThumbnailCache.clear(true);
  cachedSnapshot = computeSnapshot();
  emitListeners();
}
