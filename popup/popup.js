/**
 * popup/popup.js — Giao diện Dashboard Popup (Manifest V2)
 */

let currentHost = '';
let isSiteWhitelisted = false;

const els = {
    toggleGlobal: document.getElementById('toggle-global'),
    currentHost: document.getElementById('current-host'),
    tabCount: document.getElementById('tab-blocked-count'),
    btnWhitelist: document.getElementById('btn-whitelist'),
    statRules: document.getElementById('stat-rules'),
    statNodes: document.getElementById('stat-nodes'),
    statRam: document.getElementById('stat-ram'),
    statSpeed: document.getElementById('stat-speed'),
    statScanned: document.getElementById('stat-scanned'),
    statBlocked: document.getElementById('stat-blocked'),
    initTimeLabel: document.getElementById('init-time-label'),
    recentList: document.getElementById('recent-list'),
    inputTestUrl: document.getElementById('input-test-url'),
    btnTestUrl: document.getElementById('btn-test-url'),
    testResult: document.getElementById('test-result'),
    btnOpenBench: document.getElementById('btn-open-bench'),
    btnResetStats: document.getElementById('btn-reset-stats')
};

function sendMessage(payload) {
    return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(payload, (response) => {
            if (chrome.runtime.lastError) {
                reject(new Error(chrome.runtime.lastError.message));
                return;
            }
            if (response && response.error) {
                reject(new Error(response.error));
                return;
            }
            resolve(response);
        });
    });
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function updateWhitelistButton() {
    if (!currentHost) {
        els.btnWhitelist.disabled = true;
        els.btnWhitelist.textContent = 'Không áp dụng trên trang hệ thống';
        els.btnWhitelist.classList.remove('paused');
        return;
    }
    els.btnWhitelist.disabled = false;
    if (isSiteWhitelisted) {
        els.btnWhitelist.textContent = `Đang tạm dừng trên ${currentHost} (Bấm để bật lại)`;
        els.btnWhitelist.classList.add('paused');
    } else {
        els.btnWhitelist.textContent = `Tạm dừng chặn trên ${currentHost}`;
        els.btnWhitelist.classList.remove('paused');
    }
}

async function refreshPopupData() {
    try {
        const data = await sendMessage({ type: 'GET_POPUP_DATA' });
        els.toggleGlobal.checked = Boolean(data.enabled);

        currentHost = data.currentHost || '';
        isSiteWhitelisted = Boolean(data.isSiteWhitelisted);
        els.currentHost.textContent = currentHost || 'Trang nội bộ trình duyệt';
        els.tabCount.textContent = (data.currentTabCount || 0).toLocaleString();
        updateWhitelistButton();

        const es = data.engineStats || {};
        els.statRules.textContent = (es.uniquePatterns || 0).toLocaleString();
        els.statNodes.textContent = (es.nodeCount || 0).toLocaleString();
        els.statRam.textContent = `${es.memoryMB || 0} MB`;
        els.initTimeLabel.textContent = es.initDurationMs ? `Init: ${es.initDurationMs} ms` : '';

        const m = data.metrics || {};
        els.statSpeed.textContent = m.avgScanUs > 0 ? `${m.avgScanUs} µs` : '—';
        els.statScanned.textContent = (m.totalScanned || 0).toLocaleString();
        els.statBlocked.textContent = (m.totalBlocked || 0).toLocaleString();

        const recent = Array.isArray(m.recentBlocks) ? m.recentBlocks : [];
        if (recent.length === 0) {
            els.recentList.innerHTML = '<div class="empty-log">Chưa chặn request quảng cáo nào.</div>';
        } else {
            els.recentList.innerHTML = recent.slice(0, 12).map((item) => `
                <div class="log-item">
                    <div class="log-top">
                        <span class="log-pattern">${escapeHtml(item.pattern)}</span>
                        <span class="log-time">${item.scanUs} µs</span>
                    </div>
                    <div class="log-url" title="${escapeHtml(item.url)}">${escapeHtml(item.url)}</div>
                </div>
            `).join('');
        }
    } catch (err) {
        els.currentHost.textContent = 'Đang nạp C++ Wasm...';
        console.error(err);
    }
}

els.toggleGlobal.addEventListener('change', async () => {
    await sendMessage({ type: 'TOGGLE_GLOBAL', enabled: els.toggleGlobal.checked });
    await refreshPopupData();
});

els.btnWhitelist.addEventListener('click', async () => {
    if (!currentHost) return;
    await sendMessage({ type: 'TOGGLE_SITE_WHITELIST', hostname: currentHost });
    await refreshPopupData();
});

async function runManualUrlTest() {
    const url = els.inputTestUrl.value.trim();
    if (!url) return;

    const res = await sendMessage({ type: 'TEST_MANUAL_URL', url });
    els.testResult.classList.remove('hidden', 'blocked', 'allowed');
    if (res.matched) {
        els.testResult.classList.add('blocked');
        els.testResult.innerHTML = `<strong>[BLOCKED]</strong> (${res.scanUs} µs) — Khớp mẫu EasyList: <code>${escapeHtml(res.pattern)}</code>`;
    } else {
        els.testResult.classList.add('allowed');
        els.testResult.innerHTML = `<strong>[ALLOWED]</strong> (${res.scanUs} µs) — Không khớp mẫu quảng cáo nào.`;
    }
}

els.btnTestUrl.addEventListener('click', runManualUrlTest);
els.inputTestUrl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runManualUrlTest();
});

els.btnOpenBench.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('tests/test_runner.html') });
});

els.btnResetStats.addEventListener('click', async () => {
    await sendMessage({ type: 'RESET_STATS' });
    await refreshPopupData();
});

refreshPopupData();
