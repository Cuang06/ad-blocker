/**
 * tests/test_parser.mjs
 * Kiểm thử đơn vị bộ phân tích cú pháp EasyList trong lõi C++ WebAssembly (TC-01 -> TC-06).
 */

import { WasmAdblockEngine } from '../engine/wasm_bridge.js';

export async function runParserTests(existingWasm = null) {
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

    console.log('--- [1/3] KIỂM THỬ BỘ PHÂN TÍCH CÚ PHÁP EASYLIST (tests/test_parser.mjs) ---');

    assert(
        'TC-01 (WASM-TC01): Bỏ qua comment (!) và header ([Adblock])',
        wasm.parseEasyListLine('! Version: 20261014') === '' &&
            wasm.parseEasyListLine('[Adblock Plus 2.0]') === ''
    );

    assert(
        'TC-02 (WASM-TC02): Bỏ qua luật ngoại lệ Whitelist (@@)',
        wasm.parseEasyListLine('@@||googleadservices.com^$document') === ''
    );

    assert(
        'TC-03 (WASM-TC03): Tách đúng Network rule ||domain^$third-party',
        wasm.parseEasyListLine('||pagead2.googlesyndication.com^$third-party') ===
            'pagead2.googlesyndication.com'
    );

    assert(
        'TC-04 (WASM-TC04): Loại bỏ rule chứa $domain= tránh chặn nhầm',
        wasm.parseEasyListLine('-ads-manager/$domain=~wordpress.org') === ''
    );

    assert(
        'TC-05 (WASM-TC05): Loại bỏ wildcard (*) hoặc (^) ở giữa chuỗi',
        wasm.parseEasyListLine('.com/watch.*.js?key=') === '' &&
            wasm.parseEasyListLine('ads.example.com^banner/ad.js') === ''
    );

    assert(
        'TC-06 (WASM-TC06): Giá trị biên độ dài (< 5 ký tự bị bỏ, >= 5 được giữ)',
        wasm.parseEasyListLine('||ad.c^') === '' &&
            wasm.parseEasyListLine('||ads12^') === 'ads12'
    );

    return { passed, failed };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
    const res = await runParserTests();
    console.log(`=> Kết quả test_parser.mjs: ${res.passed}/${res.passed + res.failed} PASSED`);
    if (res.failed > 0) process.exit(1);
}
