# Aho-Corasick AdBlocker (C++ WebAssembly + Manifest V2)

Tiện ích mở rộng chặn quảng cáo và trình theo dõi trên trình duyệt (**Firefox / Brave**), ứng dụng **thuật toán đối sánh đa mẫu Aho-Corasick** cài đặt bằng **C++17**, biên dịch sang **WebAssembly (`.wasm`)** bằng **Emscripten SDK**, và chặn trực tiếp mọi request ngay lần tải đầu tiên thông qua cơ chế **`webRequestBlocking` (Manifest V2)**.

> **Đồ án học phần:** Project I  
> **Sinh viên thực hiện:** Ngô Minh Quang

---

## 1. Kiến trúc tối giản (Manifest V2 + C++ WebAssembly)

Sử dụng **Manifest V2** với `persistent: true` và quyền `webRequestBlocking` giúp hệ thống loại bỏ hoàn toàn các lớp trung gian phức tạp, đặt **thuật toán Aho-Corasick** làm bộ lọc trực tiếp duy nhất tại cổng mạng:

```mermaid
flowchart LR
    A["Request mạng từ Trang Web<br/>(script, img, iframe, xhr...)"] --> B["webRequest.onBeforeRequest<br/>(cờ blocking)"]
    B --> C["Lõi C++ WebAssembly<br/>Aho-Corasick DFA (~3.35 µs)"]
    C -->|"Khớp mẫu EasyList"| D["Trả về { cancel: true }<br/>Chặn cứng ngay lần tải đầu!"]
    C -->|"An toàn"| E["Cho phép tải bình thường"]
```

### Điểm nổi bật kỹ thuật
- **Chặn trực tiếp thời gian thực ($O(M)$):** Đối sánh mỗi URL với **52.764 mẫu quảng cáo duy nhất** từ `EasyList` chỉ trong **1 lần duyệt tuyến tính** (~3.35 µs/URL), không phụ thuộc vào số lượng quy tắc $K$.
- **Tối ưu >96% dung lượng RAM:** Biểu diễn cây Trie thưa *Left-Child Right-Sibling* (`first_child`, `next_sibling`, `suffix_link`, `match_id`, `ch`), chỉ tốn **20 bytes/node** (**14.85 MB RAM** cho **778.376 nodes** thay vì ~400 MB nếu dùng ma trận `next[128]`).
- **Giữ trạng thái liên tục trong RAM (`persistent: true`):** Cây DFA C++ WebAssembly chỉ cần nạp **1 lần duy nhất (~290 ms)** lúc mở trình duyệt và luôn sẵn sàng phục vụ tức thì.
- **Cosmetic Filtering gọn nhẹ (`content.js`):** Tiêm CSS Selector (`##` từ EasyList) để ẩn các khung quảng cáo trống trên trang web.

---

## 2. Cấu trúc thư mục dự án

