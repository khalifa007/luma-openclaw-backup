/**
 * Simple bounded LRU cache backed by a Map.
 * Map iteration order is insertion order, so we delete-and-re-set on access
 * to maintain LRU ordering. When maxSize is exceeded, the oldest entry is evicted.
 */
export class LRUCache {
    constructor(maxSize) {
        this.maxSize = maxSize;
        this.map = new Map();
    }

    get(key) {
        if (!this.map.has(key)) return undefined;
        const value = this.map.get(key);
        // Move to end (most recently used)
        this.map.delete(key);
        this.map.set(key, value);
        return value;
    }

    set(key, value) {
        if (this.map.has(key)) {
            this.map.delete(key);
        } else if (this.map.size >= this.maxSize) {
            // Evict the least recently used (first entry)
            const oldest = this.map.keys().next().value;
            this.map.delete(oldest);
        }
        this.map.set(key, value);
    }

    delete(key) {
        this.map.delete(key);
    }

    get size() {
        return this.map.size;
    }
}
