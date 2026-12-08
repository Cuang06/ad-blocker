# Mô Tả Chi Tiết Kiến Trúc & Giải Thích Từng File Dự Án

Tài liệu này mô tả chi tiết luồng hoạt động của tiện ích **Aho-Corasick AdBlocker (C++ WebAssembly + Manifest V2)** theo kiến trúc tối giản (**Hướng 2 — `webRequestBlocking` trên Firefox/Brave**) và giải thích vai trò từng file trong dự án.

---

## Phần 1. Tổng Quan Kiến Trúc Hệ Thống

Khác với Manifest V3 phải dùng cơ chế lai phức tạp, kiến trúc **Manifest V2 (`persistent: true`)** cho phép bộ máy **C++ WebAssembly (Aho-Corasick)** đứng trực tiếp tại cổng mạng `webRequestBlocking` để ra quyết định hủy request quảng cáo ngay ở lần tải đầu tiên:

```mermaid
flowchart TD
    UI["Popup Dashboard (popup/popup.html + popup.js)"]
    BG["Background Page Persistent (background.html + background.js)"]
    BRIDGE["Cầu nối Heap WASM (engine/wasm_bridge.js)"]
    WASM["Lõi C++ WebAssembly (engine/adblock_wasm.wasm)"]
    LIST["Bộ quy tắc EasyList (blocklist/easylist.txt)"]
    CS["Content Script (content.js)"]
    WR["Browser webRequestBlocking"]

    LIST -->|"Nạp 1 lần lúc khởi động"| BG
    BG <-->|"Gọi hàm qua vùng đệm 4 KB"| BRIDGE
    BRIDGE <-->|"C ABI (_engine_*)"| WASM
    WR <-->|"URL -> { cancel: true / false }"| BG
    BG -->|"Gửi CSS Selector (##)"| CS
    UI <-->|"Thống kê & Điều khiển"| BG
```

### Sơ đồ tuần tự luồng hoạt động

```mermaid
sequenceDiagram
    autonumber
    participant Web as Trang Web
    participant CS as content.js
    participant WR as Trình duyệt (webRequestBlocking)
    participant BG as background.js
    participant Wasm as adblock_wasm.wasm (C++)

    Note over BG,Wasm: Giai đoạn 1: Khởi tạo 1 lần duy nhất (ensureReady)
    BG->>Wasm: Đọc easylist.txt -> _engine_load_easylist()
    Note over Wasm: Dựng cây DFA (778.376 nodes, 14.85 MB RAM) giữ cố định trong RAM

    Note over Web,Wasm: Giai đoạn 2: Chặn quảng cáo trực tiếp ở tầng mạng
    Web->>WR: Yêu cầu tải script / image / iframe / xhr
    WR->>BG: onBeforeRequest(details) [tạm dừng request]
    BG->>Wasm: wasmEngine.matchUrl(details.url) (~3.35 µs)
    alt Khớp mẫu quảng cáo trong EasyList
        Wasm-->>BG: Trả về pattern khớp (vd: "g.doubleclick.net")
        BG-->>WR: Trả về { cancel: true } + cập nhật Badge
        WR-->>Web: HỦY request ngay lập tức!
    else Không khớp mẫu cấm
        Wasm-->>BG: Trả về matched = false
        BG-->>WR: Trả về {} (cho tải bình thường)
    end

    Note over Web,CS: Giai đoạn 3: Cosmetic Filtering (ẩn khung trống)
    CS->>BG: GET_COSMETIC_SELECTORS(hostname)
    BG->>Wasm: getCosmeticSelectors(hostname, 180)
    Wasm-->>CS: Trả về danh sách CSS Selectors (##)
    CS->>Web: Tiêm thẻ style ẩn khung quảng cáo trống
```

---

## Phần 2. Giải Thích Chi Tiết Từng File Trong Dự Án

### 1. Các file chạy chính của Extension

#### `manifest.json`
- Khai báo chuẩn **Manifest V2** tương thích **Firefox** (`browser_specific_settings.gecko`) và **Brave**.
- Quyền: `webRequest`, `webRequestBlocking` (chặn request đồng bộ), `<all_urls>`, `storage`, `tabs`.
- `background`: dùng `"page": "background.html"` với `"persistent": true` để vừa hỗ trợ ES Module (`import`) vừa giữ cây DFA trong RAM liên tục.
- `content_security_policy`: `"script-src 'self' 'wasm-unsafe-eval'; object-src 'self';"` cho phép chạy WebAssembly an toàn.

#### `background.html`
- File HTML nền tối giản chỉ chứa 1 thẻ `<script type="module" src="background.js"></script>` giúp trình duyệt Manifest V2 nạp `background.js` dưới dạng ES Module.

#### `background.js`
- **Vai trò:** Bộ điều phối chính (~215 dòng gọn nhẹ).
- `ensureReady()`: Đọc cấu hình từ `chrome.storage.local`, khởi tạo `WasmAdblockEngine` và nạp toàn bộ `blocklist/easylist.txt` vào C++ WebAssembly đúng 1 lần duy nhất (~289 ms).
- `chrome.webRequest.onBeforeRequest` (với cờ `['blocking']`):
  - Bỏ qua `main_frame` (không bao giờ chặn nhầm trang chính) và bỏ qua trang thuộc `whitelist`.
  - Gọi `wasmEngine.matchUrl(details.url)` và đo thời gian quét bằng `performance.now()`.
  - Nếu khớp $\rightarrow$ lưu log, tăng Badge đỏ trên icon (`chrome.browserAction.setBadgeText`) và trả về **`{ cancel: true }`** để hủy request ngay lập tức.
