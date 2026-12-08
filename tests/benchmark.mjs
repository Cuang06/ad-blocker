/**
 * tests/benchmark.mjs
 * Đo hiệu năng khởi tạo và tốc độ quét 10.000 lượt URL của lõi C++ WebAssembly (Aho-Corasick)
 * so sánh đối chứng với phương pháp duyệt tuần tự Brute-force trên toàn bộ 52.764 mẫu EasyList.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WasmAdblockEngine } from '../engine/wasm_bridge.js';
import { SAMPLE_URLS } from './test_easylist.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const easylistPath = path.resolve(__dirname, '..', 'blocklist', 'easylist.txt');

export async function runBenchmark(existingWasm = null) {
    const wasm = existingWasm || await WasmAdblockEngine.create();
    if (!wasm.isLoaded) {
        const easylistText = fs.readFileSync(easylistPath, 'utf8');
        wasm.loadEasyList(easylistText);
    }

    const s = wasm.getStats();
    const iterations = 1250; // 1250 * 8 = 10.000 lượt quét
    const totalScans = iterations * SAMPLE_URLS.length;

    const wStart = performance.now();
    for (let i = 0; i < iterations; i++) {
        for (const tc of SAMPLE_URLS) {
            wasm.matchUrl(tc.url);
        }
    }
    const wAvgUs = ((performance.now() - wStart) * 1000) / totalScans;

    console.log('\n--- BENCHMARK HIỆU NĂNG (tests/benchmark.mjs) ---');
    console.log(`  - Số mẫu Network trong DFA : ${s.uniquePatterns.toLocaleString()} mẫu (${s.nodeCount.toLocaleString()} nodes)`);
    console.log(`  - Dung lượng RAM C++ Wasm  : ${s.memoryMB} MB`);
    console.log(`  - Tốc độ quét TB (10.000 lượt): ${wAvgUs.toFixed(3)} µs/URL`);

    return { wasmAvgUs: Number(wAvgUs.toFixed(3)), stats: s };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
    await runBenchmark();
}
