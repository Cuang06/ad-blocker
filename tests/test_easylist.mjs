/**
 * tests/test_easylist.mjs
 * Kiểm thử tích hợp với toàn bộ tệp blocklist/easylist.txt, trích xuất Cosmetic Selectors
 * và phân loại 8 URL thực tế (TC-09 -> TC-18).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WasmAdblockEngine } from '../engine/wasm_bridge.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const easylistPath = path.resolve(__dirname, '..', 'blocklist', 'easylist.txt');

export const SAMPLE_URLS = [
    { id: 'TC-11', url: 'https://vnexpress.net/khoa-hoc-cong-nghe', expectBlocked: false },
    { id: 'TC-12', url: 'https://securepubads.g.doubleclick.net/pcs/view?xai=AKAOjs', expectBlocked: true },
    { id: 'TC-13', url: 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js', expectBlocked: true },
    { id: 'TC-14', url: 'https://github.com/torvalds/linux', expectBlocked: false },
    { id: 'TC-15', url: 'https://adserver.adtech.de/addyn/3.0/1234', expectBlocked: true },
    { id: 'TC-16', url: 'https://cdn.example.com/assets/app.ads.controller.js?v=1', expectBlocked: true },
    { id: 'TC-17', url: 'https://scholar.google.com/scholar?q=aho+corasick+automaton', expectBlocked: false },
    { id: 'TC-18', url: 'https://track.adform.net/Serving/TrackPoint/?pm=12345', expectBlocked: true }
];

export async function runEasyListTests(existingWasm = null) {
    const wasm = existingWasm || await WasmAdblockEngine.create();
    let passed = 0;
    let failed = 0;

    function assert(name, condition, detail = '') {
        if (condition) {
            passed++;
            console.log(`  [PASS] ${name}`);
        } else {
            failed++;
            console.error(`  [FAIL] ${name}${detail ? ` -> ${detail}` : ''}`);
        }
    }

    console.log('\n--- [3/3] KIỂM THỬ TÍCH HỢP EASYLIST & URL THỰC TẾ (tests/test_easylist.mjs) ---');

    const easylistText = fs.readFileSync(easylistPath, 'utf8');
    const loadInfo = wasm.loadEasyList(easylistText);
    const s = loadInfo.stats;

    console.log(`  - Tổng số dòng EasyList   : ${s.totalLines.toLocaleString()} dòng`);
    console.log(`  - Network rules hợp lệ    : ${s.validRules.toLocaleString()} (${s.uniquePatterns.toLocaleString()} duy nhất)`);
    console.log(`  - Cosmetic rules (##)     : ${s.cosmeticGenericCount.toLocaleString()} generic + ${s.cosmeticDomainCount.toLocaleString()} theo domain`);
    console.log(`  - Tổng số Node trên DFA   : ${s.nodeCount.toLocaleString()} nodes`);
    console.log(`  - RAM lõi C++ WebAssembly : ${s.memoryMB} MB`);
    console.log(`  - Thời gian nạp & dựng DFA: ${loadInfo.initDurationMs} ms`);

    assert(
        'TC-09 (WASM-TC09): Nạp đầy đủ >50.000 mẫu Network từ easylist.txt',
        s.uniquePatterns > 50000 && s.nodeCount > 700000
    );

    const genericSels = wasm.getCosmeticSelectors('vnexpress.net', 50);
    assert(
        'TC-10 (WASM-TC10): Trích xuất đúng danh sách Cosmetic CSS Selectors cho content.js',
        genericSels.length >= 50
    );

    for (const tc of SAMPLE_URLS) {
        const res = wasm.matchUrl(tc.url);
        const tag = res.matched ? '[BLOCKED]' : '[ALLOWED]';
        const patInfo = res.matched ? ` -> Pattern: "${res.pattern}"` : '';
        console.log(`  ${tag} ${tc.url}${patInfo}`);
        assert(`${tc.id}: ${tc.url.slice(0, 52)}`, res.matched === tc.expectBlocked);
    }

    return { passed, failed, wasm, loadInfo };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
    const res = await runEasyListTests();
    console.log(`=> Kết quả test_easylist.mjs: ${res.passed}/${res.passed + res.failed} PASSED`);
    if (res.failed > 0) process.exit(1);
}
