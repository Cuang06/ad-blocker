/**
 * engine/wasm_bridge.js
 * Lớp cầu nối JavaScript <-> C++ WebAssembly (engine/adblock_wasm.wasm).
 * Quản lý an toàn bộ nhớ Heap của WebAssembly khi truyền chuỗi lớn (easylist.txt ~2.15 MB)
 * và tương thích hoàn toàn với Chrome Extension Manifest V3 Service Worker, Trình duyệt & Node.js.
 */

import createAdblockWasmModule from './adblock_wasm.js';

export class WasmAdblockEngine {
    constructor(wasmModule) {
        this.mod = wasmModule;
        this.isLoaded = false;
        this.initDurationMs = 0;

        // Bộ đệm tĩnh tái sử dụng (4 KB) trên Heap WASM để tránh gọi _malloc/_free mỗi lần quét URL
        this._urlScratchSize = 4096;
        this._urlScratchPtr = this.mod._malloc(this._urlScratchSize);
    }

    /**
     * Khởi tạo thực thể WebAssembly.
     * Tự động định vị file adblock_wasm.wasm trong môi trường Chrome Extension MV3, Web hoặc Node.js.
     */
    static async create() {
        const mod = await createAdblockWasmModule({
            locateFile(path) {
                if (path.endsWith('.wasm')) {
                    if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function') {
                        return chrome.runtime.getURL(`engine/${path}`);
                    }
                    return new URL(`./${path}`, import.meta.url).href;
                }
                return path;
            }
        });
        return new WasmAdblockEngine(mod);
    }

    /**
     * Cấp phát chuỗi UTF-8 an toàn trên Heap của WebAssembly (tránh tràn Stack với file lớn).
     * @param {string} str
     * @returns {number} Con trỏ bộ nhớ WASM
     */
    _allocString(str) {
        const byteLen = this.mod.lengthBytesUTF8(str) + 1;
        const ptr = this.mod._malloc(byteLen);
        if (!ptr) {
            throw new Error('Không đủ bộ nhớ Heap WebAssembly để cấp phát chuỗi.');
        }
        this.mod.stringToUTF8(str, ptr, byteLen);
        return ptr;
    }

    reset() {
        this.mod._engine_reset();
        this.isLoaded = false;
    }

    parseEasyListLine(rawLine) {
        if (!rawLine || typeof rawLine !== 'string') return '';
        const ptr = this._allocString(rawLine);
        try {
            const resPtr = this.mod._engine_parse_line(ptr);
            return this.mod.UTF8ToString(resPtr);
        } finally {
            this.mod._free(ptr);
        }
    }

    insertPattern(pattern) {
        if (!pattern || typeof pattern !== 'string') return -1;
        const ptr = this._allocString(pattern);
        try {
            return this.mod._engine_insert_pattern(ptr);
        } finally {
            this.mod._free(ptr);
        }
    }

    buildAutomaton() {
        this.mod._engine_build();
        this.isLoaded = true;
    }

    /**
     * Nạp toàn bộ nội dung file easylist.txt vào lõi C++ WebAssembly và dựng cây DFA Aho-Corasick.
     * @param {string} easylistText
     */
    loadEasyList(easylistText) {
        const t0 = performance.now();
        const ptr = this._allocString(easylistText);
        try {
            const uniqueCount = this.mod._engine_load_easylist(ptr);
            this.isLoaded = true;
            this.initDurationMs = Number((performance.now() - t0).toFixed(2));
            return {
                uniquePatterns: uniqueCount,
                initDurationMs: this.initDurationMs,
                stats: this.getStats()
            };
        } finally {
            this.mod._free(ptr);
        }
    }

    /**
     * Quét URL qua cây DFA Aho-Corasick trong C++ WebAssembly.
     * @param {string} url
     * @returns {{ matched: boolean, patternId: number, pattern: string | null }}
     */
    matchUrl(url) {
        if (!url || typeof url !== 'string') {
            return { matched: false, patternId: -1, pattern: null };
        }
        const byteLen = this.mod.lengthBytesUTF8(url) + 1;
        let ptr = this._urlScratchPtr;
        let dynamicAlloc = false;

        if (byteLen > this._urlScratchSize) {
            ptr = this.mod._malloc(byteLen);
            dynamicAlloc = true;
        }
        try {
            this.mod.stringToUTF8(url, ptr, byteLen);
            const patId = this.mod._engine_match_url(ptr);
            if (patId === -1) {
                return { matched: false, patternId: -1, pattern: null };
            }
            const patPtr = this.mod._engine_get_pattern(patId);
            const pattern = this.mod.UTF8ToString(patPtr);
            return {
                matched: true,
                patternId: patId,
                pattern
            };
        } finally {
            if (dynamicAlloc) {
                this.mod._free(ptr);
            }
        }
    }

    /**
     * Lấy danh sách CSS Selector (Cosmetic Filtering) áp dụng cho tên miền hiện tại.
     * @param {string} hostname
     * @param {number} maxGeneric - Số luật generic tối đa trả về (mặc định 150)
     * @returns {string[]}
     */
    getCosmeticSelectors(hostname, maxGeneric = 150) {
        const ptr = this._allocString(hostname || '');
        try {
            const resPtr = this.mod._engine_get_cosmetic_selectors(ptr, maxGeneric);
            const raw = this.mod.UTF8ToString(resPtr);
            if (!raw) return [];
            return raw.split('\n').filter((s) => s.length > 0);
        } finally {
            this.mod._free(ptr);
        }
    }

    getStats() {
        const memoryBytes = this.mod._engine_get_memory_bytes();
        return {
            totalLines: this.mod._engine_get_total_lines(),
            validRules: this.mod._engine_get_valid_rules(),
            uniquePatterns: this.mod._engine_get_unique_patterns(),
            nodeCount: this.mod._engine_get_node_count(),
            memoryBytes,
            memoryMB: Number((memoryBytes / (1024 * 1024)).toFixed(2)),
            cosmeticGenericCount: this.mod._engine_get_cosmetic_generic_count(),
            cosmeticDomainCount: this.mod._engine_get_cosmetic_domain_count(),
            initDurationMs: this.initDurationMs
        };
    }
}
