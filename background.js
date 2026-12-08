/**
 * background.js — Extension Manifest V2 (Persistent Background Page)
 *
 * Kiến trúc tối giản (Hướng 2 - Firefox / Brave MV2):
 *  1. Nạp lõi C++ WebAssembly (engine/adblock_wasm.wasm) và giữ nguyên cây DFA
 *     trong RAM suốt phiên duyệt web (persistent: true).
 *  2. Chặn trực tiếp mọi request quảng cáo ngay ở lần tải đầu tiên thông qua
 *     chrome.webRequest.onBeforeRequest với cờ ["blocking"] -> { cancel: true }.
 *  3. Cung cấp danh sách CSS Selector (##) cho content.js để ẩn khung quảng cáo trống.
 */

import { WasmAdblockEngine } from './engine/wasm_bridge.js';

let wasmEngine = null;
let initPromise = null;

// Trạng thái người dùng & thống kê (lưu bền vững trong chrome.storage.local)
const state = {
    enabled: true,
    whitelist: [],
    metrics: {
        totalScanned: 0,
        totalBlocked: 0,
        totalScanTimeUs: 0,
        recentBlocks: []
    }
};

// Bộ đếm số quảng cáo đã chặn riêng cho từng tab (tabId -> count)
const tabBlockedCount = new Map();
let saveTimer = null;

// Helper tương thích hoàn toàn giữa Firefox MV2 & Chromium MV2
function storageGet(keys) {
    return new Promise((resolve) => chrome.storage.local.get(keys, (res) => resolve(res || {})));
}

function storageSet(data) {
    return new Promise((resolve) => chrome.storage.local.set(data, () => resolve()));
}

function getActiveTab() {
    return new Promise((resolve) => {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            resolve(tabs && tabs.length > 0 ? tabs[0] : null);
        });
    });
}

function scheduleSaveState() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        storageSet({
            enabled: state.enabled,
            whitelist: state.whitelist,
            metrics: state.metrics
        });
    }, 800);
}

function extractHostname(url) {
    try {
        return new URL(url).hostname.toLowerCase();
    } catch {
        return '';
    }
}

function isHostWhitelisted(hostname) {
    if (!hostname) return false;
    return state.whitelist.some((dom) => hostname === dom || hostname.endsWith(`.${dom}`));
}

function updateTabBadge(tabId) {
    if (typeof tabId !== 'number' || tabId < 0) return;
    const count = (tabBlockedCount.get(tabId) || 0) + 1;
    tabBlockedCount.set(tabId, count);

    const text = count > 999 ? '999+' : String(count);
    try {
        chrome.browserAction.setBadgeText({ tabId, text });
        chrome.browserAction.setBadgeBackgroundColor({ tabId, color: '#ef4444' });
    } catch {
        // Bỏ qua nếu tab vừa đóng
    }
}

/**
 * Khởi tạo lõi C++ WebAssembly và nạp blocklist/easylist.txt đúng 1 lần duy nhất.
 */
async function ensureReady() {
    if (wasmEngine && wasmEngine.isLoaded) return wasmEngine;

    if (!initPromise) {
        initPromise = (async () => {
            const stored = await storageGet(['enabled', 'whitelist', 'metrics']);
            if (typeof stored.enabled === 'boolean') state.enabled = stored.enabled;
            if (Array.isArray(stored.whitelist)) state.whitelist = stored.whitelist;
            if (stored.metrics && typeof stored.metrics === 'object') {
                state.metrics = { ...state.metrics, ...stored.metrics };
                if (!Array.isArray(state.metrics.recentBlocks)) state.metrics.recentBlocks = [];
            }

            const engine = await WasmAdblockEngine.create();
            const res = await fetch(chrome.runtime.getURL('blocklist/easylist.txt'));
            if (!res.ok) throw new Error(`Không đọc được blocklist/easylist.txt (HTTP ${res.status})`);

            const info = engine.loadEasyList(await res.text());
            wasmEngine = engine;

            console.log(
                `[Aho-Corasick Wasm MV2] Sẵn sàng trong ${info.initDurationMs} ms | ` +
                `${info.stats.uniquePatterns} rules | ${info.stats.nodeCount} nodes | ${info.stats.memoryMB} MB`
            );
            return wasmEngine;
        })().catch((err) => {
            initPromise = null;
            console.error('[Aho-Corasick Wasm MV2] Lỗi khởi tạo:', err);
            throw err;
        });
    }
    return initPromise;
}