- `chrome.runtime.onMessage`: Phục vụ 6 thông điệp từ `content.js` và `popup.js`.

#### `content.js`
- **Vai trò:** Cosmetic Filtering tối giản (~50 dòng), chạy từ `document_start`.
- Gửi `GET_COSMETIC_SELECTORS` kèm `hostname` lên `background.js`, nhận danh sách CSS Selector (luật `##`) từ C++ Wasm rồi tiêm từng rule vào `<style id="ac-wasm-cosmetic-style">` qua `sheet.insertRule()` (bọc `try/catch` để 1 selector lạ không làm hỏng các rule còn lại).

---

### 2. Thư mục `engine/` — Lõi C++ WebAssembly & Kiểm thử

- **`engine/wasm_engine.cpp`:** Mã nguồn C++17 cài đặt:
  - Cây Trie thưa *Left-Child Right-Sibling* (`Node` gồm `suffix_link`, `first_child`, `next_sibling`, `match_id`, `ch` — chỉ 20 bytes/node).
  - Hàm `build_automaton()` (BFS dựng `suffix_link`) và `match_url()` (duyệt tuyến tính $O(M)$ trả về chính xác `pattern_id`).
  - Bộ phân tích `EasyList` tách riêng 52.764 mẫu Network và 23.989 luật Cosmetic (`##`).
- **`engine/adblock_wasm.wasm` (23.6 KB) & `engine/adblock_wasm.js` (9.8 KB):** Mã nhị phân WebAssembly và glue code ES6 biên dịch từ `wasm_engine.cpp` bằng Emscripten (`-O3`, `-sNO_DYNAMIC_EXECUTION=1`).
- **`engine/wasm_bridge.js`:** Lớp `WasmAdblockEngine` quản lý bộ nhớ Heap WASM an toàn, dùng sẵn vùng đệm tĩnh **4 KB (`_urlScratchPtr`)** tái sử dụng cho hàm `matchUrl()` để loại bỏ chi phí `_malloc`/`_free` mỗi lần quét URL.
- **`engine/build_wasm.ps1`:** Script PowerShell biên dịch lại `wasm_engine.cpp` sang `.wasm` bằng `C:\emsdk`.
- **`tests/`:** Thư mục kiểm thử tách biệt gồm `test_parser.mjs`, `test_aho_corasick.mjs`, `test_easylist.mjs`, `benchmark.mjs`, `run_all.mjs` (18 Unit Test & Benchmark chạy bằng Node.js) và `test_runner.html` (trang Dashboard benchmark trực quan mở từ nút **Benchmark Wasm** trong Popup).

---

### 3. Thư mục `popup/`, `icons/` & `blocklist/`

- **`popup/popup.html`, `popup/popup.css`, `popup/popup.js`:** Giao diện nền tối hiển thị số request đã chặn trên tab hiện tại, nút Bật/Tắt toàn cục, nút tạm dừng theo từng website (Whitelist), thông số lõi C++ Wasm (Network Rules, DFA Nodes, RAM, tốc độ $\mu\text{s}$), ô **Kiểm thử nhanh URL** và nhật ký request vừa bị chặn.
- **`icons/`:** 3 icon PNG hình khiên (`16x16`, `48x48`, `128x128`).
- **`blocklist/easylist.txt`:** Tập dữ liệu EasyList gốc (82.332 dòng).

---

## Phần 3. Bảng Giao Thức Giao Tiếp (Message Passing)

Nhờ chuyển sang Manifest V2, hệ thống chỉ còn đúng **6 thông điệp** cực kỳ gọn gàng:

| Thông điệp (`type`) | Chiều gửi | Mục đích |
| :--- | :--- | :--- |
| `GET_COSMETIC_SELECTORS` | `content.js` $\rightarrow$ `background.js` | Lấy danh sách CSS Selector (`##`) áp dụng cho `hostname` |
| `GET_POPUP_DATA` | `popup.js` $\rightarrow$ `background.js` | Lấy trạng thái, thống kê C++ Wasm, số chặn tab hiện tại và log |
| `TOGGLE_GLOBAL` | `popup.js` $\rightarrow$ `background.js` | Bật / tắt toàn bộ tiện ích |
| `TOGGLE_SITE_WHITELIST` | `popup.js` $\rightarrow$ `background.js` | Thêm / gỡ tên miền hiện tại khỏi danh sách tạm dừng |
| `TEST_MANUAL_URL` | `popup.js` $\rightarrow$ `background.js` | Quét thử một URL bất kỳ qua lõi C++ Wasm và trả về thời gian ($\mu\text{s}$) |
| `RESET_STATS` | `popup.js` $\rightarrow$ `background.js` | Đặt lại bộ đếm và nhật ký chặn |