```text
PROJECT I/
├── manifest.json                 # Cấu hình Extension chuẩn Manifest V2 (webRequestBlocking, persistent)
├── background.html               # Trang nền persistent nạp background.js dưới dạng ES Module
├── background.js                 # Lắng nghe webRequestBlocking -> gọi C++ Wasm -> { cancel: true }
├── content.js                    # Tiêm CSS Selector (##) ẩn khung quảng cáo trống (~50 dòng)
├── icons/                        # Biểu tượng Extension (16x16, 48x48, 128x128)
├── popup/                        # Giao diện Dashboard hiển thị thống kê & kiểm thử URL trực tiếp
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
├── engine/                       # Bộ máy thuật toán C++ WebAssembly
│   ├── wasm_engine.cpp           # Mã nguồn C++17 (Aho-Corasick DFA + Parser Network/Cosmetic)
│   ├── adblock_wasm.wasm         # Mã nhị phân WebAssembly đã biên dịch (~23.6 KB)
│   ├── adblock_wasm.js           # Module cầu nối ES6 do Emscripten sinh ra (~9.8 KB)
│   ├── wasm_bridge.js            # Lớp wrapper quản lý Heap WASM + bộ đệm 4 KB tái sử dụng
│   └── build_wasm.ps1            # Script PowerShell biên dịch C++ -> WebAssembly bằng em++
├── tests/                        # Bộ kiểm thử tách biệt theo từng nhóm chức năng
│   ├── test_parser.mjs           # Unit Test bộ phân tích cú pháp EasyList (TC-01 -> TC-06)
│   ├── test_aho_corasick.mjs     # Unit Test thuật toán Aho-Corasick & UTF-8 (TC-07 -> TC-08)
│   ├── test_easylist.mjs         # Test tích hợp EasyList, Cosmetic & 8 URL (TC-09 -> TC-18)
│   ├── benchmark.mjs             # Đo tốc độ quét 10.000 lượt URL
│   ├── run_all.mjs               # Chạy toàn bộ bộ kiểm thử tự động
│   └── test_runner.html          # Giao diện Benchmark trực quan trên trình duyệt
├── blocklist/
│   └── easylist.txt              # Danh sách quy tắc quảng cáo EasyList (82.332 dòng)
├── ARCHITECTURE.md               # Tài liệu mô tả chi tiết luồng chạy & giải thích từng file
├── Tom_Tat_De_Tai_Project_I.pdf  # Báo cáo tóm tắt đề tài (PDF 2 trang A4)
└── README.md                     # Tài liệu hướng dẫn sử dụng dự án
```

---

## 3. Hướng dẫn cài đặt & chạy thử trên Firefox

1. Mở trình duyệt **Mozilla Firefox**.
2. Truy cập địa chỉ: `about:debugging#/runtime/this-firefox`
3. Nhấn nút **Load Temporary Add-on... (Tải tiện ích tạm thời...)**.
4. Trỏ tới file **`manifest.json`** trong thư mục dự án (`d:\Ngo Minh Quang\PROJECT I\manifest.json`).
5. Mở một trang báo bất kỳ (ví dụ `vnexpress.net`, `dantri.com.vn`...) và nhấn biểu tượng lá chắn trên thanh công cụ Firefox để xem:
   - Số lượng request quảng cáo bị **chặn trực tiếp** trên tab hiện tại.
   - Thông số lõi C++ WebAssembly (số luật Network, số node DFA, RAM, tốc độ quét trung bình $\mu\text{s}$).
   - Công cụ **Kiểm thử nhanh URL** và **Danh sách request vừa bị chặn**.

*(Ngoài Firefox, extension cũng chạy trực tiếp trên các trình duyệt hỗ trợ Manifest V2 như Brave / Opera).*

---

## 4. Hướng dẫn biên dịch lại C++ $\rightarrow$ WebAssembly & Chạy kiểm thử

### Biên dịch `engine/wasm_engine.cpp` sang `.wasm`
Yêu cầu đã cài Emscripten SDK tại `C:\emsdk`:
```powershell
powershell -ExecutionPolicy Bypass -File engine\build_wasm.ps1
```

### Chạy bộ kiểm thử tự động & Benchmark (18 Testcases)
```powershell
C:\emsdk\node\24.19.0_64bit\node.exe tests/run_all.mjs
```

---

## 5. Kết quả thực nghiệm trên `blocklist/easylist.txt`

| Thông số đo đạc | Kết quả thực tế (C++ WebAssembly) |
| :--- | :--- |
| **Kích thước bộ máy** | `23.6 KB` (`.wasm`) + `9.8 KB` (`.js`) |
| **Tổng số dòng EasyList** | `82.332 dòng` |
| **Network Rules hợp lệ (duy nhất)** | **`52.764 mẫu`** |
| **Cosmetic Rules (`##`) tách được** | **`13.634 generic + 10.355 theo domain`** |
| **Tổng số Node trên cây DFA** | **`778.376 nodes`** |
| **Dung lượng RAM lõi DFA** | **`14.85 MB`** |
| **Thời gian nạp & dựng DFA (1 lần duy nhất)** | **`~289 ms`** |
| **Tốc độ quét TB (10.000 lượt URL)** | **`~3.35 µs/URL`** |
| **Kết quả bộ kiểm thử tự động** | **`18 / 18 PASSED (100%)`** |
