/**
 * tests/test_aho_corasick.mjs
 * Kiểm thử lõi thuật toán Aho-Corasick: Suffix Link & xử lý URL UTF-8 (TC-07 -> TC-08).
 */

import { WasmAdblockEngine } from '../engine/wasm_bridge.js';

export async function runAhoCorasickTests(existingWasm = null) {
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

    console.log('\n--- [2/3] KIỂM THỬ THUẬT TOÁN AHO-CORASICK (tests/test_aho_corasick.mjs) ---');

    // TC-07: Kiểm tra bước nhảy Suffix Link khi nhánh tiền tố thất bại
    wasm.reset();
    wasm.insertPattern('abce_fake');
    wasm.insertPattern('bcd_real');
    wasm.buildAutomaton();
    const suffixRes = wasm.matchUrl('https://demo.site/abcd_real/banner.png');
    assert(
        'TC-07 (WASM-TC07): Nhảy Suffix Link chính xác khi tiền tố thất bại',
        suffixRes.matched === true && suffixRes.pattern === 'bcd_real',
        JSON.stringify(suffixRes)
    );

    // TC-08: Xử lý an toàn URL chứa ký tự tiếng Việt / UTF-8
    wasm.reset();
    wasm.insertPattern('doubleclick.net');
    wasm.buildAutomaton();
    const utf8Res = wasm.matchUrl('https://báo-mới.vn/click?dest=https://doubleclick.net/ads');
    assert(
        'TC-08 (WASM-TC08): Xử lý an toàn URL chứa ký tự tiếng Việt / UTF-8',
        utf8Res.matched === true && utf8Res.pattern === 'doubleclick.net',
        JSON.stringify(utf8Res)
    );

    return { passed, failed };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
    const res = await runAhoCorasickTests();
    console.log(`=> Kết quả test_aho_corasick.mjs: ${res.passed}/${res.passed + res.failed} PASSED`);
    if (res.failed > 0) process.exit(1);
}
