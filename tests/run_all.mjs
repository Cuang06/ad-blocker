/**
 * tests/run_all.mjs
 * Chạy toàn bộ bộ kiểm thử tự động (18 Testcases) và đo hiệu năng lõi C++ WebAssembly.
 *
 * Cách chạy:
 *   C:\emsdk\node\24.19.0_64bit\node.exe tests/run_all.mjs
 */

import { WasmAdblockEngine } from '../engine/wasm_bridge.js';
import { runParserTests } from './test_parser.mjs';
import { runAhoCorasickTests } from './test_aho_corasick.mjs';
import { runEasyListTests } from './test_easylist.mjs';
import { runBenchmark } from './benchmark.mjs';

async function main() {
    console.log('===================================================================');
    console.log('  CHẠY TOÀN BỘ BỘ KIỂM THỬ C++ WEBASSEMBLY (tests/run_all.mjs)');
    console.log('===================================================================\n');

    const wasm = await WasmAdblockEngine.create();

    const r1 = await runParserTests(wasm);
    const r2 = await runAhoCorasickTests(wasm);
    const r3 = await runEasyListTests(wasm);
    await runBenchmark(wasm);

    const totalPassed = r1.passed + r2.passed + r3.passed;
    const totalFailed = r1.failed + r2.failed + r3.failed;

    console.log('\n===================================================================');
    console.log(`  TỔNG KẾT TESTCASE: ${totalPassed}/${totalPassed + totalFailed} PASSED (${totalFailed} FAILED)`);
    console.log('===================================================================');

    if (totalFailed > 0) {
        process.exit(1);
    }
}

main().catch((err) => {
    console.error('Lỗi khi chạy bộ kiểm thử:', err);
    process.exit(1);
});