// ============================================================================
// 1. CHẶN REQUEST TRỰC TIẾP BẰNG C++ WEBASSEMBLY (AHO-CORASICK + BLOCKING)
// ============================================================================
chrome.webRequest.onBeforeRequest.addListener(
    (details) => {
        if (!state.enabled || !wasmEngine || !wasmEngine.isLoaded) return {};
        if (details.type === 'main_frame') return {};
        if (!details.url.startsWith('http://') && !details.url.startsWith('https://')) return {};

        const initiatorHost = extractHostname(details.originUrl || details.documentUrl || details.initiator || '');
        if (isHostWhitelisted(initiatorHost)) return {};

        const t0 = performance.now();
        const result = wasmEngine.matchUrl(details.url);
        const scanUs = (performance.now() - t0) * 1000;

        state.metrics.totalScanned++;
        state.metrics.totalScanTimeUs += scanUs;

        if (result.matched && result.pattern) {
            state.metrics.totalBlocked++;
            state.metrics.recentBlocks.unshift({
                timestamp: Date.now(),
                url: details.url.length > 150 ? `${details.url.slice(0, 147)}...` : details.url,
                pattern: result.pattern,
                scanUs: Number(scanUs.toFixed(2))
            });
            if (state.metrics.recentBlocks.length > 25) {
                state.metrics.recentBlocks.length = 25;
            }

            updateTabBadge(details.tabId);
            scheduleSaveState();

            // Ra lệnh cho trình duyệt HỦY request quảng cáo ngay lập tức!
            return { cancel: true };
        }

        scheduleSaveState();
        return {};
    },
    { urls: ['http://*/*', 'https://*/*'] },
    ['blocking']
);

// ============================================================================
// 2. QUẢN LÝ BADGE KHI TẢI LẠI HOẶC ĐÓNG TAB
// ============================================================================
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === 'loading' && changeInfo.url) {
        tabBlockedCount.set(tabId, 0);
        try {
            chrome.browserAction.setBadgeText({ tabId, text: '' });
        } catch {
            // Bỏ qua
        }
    }
});

chrome.tabs.onRemoved.addListener((tabId) => {
    tabBlockedCount.delete(tabId);
});

// ============================================================================
// 3. GIAO TIẾP VỚI CONTENT.JS VÀ POPUP.JS
// ============================================================================
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    (async () => {
        const engine = await ensureReady();

        switch (message.type) {
            case 'GET_COSMETIC_SELECTORS': {
                const hostname = (message.hostname || '').toLowerCase();
                if (!state.enabled || isHostWhitelisted(hostname)) {
                    sendResponse({ enabled: false, selectors: [] });
                    return;
                }
                sendResponse({
                    enabled: true,
                    selectors: engine.getCosmeticSelectors(hostname, 180)
                });
                return;
            }

            case 'GET_POPUP_DATA': {
                const activeTab = await getActiveTab();
                const currentHost = activeTab && activeTab.url ? extractHostname(activeTab.url) : '';
                const currentTabCount = activeTab ? (tabBlockedCount.get(activeTab.id) || 0) : 0;
                const avgScanUs = state.metrics.totalScanned > 0
                    ? Number((state.metrics.totalScanTimeUs / state.metrics.totalScanned).toFixed(2))
                    : 0;

                sendResponse({
                    enabled: state.enabled,
                    currentHost,
                    isSiteWhitelisted: isHostWhitelisted(currentHost),
                    currentTabCount,
                    engineStats: engine.getStats(),
                    metrics: { ...state.metrics, avgScanUs }
                });
                return;
            }

            case 'TOGGLE_GLOBAL': {
                state.enabled = Boolean(message.enabled);
                await storageSet({ enabled: state.enabled });
                sendResponse({ enabled: state.enabled });
                return;
            }

            case 'TOGGLE_SITE_WHITELIST': {
                const host = (message.hostname || '').toLowerCase();
                if (host) {
                    const idx = state.whitelist.indexOf(host);
                    if (idx === -1) state.whitelist.push(host);
                    else state.whitelist.splice(idx, 1);
                    await storageSet({ whitelist: state.whitelist });
                }
                sendResponse({ isSiteWhitelisted: isHostWhitelisted(host) });
                return;
            }

            case 'TEST_MANUAL_URL': {
                const url = (message.url || '').trim();
                const t0 = performance.now();
                const res = engine.matchUrl(url);
                const scanUs = Number(((performance.now() - t0) * 1000).toFixed(2));
                sendResponse({ url, matched: res.matched, pattern: res.pattern, scanUs });
                return;
            }

            case 'RESET_STATS': {
                state.metrics = {
                    totalScanned: 0,
                    totalBlocked: 0,
                    totalScanTimeUs: 0,
                    recentBlocks: []
                };
                tabBlockedCount.clear();
                await storageSet({ metrics: state.metrics });
                sendResponse({ ok: true });
                return;
            }

            default:
                sendResponse({ error: 'Unknown message type' });
        }
    })().catch((err) => {
        sendResponse({ error: err.message || String(err) });
    });

    return true;
});

// Nạp ngay lõi C++ WebAssembly khi tiện ích khởi chạy
ensureReady();
