# Script biên dịch C++ (engine/wasm_engine.cpp) sang WebAssembly (engine/adblock_wasm.wasm + .js)
# Yêu cầu: Đã cài đặt Emscripten SDK tại C:\emsdk

$ErrorActionPreference = "Stop"

$EmsdkDir = "C:\emsdk"
$EmppExe = "$EmsdkDir\upstream\emscripten\em++.exe"
if (-not (Test-Path $EmppExe)) {
    $EmppExe = "$EmsdkDir\upstream\emscripten\em++.bat"
}

if (-not (Test-Path $EmppExe)) {
    Write-Error "Không tìm thấy em++.exe/em++.bat trong $EmsdkDir\upstream\emscripten. Hãy cài Emscripten SDK trước."
    exit 1
}

# Tự động tìm Python và Node đi kèm trong C:\emsdk (tránh xung đột với WindowsApps python.exe stub)
$EmsdkPythonDir = Get-ChildItem "$EmsdkDir\python" -Directory -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
$EmsdkNodeDir = Get-ChildItem "$EmsdkDir\node" -Directory -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName

$env:EMSDK = $EmsdkDir
$env:EM_CONFIG = "$EmsdkDir\.emscripten"
if ($EmsdkPythonDir) {
    $env:EMSDK_PYTHON = Join-Path $EmsdkPythonDir "python.exe"
}
if ($EmsdkNodeDir) {
    $env:EMSDK_NODE = Join-Path $EmsdkNodeDir "node.exe"
}

$ExtraPaths = @($EmsdkPythonDir, $EmsdkNodeDir, $EmsdkDir, "$EmsdkDir\upstream\emscripten") | Where-Object { $_ }
$env:PATH = ($ExtraPaths -join ";") + ";" + $env:PATH

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$SourceCpp = Join-Path $PSScriptRoot "wasm_engine.cpp"
$OutputJs = Join-Path $PSScriptRoot "adblock_wasm.js"

Write-Host "=== Đang biên dịch C++ sang WebAssembly (.wasm) ===" -ForegroundColor Cyan
Write-Host "Compiler: $EmppExe"
Write-Host "Input   : $SourceCpp"
Write-Host "Output  : $OutputJs (+ adblock_wasm.wasm)"

$ExportedFuncs = '["_malloc","_free","_engine_reset","_engine_parse_line","_engine_insert_pattern","_engine_build","_engine_load_easylist","_engine_match_url","_engine_get_pattern","_engine_get_cosmetic_selectors","_engine_get_total_lines","_engine_get_valid_rules","_engine_get_unique_patterns","_engine_get_node_count","_engine_get_memory_bytes","_engine_get_cosmetic_generic_count","_engine_get_cosmetic_domain_count"]'
$ExportedRuntime = '["UTF8ToString","stringToUTF8","lengthBytesUTF8"]'

& $EmppExe $SourceCpp `
    -O3 `
    -std=c++17 `
    "-sMODULARIZE=1" `
    "-sEXPORT_ES6=1" `
    "-sENVIRONMENT=web,worker,node" `
    "-sALLOW_MEMORY_GROWTH=1" `
    "-sINITIAL_MEMORY=33554432" `
    "-sNO_DYNAMIC_EXECUTION=1" `
    "-sEXPORTED_FUNCTIONS=$ExportedFuncs" `
    "-sEXPORTED_RUNTIME_METHODS=$ExportedRuntime" `
    -o $OutputJs

if ($LASTEXITCODE -eq 0) {
    Write-Host "=== Biên dịch WebAssembly thành công! ===" -ForegroundColor Green
    Get-Item (Join-Path $PSScriptRoot "adblock_wasm.*") | Select-Object Name, Length, LastWriteTime
} else {
    Write-Error "Biên dịch thất bại với mã lỗi $LASTEXITCODE"
    exit $LASTEXITCODE
}
