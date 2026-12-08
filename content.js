/**
 * content.js — Cosmetic Filtering tối giản (Manifest V2)
 *
 * Vì mọi request quảng cáo đã bị chặn trực tiếp ở tầng mạng bởi background.js (webRequestBlocking),
 * content.js chỉ làm đúng 1 việc duy nhất: nhận các CSS Selector (luật ## từ EasyList)
 * do lõi C++ WebAssembly trích xuất và tiêm thẻ <style> để ẩn các khung quảng cáo trống.
 */

(() => {
    const hostname = window.location.hostname.toLowerCase();
    if (!hostname) return;

    function applyRulesToSheet(styleEl, selectors) {
        const sheet = styleEl.sheet;
        if (!sheet) return;
        for (const selector of selectors) {
            if (!selector || selector.length > 240) continue;
            try {
                sheet.insertRule(
                    `${selector} { display: none !important; visibility: hidden !important; }`,
                    sheet.cssRules.length
                );
            } catch {
                // Bỏ qua selector không hợp lệ trên trình duyệt
            }
        }
    }

    function injectCosmeticStyle(selectors) {
        if (!Array.isArray(selectors) || selectors.length === 0) return;

        const styleEl = document.createElement('style');
        styleEl.id = 'ac-wasm-cosmetic-style';
        styleEl.type = 'text/css';

        const root = document.head || document.documentElement;
        if (root) {
            root.appendChild(styleEl);
            applyRulesToSheet(styleEl, selectors);
        } else {
            document.addEventListener('DOMContentLoaded', () => {
                (document.head || document.documentElement).appendChild(styleEl);
                applyRulesToSheet(styleEl, selectors);
            }, { once: true });
        }
    }

    chrome.runtime.sendMessage(
        { type: 'GET_COSMETIC_SELECTORS', hostname },
        (response) => {
            if (chrome.runtime.lastError || !response || !response.enabled) return;
            injectCosmeticStyle(response.selectors);
        }
    );
})();
