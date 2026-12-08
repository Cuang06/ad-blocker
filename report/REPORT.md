# Báo cáo đồ án xây dựng tiện ích mở rộng chặn quảng cáo ứng dụng thuật toán Aho-Corasick và WebAssembly

**Học phần**: [Điền mã học phần — Project I]

**Đề tài**: Xây dựng tiện ích mở rộng chặn quảng cáo trên trình duyệt ứng dụng thuật toán đối sánh đa mẫu Aho-Corasick viết bằng C++ biên dịch WebAssembly

**Nội dung báo cáo**: Phân tích yêu cầu, thiết kế hệ thống, cài đặt thuật toán và kiểm thử hiệu năng

**Giảng viên hướng dẫn**: [Điền họ và tên Giảng viên hướng dẫn]

**Sinh viên thực hiện**:

| STT | Họ và tên | MSSV | Vai trò |
|---|---|---|---|
| 1 | [Điền họ và tên — Ngô Minh Quang] | [Điền MSSV] | Thiết kế thuật toán, cài đặt C++ WebAssembly, phát triển tiện ích và kiểm thử |

Hà Nội, tháng 12 năm 2026

<<<PAGEBREAK>>>

## Lời mở đầu

Báo cáo trình bày kết quả nghiên cứu, phân tích yêu cầu, thiết kế hệ thống, cài đặt và kiểm thử tiện ích mở rộng trình duyệt **Aho-Corasick AdBlocker (C++ WebAssembly)**. Ứng dụng giải quyết bài toán phát hiện và chặn các yêu cầu mạng quảng cáo, trình theo dõi (tracker) theo thời gian thực dựa trên bộ quy tắc cộng đồng `EasyList` (82.332 dòng), đồng thời hỗ trợ ẩn các khung quảng cáo trống trên giao diện trang web bằng cơ chế `Cosmetic Filtering`.

Nội dung báo cáo được tổ chức thành sáu chương theo tiến trình kỹ thuật phần mềm: tổng quan đề tài (chương 1), phân tích yêu cầu (chương 2), thiết kế hệ thống bao gồm kiến trúc, cấu trúc dữ liệu, luồng xử lý và giao diện người dùng (chương 3), cài đặt chi tiết từng thành phần (chương 4), thiết kế và kết quả kiểm thử chức năng cùng đo lường hiệu năng (chương 5), và đánh giá kết quả, hạn chế cùng hướng phát triển (chương 6).

Các tên tệp, tên hàm, tên biến, cấu trúc dữ liệu, cờ biên dịch và API của trình duyệt được giữ nguyên bằng tiếng Anh để thống nhất với mã nguồn thực tế trong kho dự án; phần diễn giải và phân tích được trình bày bằng tiếng Việt.

## Chương 1. Tổng quan đề tài

### 1.1. Bối cảnh

Khi người dùng truy cập một trang web hiện đại, trình duyệt đồng thời phát sinh hàng trăm yêu cầu mạng (`HTTP`/`HTTPS`) để tải kịch bản (`script`), hình ảnh (`image`), khung nhúng (`sub_frame`) và dữ liệu bất đồng bộ (`xmlhttprequest`). Một tỷ lệ lớn trong số các yêu cầu này thuộc về mạng lưới quảng cáo và các dịch vụ theo dõi hành vi người dùng, gây lãng phí băng thông, làm chậm tốc độ tải trang và tiềm ẩn rủi ro xâm phạm quyền riêng tư.

Để ngăn chặn các tài nguyên không mong muốn này, các tiện ích chặn quảng cáo dựa vào những danh sách quy tắc cộng đồng như `EasyList`, vốn chứa hàng chục nghìn mẫu URL và bộ chọn CSS (`CSS Selector`). Thách thức đặt ra nằm ở hai khía cạnh đồng thời:

1. **Hiệu năng đối sánh chuỗi thời gian thực:** Mọi URL phát sinh trong quá trình duyệt web đều phải được kiểm tra đối chiếu với hơn 50.000 mẫu cấm. Cách tiếp cận duyệt tuần tự từng mẫu có độ phức tạp $O(K \times M)$ (với $K$ là số mẫu cấm và $M$ là độ dài URL), gây độ trễ hàng mili-giây cho mỗi yêu cầu và làm nghẽn tiến trình tải trang.
2. **Ràng buộc kiến trúc tiện ích trình duyệt:** Trên chuẩn `Manifest V3` của Google Chrome, quyền chặn đồng bộ `webRequestBlocking` bị loại bỏ và thay thế bằng API khai báo `declarativeNetRequest` (`DNR`), trong đó trình duyệt tự thực hiện so khớp nội bộ dựa trên danh sách luật tĩnh/động có giới hạn số lượng, còn `Service Worker` bị thu hồi bộ nhớ sau khoảng 30 giây không hoạt động. Điều này cản trở việc đưa một bộ máy đối sánh chuỗi tự cài đặt vào vai trò chặn trực tiếp ở tầng mạng. Do đó, dự án lựa chọn kiến trúc **Manifest V2** (`webRequestBlocking` kết hợp trang nền `persistent: true`, chạy trực tiếp trên Firefox và các trình duyệt hỗ trợ MV2 như Brave) kết hợp lõi thuật toán **Aho-Corasick** viết bằng **C++17** biên dịch sang **WebAssembly (`.wasm`)**.

### 1.2. Hiện trạng và vấn đề

Bảng dưới đây tóm tắt các hạn chế kỹ thuật thường gặp khi xây dựng bộ lọc quảng cáo chạy trực tiếp trên trình duyệt:

| Mã | Vấn đề |
|---|---|
| P1 | Duyệt tuần tự danh sách hơn 50.000 mẫu cấm cho từng URL có độ phức tạp $O(K \times M)$, tốn trung bình hơn 1,7 ms/URL và gây chậm trình duyệt |
| P2 | Cài đặt máy trạng thái hữu hạn đơn định (`Full DFA`) bằng bảng chuyển trạng thái tĩnh `next[128]` cho gần 780.000 nút tốn hơn 400 MB RAM, không khả thi trong bộ nhớ trình duyệt |
| P3 | Dữ liệu `EasyList` trộn lẫn nhiều loại cú pháp (chú thích `!`, ngoại lệ `@@`, biểu thức chính quy, tùy chọn `$domain=`, luật ẩn phần tử `##`), nếu nạp trực tiếp vào thuật toán tìm chuỗi con sẽ gây chặn nhầm (`False Positive`) |
| P4 | Kiến trúc `Manifest V3` không hỗ trợ `webRequestBlocking` và tự động tắt `Service Worker`, khiến thuật toán đối sánh tự cài đặt không thể quyết định hủy gói tin trực tiếp ở lần tải đầu tiên |
| P5 | Chặn yêu cầu mạng có thể để lại các khung chứa quảng cáo trống rỗng trên bố cục trang web nếu không đi kèm cơ chế ẩn phần tử `DOM` |
| P6 | Người dùng khó quan sát hiệu quả thực tế của thuật toán (số luật đã nạp, số nút trên `DFA`, dung lượng RAM, tốc độ quét theo micro-giây và mẫu `EasyList` nào vừa khớp) nếu thiếu giao diện theo dõi trực quan |

### 1.3. Mục tiêu

| Mã | Mục tiêu |
|---|---|
| G1 | Cài đặt bộ máy phân tích `EasyList` và thuật toán đối sánh đa mẫu `Aho-Corasick` bằng C++17 biên dịch sang `WebAssembly`, đạt độ phức tạp đối sánh tuyến tính $O(M)$ với thời gian quét trung bình dưới 10 $\mu s$/URL |
| G2 | Tối ưu hóa cấu trúc dữ liệu cây `Trie` theo dạng cây thưa `Left-Child Right-Sibling` (`LCRS`), giảm dung lượng bộ nhớ tiêu thụ xuống dưới 20 MB cho toàn bộ tệp `blocklist/easylist.txt` |
| G3 | Tích hợp lõi `WebAssembly` vào tiện ích mở rộng chuẩn `Manifest V2` sử dụng `webRequestBlocking` để chặn trực tiếp các yêu cầu quảng cáo ngay ở lần tải đầu tiên, đồng thời không chặn nhầm khung trang chính (`main_frame`) |
| G4 | Tách và áp dụng các quy tắc `Cosmetic Filtering` (`##`) thông qua `content.js` để ẩn khung quảng cáo trống trên trang web |
| G5 | Xây dựng giao diện `popup` hiển thị thống kê thời gian thực, hỗ trợ bật/tắt toàn cục, danh sách ngoại lệ theo tên miền (`whitelist`), kiểm thử nhanh URL và trang đo hiệu năng trực quan |

### 1.4. Phạm vi

**Phiên bản tối thiểu (MVP):** Bộ phân tích cú pháp `EasyList` (tách luật mạng và luật ẩn phần tử); bộ máy `Aho-Corasick` C++17 biên dịch sang `adblock_wasm.wasm`; lớp cầu nối `wasm_bridge.js` quản lý vùng nhớ `Heap`; tiện ích `Manifest V2` (`manifest.json`, `background.html`, `background.js`) chặn trực tiếp yêu cầu mạng qua `webRequestBlocking`; bộ kiểm thử tự động `tests/run_all.mjs`.

**Trong phạm vi, bổ sung hoàn thiện:** `content.js` tiêm `CSS Selector` ẩn khung quảng cáo; giao diện `popup` hiển thị bộ đếm theo tab, chỉ số lõi C++ `WebAssembly`, công tắc bật/tắt, nút tạm dừng theo từng trang (`whitelist`), công cụ kiểm thử nhanh URL, nhật ký chặn gần đây; trang kiểm thử và đo hiệu năng trực quan `tests/test_runner.html`; kịch bản biên dịch tự động `engine/build_wasm.ps1`.

**Ngoài phạm vi phiên bản này:** Hỗ trợ biểu thức chính quy (`/regex/`) và luật mạng phụ thuộc tên miền đích (`$domain=`) trong `EasyList`; xử lý bộ chọn mở rộng phi chuẩn CSS (`:-abp-has`, `:has-text`, `:xpath`, `+js`); cơ chế tự động tải cập nhật `easylist.txt` định kỳ từ máy chủ từ xa; hỗ trợ phát hành chính thức trên Chrome Web Store theo chuẩn `Manifest V3`.

### 1.5. Ràng buộc kỹ thuật và thuật ngữ

**Ràng buộc kỹ thuật**

| Loại | Ràng buộc |
|---|---|
| Nền tảng trình duyệt | Tiện ích mở rộng chuẩn `Manifest V2` (`manifest_version: 2`), yêu cầu tối thiểu Firefox `109.0` (hoặc các trình duyệt hỗ trợ `webRequestBlocking` như Brave) |
| Công nghệ lõi | C++17 biên dịch sang `WebAssembly` bằng `Emscripten SDK` (`7.0.3` / `em++ 7.0.2-git`) với cờ `-O3` và `-sNO_DYNAMIC_EXECUTION=1` |
| Chính sách bảo mật (`CSP`) | Bắt buộc khai báo `"script-src 'self' 'wasm-unsafe-eval'; object-src 'self';"` trong `manifest.json`; không sử dụng `eval()` hay `new Function()` |
| Bộ dữ liệu đầu vào | Tệp `blocklist/easylist.txt` phiên bản `202610140652` (2.156.714 bytes, 82.332 dòng) đóng gói cục bộ trong thư mục dự án |
| Môi trường kiểm thử | Bộ kiểm thử đơn vị và đo hiệu năng chạy trên `Node.js v24.19.0` và giao diện `tests/test_runner.html` trên trình duyệt |

**Bảng thuật ngữ**

| Thuật ngữ | Ý nghĩa |
|---|---|
| `EasyList` | Danh sách quy tắc lọc quảng cáo mã nguồn mở chuẩn Adblock Plus, gồm luật chặn mạng (`Network Rules`) và luật ẩn phần tử (`Cosmetic Rules`) |
| `Aho-Corasick` | Thuật toán đối sánh đa mẫu xây dựng máy trạng thái hữu hạn (`Automaton`) trên cây `Trie` kết hợp liên kết hậu tố (`suffix_link`), tìm đồng thời nhiều từ khóa trong một lần duyệt $O(M)$ |
| `DFA` | Máy trạng thái hữu hạn đơn định (`Deterministic Finite Automaton`), chuyển trạng thái xác định theo từng ký tự đầu vào |
| `LCRS` | Cấu trúc cây thưa `Left-Child Right-Sibling` biểu diễn các nút con bằng hai chỉ số `first_child` và `next_sibling` thay vì mảng con cố định |
| `WebAssembly` (`.wasm`) | Định dạng mã nhị phân di động có tốc độ thực thi gần mã máy gốc, chạy an toàn trong môi trường hộp cát của trình duyệt |
| `Emscripten` | Chuỗi công cụ biên dịch mã nguồn C/C++ sang `WebAssembly` (`.wasm`) và tệp cầu nối JavaScript (`ES6 Module`) |
| `Manifest V2` / `V3` | Phiên bản đặc tả kiến trúc tiện ích trình duyệt; `Manifest V2` hỗ trợ `webRequestBlocking` và `persistent` background page, còn `Manifest V3` chuyển sang `declarativeNetRequest` và `Service Worker` |
| `webRequestBlocking` | Quyền của `Manifest V2` cho phép hàm lắng nghe `onBeforeRequest` tạm dừng yêu cầu mạng và trả về `{ cancel: true }` để hủy yêu cầu |
| `declarativeNetRequest` (`DNR`) | API chặn mạng theo luật khai báo của `Manifest V3`, thực thi trực tiếp trong nhân trình duyệt với giới hạn số lượng luật |
| `Cosmetic Filtering` | Kỹ thuật tiêm quy tắc CSS (`display: none !important`) từ các dòng chứa `##` trong `EasyList` để ẩn khung quảng cáo trên `DOM` |
| `Whitelist` | Danh sách tên miền ngoại lệ mà người dùng tạm dừng chức năng chặn quảng cáo |
| `Heap Scratch Buffer` | Vùng đệm tĩnh cấp phát sẵn một lần trên `Heap` của `WebAssembly` (`_urlScratchPtr`, 4.096 bytes) để tái sử dụng khi truyền URL |

## Chương 2. Phân tích yêu cầu

### 2.1. Tác nhân

| Tác nhân | Loại | Mô tả |
|---|---|---|
| Người dùng trình duyệt | Chính | Truy cập các trang web; theo dõi số lượng quảng cáo bị chặn qua biểu tượng `Badge` và cửa sổ `popup`; bật/tắt tiện ích, cấu hình `whitelist` cho từng trang, kiểm thử nhanh URL và mở trang `Benchmark Wasm` |
| Trình duyệt (`Browser Runtime`) | Chính, hệ thống | Tiếp nhận các yêu cầu mạng từ trang web, kích hoạt sự kiện `chrome.webRequest.onBeforeRequest` với cờ `blocking`, thực thi lệnh hủy yêu cầu (`{ cancel: true }`), quản lý `chrome.storage.local`, vòng đời tab và tiêm `content.js` |
| Trang web đích (`DOM`) | Phụ, bên ngoài | Phát sinh các yêu cầu tài nguyên phụ (`script`, `image`, `sub_frame`, `xmlhttprequest`...) và chịu tác động của thẻ `<style>` do `content.js` tiêm vào |
| Lõi `C++ WebAssembly` | Phụ, nội bộ | Thực hiện phân tích cú pháp `blocklist/easylist.txt`, dựng cây `Aho-Corasick`, đối sánh URL trả về chỉ số mẫu vi phạm (`pattern_id`) và truy xuất danh sách `CSS Selector` theo tên miền |

### 2.2. Quy tắc nghiệp vụ và xử lý cú pháp

**Quy tắc lọc và chuẩn hóa cú pháp `EasyList` (trong `engine/wasm_engine.cpp`)**

| Mã | Quy tắc |
|---|---|
| BR-01 | Bỏ qua dòng rỗng, dòng chú thích bắt đầu bằng `!`, dòng tiêu đề bắt đầu bằng `[` và toàn bộ luật ngoại lệ bắt đầu bằng `@@` khi nạp vào cây `Aho-Corasick` |
| BR-02 | Tách riêng các dòng chứa `##` sang bộ phân tích `Cosmetic Rules`; bỏ qua hoàn toàn các luật ngoại lệ ẩn phần tử (`#@#`) và các luật mở rộng (`#?#`, `#$#`) |
| BR-03 | Với luật mạng có phần tùy chọn sau dấu `$`: loại bỏ toàn bộ luật chứa `domain=`, `csp=`, `rewrite=` hoặc `popup` nhằm tránh chặn nhầm khi tách bỏ ngữ cảnh; các tùy chọn còn lại được cắt bỏ để lấy phần mẫu URL phía trước `$` |
| BR-04 | Loại bỏ các luật biểu thức chính quy bắt đầu và kết thúc bằng ký tự `/` |
| BR-05 | Cắt bỏ các ký tự neo ở đầu chuỗi (`||`, `|`, `*`) và ở cuối chuỗi (`^`, `|`, `*`) |
| BR-06 | Nếu sau khi cắt neo hai đầu, chuỗi vẫn còn chứa ký tự đại diện hoặc phân tách (`*`, `^`, `|`) ở giữa chuỗi thì loại bỏ vì không phải chuỗi con liên tiếp |
| BR-07 | Chỉ giữ lại các mẫu mạng có độ dài tối thiểu 5 ký tự (`line.length() >= 5`) và gồm toàn bộ ký tự ASCII in được (`32 <= c < 128`) để hạn chế tỷ lệ chặn nhầm (`False Positive`) |
| BR-08 | Với `Cosmetic Rules` (`##`): loại bỏ bộ chọn rỗng, dài quá 240 ký tự, chứa dấu `{`, `}` hoặc chứa cú pháp phi chuẩn CSS (`:-abp-`, `:has-text`, `:upward`, `:remove`, `:xpath`, `:matches-css`, `:style(`, `:watch-attr`, `+js(`) |
| BR-09 | Luật `Cosmetic` không có tên miền trước `##` được lưu vào danh sách dùng chung (`cosmetic_generic`); luật có danh sách tên miền ngăn cách bằng dấu phẩy được lưu vào bảng băm `cosmetic_by_domain` (bỏ qua các tên miền phủ định bắt đầu bằng `~`) |

**Quy tắc vận hành và lọc lưu lượng mạng (trong `background.js` và `content.js`)**

| Mã | Quy tắc |
|---|---|
| BR-10 | Không bao giờ chặn yêu cầu có loại `main_frame` (tài liệu chính của tab) và chỉ kiểm tra các URL có giao thức `http://` hoặc `https://` |
| BR-11 | Khi trạng thái toàn cục `enabled = false`, toàn bộ yêu cầu mạng được cho qua và `content.js` không tiêm luật `Cosmetic` |
| BR-12 | Tên miền nguồn (`originUrl`, `documentUrl` hoặc `initiator`) khớp chính xác hoặc là tên miền con của bất kỳ mục nào trong `whitelist` sẽ được miễn kiểm tra ở cả tầng mạng và tầng `Cosmetic` |
| BR-13 | Khi gặp ký tự ngoài bảng mã ASCII (`c >= 128`, ví dụ tiếng Việt có dấu trong URL), bộ máy `Aho-Corasick` đặt lại trạng thái về nút gốc `0` và tiếp tục duyệt các ký tự tiếp theo mà không gây lỗi truy cập bộ nhớ |
| BR-14 | Khi tiêm `CSS Selector` vào trang web, mỗi quy tắc được chèn độc lập trong khối `try/catch` thông qua `sheet.insertRule()` để một bộ chọn không hợp lệ không làm vô hiệu hóa các quy tắc còn lại |

### 2.3. Yêu cầu chức năng

| Mã | Yêu cầu chức năng | Mức MoSCoW |
|---|---|---|
| FR-01 | Đọc và phân tích toàn bộ tệp `blocklist/easylist.txt` bằng lõi C++ `WebAssembly`, tách thành tập mẫu mạng duy nhất và tập bộ chọn `Cosmetic` | Must |
| FR-02 | Xây dựng máy trạng thái `Aho-Corasick` với các liên kết hậu tố (`suffix_link`) và kế thừa trạng thái khớp (`match_id`) | Must |
| FR-03 | Đối sánh URL đầu vào theo thời gian thực qua hàm `_engine_match_url` và truy vết chính xác chuỗi mẫu `EasyList` đã khớp qua `_engine_get_pattern` | Must |
| FR-04 | Chặn trực tiếp yêu cầu mạng quảng cáo ngay ở lần tải đầu tiên bằng `chrome.webRequest.onBeforeRequest` với cờ `blocking` trả về `{ cancel: true }` | Must |
| FR-05 | Bỏ qua yêu cầu `main_frame` và giao thức nội bộ trình duyệt để bảo đảm không làm gián đoạn việc truy cập trang chính | Must |
| FR-06 | Lưu trữ bền vững trạng thái bật/tắt, danh sách `whitelist` và số liệu thống kê trong `chrome.storage.local` | Must |
| FR-07 | Cập nhật bộ đếm số yêu cầu đã chặn riêng cho từng tab hiển thị trên biểu tượng `Badge` (`chrome.browserAction.setBadgeText`), tự đặt lại khi tải lại trang hoặc đóng tab | Should |
| FR-08 | Truy xuất danh sách `CSS Selector` theo tên miền (bao gồm cả tên miền cha) kết hợp tối đa 180 luật chung và tiêm `<style>` tại thời điểm `document_start` | Should |
| FR-09 | Cho phép người dùng bật/tắt toàn bộ tiện ích thông qua công tắc trên cửa sổ `popup` | Must |
| FR-10 | Cho phép người dùng tạm dừng/bật lại chức năng chặn riêng cho tên miền của tab hiện tại (`whitelist`) | Should |
| FR-11 | Hiển thị thông số kỹ thuật của lõi C++ `WebAssembly` trên `popup`: số mẫu mạng duy nhất, số nút `DFA`, dung lượng RAM, thời gian khởi tạo, tốc độ quét trung bình ($\mu s$), tổng số lượt quét và tổng số lượt chặn | Should |
| FR-12 | Cung cấp ô kiểm thử nhanh URL trực tiếp trên `popup`, trả về kết quả `BLOCKED`/`ALLOWED`, mẫu khớp và thời gian quét ($\mu s$) | Should |
| FR-13 | Lưu và hiển thị danh sách tối đa 25 yêu cầu bị chặn gần nhất (kèm mẫu `EasyList` và thời gian quét) và nút đặt lại thống kê | Should |
| FR-14 | Cung cấp trang kiểm thử và đo hiệu năng trực quan `tests/test_runner.html` mở trực tiếp từ `popup` | Could |
| FR-15 | Tự động tải cập nhật `easylist.txt` theo lịch từ internet | Won't |
| FR-16 | Hỗ trợ đồng bộ danh sách quy tắc tùy biến của người dùng qua đám mây | Won't |

Tổng cộng có 16 yêu cầu chức năng: 7 `Must`, 6 `Should`, 1 `Could`, 2 `Won't`. Toàn bộ 14 yêu cầu thuộc ba mức `Must`, `Should`, `Could` đều đã được cài đặt đầy đủ trong mã nguồn dự án.

### 2.4. Yêu cầu phi chức năng

| Nhóm | Mã | Yêu cầu phi chức năng |
|---|---|---|
| Hiệu năng quét | NFR-01 | Thời gian đối sánh trung bình một URL qua cầu nối JS $\leftrightarrow$ `WebAssembly` trên toàn bộ `EasyList` đạt dưới 10 $\mu s$/URL |
| Hiệu năng khởi tạo | NFR-02 | Thời gian đọc, phân tích 82.332 dòng `easylist.txt` và dựng xong cây `DFA` đạt dưới 1.000 ms (1 giây) |
| Bộ nhớ | NFR-03 | Dung lượng bộ nhớ cho toàn bộ mảng nút cây `Aho-Corasick` không vượt quá 20 MB RAM; kích thước tệp nhị phân `.wasm` nhỏ hơn 100 KB |
| Độ chính xác | NFR-04 | Đạt 100% các ca kiểm thử đơn vị (18/18 test case) về lọc cú pháp, bước nhảy `suffix_link`, xử lý chuỗi UTF-8 và phân loại tập URL thực tế |
| Quản lý bộ nhớ WASM | NFR-05 | Không rò rỉ bộ nhớ `Heap` khi truyền chuỗi liên tục giữa JavaScript và C++; giải phóng bộ nhớ trong khối `finally` và dùng bộ đệm tái sử dụng cho luồng quét nóng |
| Bảo mật (`CSP`) | NFR-06 | Tuân thủ chính sách bảo mật `"script-src 'self' 'wasm-unsafe-eval'; object-src 'self';"`; mã biên dịch `Emscripten` không chứa `eval()` hoặc `new Function()` (`-sNO_DYNAMIC_EXECUTION=1`) |
| Ổn định vận hành | NFR-07 | Duy trì trạng thái cây `DFA` liên tục trong bộ nhớ (`persistent: true`), không phải dựng lại cây giữa phiên duyệt web; khởi tạo bằng cơ chế `singleton promise` (`ensureReady`) chống gọi trùng lặp |
| Khả năng tương thích | NFR-08 | Tương thích chuẩn `Manifest V2` trên Firefox ($\ge 109.0$) và các trình duyệt hỗ trợ MV2; các lệnh `chrome.storage` và `chrome.tabs` bọc dạng `Promise` an toàn |
| Trải nghiệm người dùng | NFR-09 | Giao diện `popup` gọn nhẹ (chiều rộng cố định 370 px), hiển thị tiếng Việt rõ ràng, phản hồi tức thì khi thao tác và không gây giật trang khi duyệt web |
| Khả năng bảo trì | NFR-10 | Tách biệt rõ lõi thuật toán C++ (`engine/wasm_engine.cpp`), lớp cầu nối (`engine/wasm_bridge.js`), kịch bản biên dịch (`engine/build_wasm.ps1`) và lớp giao tiếp trình duyệt (`background.js`, `content.js`, `popup/`) |
| Kiểm thử tự động | NFR-11 | Có kịch bản kiểm thử dòng lệnh (`tests/run_all.mjs`) tái lập được kết quả đo và kiểm tra hồi quy sau mỗi lần biên dịch lại `.wasm` |
| An toàn hiển thị | NFR-12 | Toàn bộ dữ liệu URL và mẫu quy tắc hiển thị trên `popup` được mã hóa ký tự HTML (`escapeHtml`) để chống chèn mã `XSS` |

## Chương 3. Thiết kế hệ thống

### 3.1. Kiến trúc tổng thể và phân chia module

Hệ thống được thiết kế theo mô hình mô-đun phân lớp gồm 4 tầng chính: tầng giao diện người dùng (`popup/`), tầng điều phối và chặn mạng (`background.html`, `background.js`), tầng lọc giao diện trang web (`content.js`), và tầng lõi thuật toán hiệu năng cao (`engine/wasm_bridge.js` kết nối với mã máy `engine/adblock_wasm.wasm`).

![Hình 3.1: Kiến trúc tổng thể hệ thống Aho-Corasick AdBlocker (C++ WebAssembly + Manifest V2)](images/kien-truc.png)

**Cây thư mục thực tế của dự án**

```text
PROJECT I/
├── manifest.json                 # Cấu hình tiện ích chuẩn Manifest V2
├── background.html               # Trang nền persistent nạp background.js dạng ES Module
├── background.js                 # Điều phối lõi Wasm, chặn webRequestBlocking và quản lý trạng thái
├── content.js                    # Tiêm CSS Cosmetic Filtering vào trang web
├── blocklist/
│   └── easylist.txt              # Bộ quy tắc EasyList gốc (82.332 dòng)
├── engine/
│   ├── wasm_engine.cpp           # Mã nguồn C++17: Aho-Corasick DFA + EasyList Parser
│   ├── adblock_wasm.wasm         # Tệp nhị phân WebAssembly đã biên dịch (23.647 bytes)
│   ├── adblock_wasm.js           # Glue code ES6 sinh bởi Emscripten (9.870 bytes)
│   ├── wasm_bridge.js            # Lớp wrapper WasmAdblockEngine quản lý Heap WASM
│   └── build_wasm.ps1            # Kịch bản biên dịch C++ sang WebAssembly
├── tests/
│   ├── test_parser.mjs           # Kiểm thử đơn vị bộ phân tích cú pháp EasyList (TC-01 -> TC-06)
│   ├── test_aho_corasick.mjs     # Kiểm thử thuật toán Aho-Corasick, Suffix Link & UTF-8 (TC-07 -> TC-08)
│   ├── test_easylist.mjs         # Kiểm thử tích hợp EasyList, Cosmetic & 8 URL thực tế (TC-09 -> TC-18)
│   ├── benchmark.mjs             # Đo hiệu năng quét 10.000 lượt URL trên toàn bộ EasyList
│   ├── run_all.mjs               # Kịch bản tổng chạy toàn bộ bộ kiểm thử tự động
│   └── test_runner.html          # Giao diện kiểm thử và đo hiệu năng trên trình duyệt
├── popup/
│   ├── popup.html                # Cấu trúc giao diện cửa sổ Popup Dashboard
│   ├── popup.css                 # Định dạng giao diện nền tối (Dark Mode)
│   └── popup.js                  # Xử lý tương tác người dùng và cập nhật thông số
├── icons/
│   ├── icon16.png                # Biểu tượng 16x16 px
│   ├── icon48.png                # Biểu tượng 48x48 px
│   └── icon128.png               # Biểu tượng 128x128 px
├── ARCHITECTURE.md               # Tài liệu mô tả kiến trúc và giao thức thông điệp
└── README.md                     # Tài liệu hướng dẫn cài đặt, biên dịch và sử dụng
```

**Bảng trách nhiệm từng module**

| Module / Tệp | Dữ liệu sở hữu | Trách nhiệm chính |
|---|---|---|
| `manifest.json` | Siêu dữ liệu và quyền tiện ích | Khai báo `manifest_version: 2`, quyền `webRequestBlocking`, `browser_action`, trang nền `persistent`, `content_scripts` và chính sách `CSP` |
| `background.html` & `background.js` | Trạng thái `enabled`, `whitelist`, `metrics`, `tabBlockedCount` | Nạp lõi `WebAssembly`, chặn yêu cầu mạng đồng bộ qua `onBeforeRequest`, cập nhật `Badge`, lưu `chrome.storage.local` và xử lý 6 loại thông điệp nội bộ |
| `content.js` | Thẻ `<style id="ac-wasm-cosmetic-style">` | Yêu cầu danh sách `CSS Selector` theo `hostname` tại `document_start` và tiêm từng quy tắc ẩn phần tử quảng cáo an toàn |
| `engine/wasm_engine.cpp` | Cây `DFA` (`vector<Node> g`), `patterns`, `cosmetic_generic`, `cosmetic_by_domain` | Phân tích cú pháp `EasyList`, dựng cây `Aho-Corasick`, thực hiện đối sánh URL $O(M)$ và xuất 15 hàm C ABI |
| `engine/wasm_bridge.js` | Thực thể `wasmModule`, vùng đệm tĩnh `_urlScratchPtr` (4 KB) | Đóng gói lời gọi C ABI thành các phương thức JavaScript sạch (`create`, `loadEasyList`, `matchUrl`, `getCosmeticSelectors`, `getStats`) |
| `blocklist/easylist.txt` | 82.332 dòng quy tắc thô | Nguồn dữ liệu quy tắc mạng và quy tắc ẩn phần tử đầu vào |
| `popup/` | Trạng thái hiển thị giao diện | Trình bày thống kê lõi `Wasm`, nhật ký chặn gần đây, công tắc điều khiển và công cụ kiểm thử nhanh URL |

### 3.2. Thiết kế thuật toán và cấu trúc dữ liệu

#### 3.2.1. Thuật toán Aho-Corasick

Thuật toán `Aho-Corasick` giải quyết bài toán đối sánh đồng thời một chuỗi văn bản đầu vào $T$ (URL có độ dài $M$) với tập từ điển gồm $K$ mẫu cấm $P = \{p_1, p_2, \dots, p_K\}$ (52.764 mẫu `EasyList`) thông qua hai giai đoạn:

1. **Xây dựng cây `Trie` (`insert_string`):** Các mẫu cấm được chèn lần lượt từ nút gốc `0` theo từng ký tự ASCII ($c < 128$). Tại nút kết thúc của mỗi mẫu, thuộc tính `match_id` được gán bằng chỉ số duy nhất của mẫu đó trong mảng `patterns` (nếu `match_id == -1`, qua đó tự động khử trùng lặp mà không cần bảng băm phụ).
2. **Xây dựng liên kết hậu tố (`build_automaton`):** Duyệt cây theo chiều rộng (`BFS`) bằng hàng đợi `std::deque<int>`.
   - Mọi nút con trực tiếp của nút gốc `0` đều có `suffix_link = 0`.
   - Với nút con `v` mang ký tự cạnh `ch` của nút `u`, liên kết hậu tố được xác định bằng `g[v].suffix_link = next_state(g[u].suffix_link, g[v].ch)`.
   - Lan truyền trạng thái kết thúc: nếu nút `u` chưa là điểm kết thúc của mẫu nào (`g[u].match_id == -1`) nhưng nút hậu tố `fail_u` có khớp mẫu (`g[fail_u].match_id != -1`), hệ thống gán `g[u].match_id = g[fail_u].match_id`. Nhờ bước lan truyền này, khi quét URL tại mỗi bước chuyển trạng thái chỉ cần kiểm tra duy nhất điều kiện `g[p].match_id != -1` trong $O(1)$.
3. **Đối sánh URL (`match_url`):** Duyệt từng byte của chuỗi URL từ trạng thái `p = 0`. Nếu gặp ký tự không phải ASCII ($c \ge 128$), đặt lại `p = 0`; ngược lại cập nhật `p = next_state(p, c)`. Ngay khi `g[p].match_id != -1`, hàm dừng sớm (`early exit`) và trả về chính xác `pattern_id` khớp đầu tiên. Độ phức tạp thời gian tuyến tính $O(M)$, độc lập với số lượng mẫu $K$.

#### 3.2.2. So sánh cấu trúc `Full DFA` và cây thưa `Left-Child Right-Sibling` (`LCRS`)

Trên tập dữ liệu `blocklist/easylist.txt`, cây `Trie` sinh ra chính xác **778.376 nút** (`nodeCount`). Vì phần lớn các nút trên cây chỉ có 1 đến 2 nút con (bậc trung bình xấp xỉ 1), việc dùng bảng chuyển trạng thái đầy đủ gây lãng phí bộ nhớ nghiêm trọng. Trong `engine/wasm_engine.cpp`, mỗi nút được thiết kế theo cấu trúc `LCRS`:

```cpp
struct Node {
    int suffix_link = 0;      // 4 bytes: chỉ số nút liên kết hậu tố
    int first_child = -1;     // 4 bytes: chỉ số nút con đầu tiên
    int next_sibling = -1;    // 4 bytes: chỉ số nút anh em kế tiếp
    int match_id = -1;        // 4 bytes: chỉ số pattern khớp (-1 nếu không khớp)
    unsigned char ch = 0;     // 1 byte (+ 3 bytes alignment padding): ký tự cạnh
};
```

![Hình 3.2: Biểu diễn cây Trie thưa theo cấu trúc Left-Child Right-Sibling (LCRS)](images/cau-truc-lcrs.png)

Bảng so sánh định lượng trên cùng tập **778.376 nút** của `blocklist/easylist.txt`:

| Tiêu chí | `Full DFA` (mảng tĩnh `next[128]`) | `LCRS` trong `engine/wasm_engine.cpp` |
|---|---|---|
| Kích thước mỗi nút (`sizeof(Node)`) | 520 bytes (`128 × 4` + `suffix_link` + `match_id`) | **20 bytes** (`4 × 4` + `1` + `3` padding) |
| Tổng RAM cho 778.376 nút | ~404,76 MB | **14,85 MB** (15.567.520 bytes) |
| Mức tiết kiệm bộ nhớ | Mốc chuẩn (0%) | **Giảm 96,33% dung lượng RAM** |
| Số lần duyệt khi tìm nút con (`find_child`) | 1 lần truy cập mảng ($O(1)$) | Trung bình 1–2 bước nhảy danh sách liên kết |
| Tính khả thi trong trình duyệt | Không khả thi (dễ tràn giới hạn bộ nhớ tab/extension) | Rất phù hợp, nằm gọn trong `Linear Memory` của `WebAssembly` |

#### 3.2.3. Thiết kế giao diện nhị phân C ABI và quản lý bộ nhớ `WebAssembly`

Thay vì dùng `Embind` (sinh mã cầu nối lớn và chậm hơn), lõi C++ xuất trực tiếp 15 hàm theo chuẩn C ABI (`extern "C" EMSCRIPTEN_KEEPALIVE`) kết hợp hai hàm quản lý bộ nhớ `_malloc` và `_free`:

- **Truyền tệp lớn (`easylist.txt` ~2,15 MB):** `WasmAdblockEngine._allocString()` cấp phát vùng nhớ trực tiếp trên `Heap` của `WebAssembly` (khởi tạo `-sINITIAL_MEMORY=33554432` tương đương 32 MB và cho phép mở rộng `-sALLOW_MEMORY_GROWTH=1`) để tránh tràn ngăn xếp (`Stack Overflow`), sau đó giải phóng trong khối `finally`.
- **Tối ưu đường nóng (`matchUrl`):** Constructor của `WasmAdblockEngine` cấp phát trước một vùng đệm tĩnh `_urlScratchPtr` kích thước **4.096 bytes** trên `Heap`. Với mọi URL có độ dài byte UTF-8 $\le 4.096$ bytes (hầu hết URL thực tế), hàm `matchUrl()` ghi đè trực tiếp vào `_urlScratchPtr` mà không tốn chi phí gọi `_malloc`/`_free`.
- **Trả chuỗi từ C++ sang JS:** Dùng một bộ đệm thành viên tĩnh `return_buffer` trong `AhoCorasickEngine` để trả con trỏ `const char*` cho `_engine_parse_line` và `_engine_get_cosmetic_selectors`, tránh rò rỉ bộ nhớ cấp phát động.

### 3.3. Thiết kế luồng xử lý dữ liệu

Hệ thống vận hành theo 4 giai đoạn nối tiếp nhau:

1. **Giai đoạn 1 — Biên dịch (`Build`):** Chạy kịch bản `engine/build_wasm.ps1` gọi `em++.exe` biên dịch `engine/wasm_engine.cpp` thành `engine/adblock_wasm.wasm` (23.647 bytes) và `engine/adblock_wasm.js` (9.870 bytes) với cấu hình ES6 Module (`-sMODULARIZE=1 -sEXPORT_ES6=1`) và không thực thi mã động (`-sNO_DYNAMIC_EXECUTION=1`).
2. **Giai đoạn 2 — Khởi tạo (`Boot`):** Khi trình duyệt nạp tiện ích, `background.html` thực thi `background.js` dạng module. Hàm `ensureReady()` đọc cấu hình từ `chrome.storage.local`, khởi tạo `WasmAdblockEngine.create()`, đọc toàn bộ `blocklist/easylist.txt` bằng `fetch(chrome.runtime.getURL(...))` và gọi `engine.loadEasyList()` dựng cây `DFA` một lần duy nhất rồi giữ cố định trong RAM (`persistent: true`).
3. **Giai đoạn 3 — Chặn yêu cầu mạng (`Runtime`):** Mọi yêu cầu HTTP/HTTPS đi qua `chrome.webRequest.onBeforeRequest` với cờ `["blocking"]`. Nếu tiện ích đang bật, yêu cầu không phải `main_frame` và tên miền nguồn không nằm trong `whitelist`, `background.js` gọi `wasmEngine.matchUrl(details.url)`. Nếu khớp mẫu quảng cáo, hệ thống cập nhật thống kê, tăng số đỏ trên `Badge` và trả ngay `{ cancel: true }` để hủy yêu cầu trước khi gói tin rời khỏi trình duyệt.
4. **Giai đoạn 4 — Ẩn phần tử giao diện (`Cosmetic`):** Tại thời điểm `document_start`, `content.js` gửi `GET_COSMETIC_SELECTORS` kèm `hostname` về `background.js`. Lõi C++ gom toàn bộ quy tắc theo tên miền hiện tại và các tên miền cha (ví dụ `news.vnexpress.net` kế thừa thêm luật của `vnexpress.net`) cùng tối đa 180 luật chung, trả về để `content.js` chèn vào thẻ `<style id="ac-wasm-cosmetic-style">`.

![Hình 3.3: Biểu đồ tuần tự luồng xử lý request và ẩn phần tử quảng cáo](images/luong-xu-ly.png)

**Bảng giao thức trao đổi thông điệp (`Message Passing`)**

| Mã thông điệp (`type`) | Chiều gửi | Dữ liệu gửi | Phản hồi / Tác động |
|---|---|---|---|
| `GET_COSMETIC_SELECTORS` | `content.js` $\rightarrow$ `background.js` | `{ hostname }` | Trả `{ enabled, selectors[] }` từ lõi C++ `Wasm` |
| `GET_POPUP_DATA` | `popup.js` $\rightarrow$ `background.js` | Không có | Trả trạng thái, `currentHost`, `currentTabCount`, `engineStats`, `metrics` |
| `TOGGLE_GLOBAL` | `popup.js` $\rightarrow$ `background.js` | `{ enabled }` | Lưu trạng thái bật/tắt toàn cục vào `chrome.storage.local` |
| `TOGGLE_SITE_WHITELIST` | `popup.js` $\rightarrow$ `background.js` | `{ hostname }` | Thêm hoặc gỡ tên miền khỏi mảng `whitelist` |
| `TEST_MANUAL_URL` | `popup.js` $\rightarrow$ `background.js` | `{ url }` | Gọi `engine.matchUrl(url)`, trả `{ url, matched, pattern, scanUs }` |
| `RESET_STATS` | `popup.js` $\rightarrow$ `background.js` | Không có | Đặt lại toàn bộ bộ đếm `metrics` và `tabBlockedCount` |

### 3.4. Thiết kế giao diện `popup`

Cửa sổ `popup` (`popup/popup.html`, rộng 370 px, sử dụng tông màu nền tối `#0f172a` và màu nhấn `#38bdf8`) được tổ chức thành 6 vùng dọc: thanh tiêu đề, thẻ trạng thái trang hiện tại, lưới 6 thông số lõi C++ `WebAssembly`, khung kiểm thử nhanh URL, danh sách yêu cầu vừa bị chặn và thanh nút thao tác.

![Hình 3.4: Giao diện Popup Dashboard của tiện ích](images/gd-popup.png)

| Phần tử giao diện | Nội dung | Loại | Thuộc tính | Ghi chú |
|---|---|---|---|---|
| Biểu tượng & Tiêu đề | Logo lá chắn (`icon48.png`), tiêu đề "Aho-Corasick Blocker" và nhãn "C++ WebAssembly • MV2 Blocking" | Image, text label, badge | Hiển thị | Cố định ở phần đầu |
| Công tắc `#toggle-global` | Bật hoặc tắt toàn bộ chức năng chặn của tiện ích | Checkbox switch | Sự kiện `change`; mặc định bật (`checked`) | Gửi thông điệp `TOGGLE_GLOBAL` |
| Nhãn `#current-host` | Tên miền của tab đang hoạt động (ví dụ `vnexpress.net`) | Text label | Hiển thị; tự cắt dấu `...` nếu quá dài | Hiện "Trang nội bộ trình duyệt" trên trang hệ thống |
| Bộ đếm `#tab-blocked-count` | Số lượng yêu cầu quảng cáo đã chặn trên tab hiện tại | Text label | Hiển thị nổi bật màu đỏ (`#ef4444`) | Đồng bộ với số `Badge` trên thanh công cụ |
| Nút `#btn-whitelist` | Tạm dừng hoặc bật lại việc chặn trên tên miền hiện tại | Button | Sự kiện `click`; vô hiệu hóa trên trang nội bộ | Đổi sang màu vàng cảnh báo (`.paused`) khi đang tạm dừng |
| Lưới thông số kỹ thuật (6 ô) | `Network Rules`, `DFA Nodes`, `RAM C++ Wasm`, `Tốc độ quét TB`, `Tổng đã quét`, `Tổng đã chặn` | Stat grid (3 × 2) | Hiển thị định dạng phân tách hàng nghìn | Dữ liệu lấy trực tiếp từ `engine.getStats()` và `state.metrics` |
| Ô `#input-test-url` & Nút `#btn-test-url` | Nhập một URL bất kỳ để kiểm thử tức thì qua lõi C++ `Wasm` | Text input + button | Sự kiện `click` và phím `Enter` | Gửi `TEST_MANUAL_URL`; kết quả hiện ở `#test-result` (đỏ `BLOCKED` hoặc xanh `ALLOWED`) kèm thời gian $\mu s$ và mẫu khớp |
| Danh sách `#recent-list` & `#init-time-label` | Hiển thị tối đa 12 yêu cầu bị chặn gần nhất (mẫu `EasyList`, thời gian $\mu s$, URL) và thời gian khởi tạo `Init: ... ms` | Scrollable list (`max-height: 118px`) | Cuộn dọc; toàn bộ chuỗi qua `escapeHtml` | Hiện thông báo trống khi chưa có yêu cầu bị chặn |
| Nút `#btn-open-bench` | Mở trang `tests/test_runner.html` trong tab mới | Button | Sự kiện `click` | Gọi `chrome.tabs.create` |
| Nút `#btn-reset-stats` | Đặt lại toàn bộ bộ đếm và nhật ký chặn về 0 | Button | Sự kiện `click`; viền đỏ khi di chuột | Gửi `RESET_STATS` và làm mới dữ liệu |

## Chương 4. Cài đặt

### 4.1. Công nghệ và công cụ sử dụng

| Thành phần | Công nghệ / Phiên bản | Vai trò trong dự án |
|---|---|---|
| Ngôn ngữ lõi thuật toán | C++17 | Cài đặt `AhoCorasickEngine`, bộ phân tích `EasyList` và xuất hàm C ABI |
| Trình biên dịch WebAssembly | `Emscripten SDK 7.0.3` (`em++ 7.0.2-git`, `LLVM/Clang`) | Biên dịch `engine/wasm_engine.cpp` sang `.wasm` và mô-đun cầu nối `ES6` |
| Nền tảng tiện ích | WebExtensions `Manifest V2` (Firefox $\ge 109.0$ / Brave) | Cung cấp `webRequestBlocking`, `browserAction`, `storage`, `tabs`, `content_scripts` |
| Ngôn ngữ điều phối & giao diện | JavaScript (`ES Modules`), HTML5, CSS3 | Triển khai `wasm_bridge.js`, `background.js`, `content.js` và giao diện `popup/` |
| Môi trường kiểm thử dòng lệnh | `Node.js v24.19.0` | Thực thi bộ kiểm thử tự động `tests/run_all.mjs` và kiểm tra cú pháp (`--check`) |
| Tự động hóa biên dịch | Windows PowerShell | Thực thi `engine/build_wasm.ps1` tự động cấu hình đường dẫn `C:\emsdk` và biên dịch |
| Bộ dữ liệu lọc | `EasyList` phiên bản `202610140652` | Danh sách 82.332 dòng quy tắc chặn quảng cáo thực tế |

### 4.2. Tổ chức mã nguồn

Bảng dưới đây thống kê toàn bộ các tệp mã nguồn và cấu hình thực tế đang vận hành trong workspace:

| Đường dẫn tệp | Số dòng | Kích thước (bytes) | Mô tả chức năng |
|---|---:|---:|---|
| `manifest.json` | 50 | 1.248 | Cấu hình tiện ích chuẩn `Manifest V2`, quyền hạn và `CSP` |
| `background.html` | 11 | 323 | Trang nền `persistent` nạp `background.js` với `type="module"` |
| `background.js` | 281 | 10.380 | Điều phối khởi tạo `Wasm`, chặn mạng `webRequestBlocking`, quản lý `Badge` và thông điệp |
| `content.js` | 55 | 2.047 | Tiêm `CSS Selector` ẩn khung quảng cáo tại `document_start` |
| `engine/wasm_engine.cpp` | 435 | 13.243 | Mã nguồn C++17 cài đặt `Aho-Corasick` (`LCRS`) và `EasyList Parser` |
| `engine/adblock_wasm.wasm` | — (nhị phân) | 23.647 | Tệp nhị phân `WebAssembly` biên dịch với `-O3` |
| `engine/adblock_wasm.js` | 2 (nén) | 9.870 | Mã cầu nối `ES6 Module` do `Emscripten` sinh tự động |
| `engine/wasm_bridge.js` | 176 | 6.196 | Lớp `WasmAdblockEngine` quản lý `Heap`, vùng đệm 4 KB và tải tệp `.wasm` |
| `engine/build_wasm.ps1` | 64 | 2.874 | Kịch bản biên dịch `wasm_engine.cpp` sang `adblock_wasm.wasm` + `.js` |
| `tests/test_parser.mjs` | 63 | 1.944 | Kiểm thử đơn vị bộ phân tích cú pháp `EasyList` (`TC-01` – `TC-06`) |
| `tests/test_aho_corasick.mjs` | 53 | 1.662 | Kiểm thử `Suffix Link` và xử lý chuỗi `UTF-8` (`TC-07` – `TC-08`) |
| `tests/test_easylist.mjs` | 81 | 3.164 | Kiểm thử tích hợp `easylist.txt`, `Cosmetic` và 8 URL thực tế (`TC-09` – `TC-18`) |
| `tests/benchmark.mjs` | 47 | 1.564 | Đo hiệu năng quét 10.000 lượt URL trên toàn bộ `EasyList` |
| `tests/run_all.mjs` | 41 | 1.385 | Kịch bản tổng điều phối chạy tuần tự toàn bộ bộ kiểm thử và benchmark |
| `tests/test_runner.html` | 303 | 13.839 | Giao diện kiểm thử và đo hiệu năng trực quan chạy trên trình duyệt |
| `popup/popup.html` | 108 | 4.377 | Cấu trúc HTML của cửa sổ `Popup Dashboard` |
| `popup/popup.css` | 388 | 6.280 | Giao diện `Dark Mode`, lưới chỉ số và thanh cuộn nhật ký |
| `popup/popup.js` | 151 | 5.925 | Kết nối dữ liệu thời gian thực từ `background.js` và xử lý thao tác người dùng |
| `blocklist/easylist.txt` | 82.332 | 2.156.714 | Tập quy tắc lọc quảng cáo `EasyList` đầu vào |

### 4.3. Chi tiết cài đặt các module cốt lõi

#### 4.3.1. Bộ phân tích và lõi `Aho-Corasick` (`engine/wasm_engine.cpp`)
- **Cấu trúc nút và khởi tạo bộ nhớ:** `AhoCorasickEngine::reset()` gọi `g.reserve(800000)` trước khi nạp `EasyList` nhằm tránh cấp phát lại mảng `std::vector<Node>` nhiều lần khi chèn hơn 52.000 mẫu. Sau khi hoàn tất `BFS` trong `build_automaton()`, hàm gọi `g.shrink_to_fit()` để trả lại phần bộ nhớ dư thừa về `Heap`.
- **Phân tích hai luồng trong một lượt đọc:** Hàm `engine_load_easylist(const char *content)` duyệt trực tiếp con trỏ ký tự thô `const char *p` theo từng dòng (`\n`), không cần sao chép toàn bộ tệp sang `std::istringstream`. Mỗi dòng đi qua `parse_network_rule(line)`; nếu không phải luật mạng và có chứa `##`, dòng được chuyển cho `parse_cosmetic_rule(line)`.
- **Tra cứu `Cosmetic` theo phân cấp tên miền:** Hàm `engine_get_cosmetic_selectors(const char *hostname, int max_generic)` tách dần các hậu tố tên miền theo dấu `.` (ví dụ `a.b.example.com` $\rightarrow$ `b.example.com` $\rightarrow$ `example.com`) để thu thập đầy đủ quy tắc đặc thù trước khi nối thêm tối đa `max_generic` quy tắc chung, ngăn cách bằng ký tự `\n`.

#### 4.3.2. Lớp cầu nối và kịch bản biên dịch (`engine/wasm_bridge.js` & `engine/build_wasm.ps1`)
- **Định vị đa môi trường:** Trong `WasmAdblockEngine.create()`, hàm `locateFile(path)` tự động phân biệt môi trường chạy: dùng `chrome.runtime.getURL("engine/" + path)` khi chạy trong tiện ích mở rộng, và dùng `new URL("./" + path, import.meta.url).href` khi chạy trên `Node.js` hoặc trang web độc lập.
- **Biên dịch chuẩn bảo mật:** `engine/build_wasm.ps1` tự động xác định thư mục Python và Node đi kèm trong `C:\emsdk` (đưa lên đầu `PATH` để tránh xung đột với bản giả lập `WindowsApps\python.exe` trên Windows) và biên dịch với bộ cờ:
  ```powershell
  -O3 -std=c++17 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker,node `
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=33554432 -sNO_DYNAMIC_EXECUTION=1
  ```
- **Tối ưu truyền URL:** Hàm `matchUrl(url)` tính độ dài byte UTF-8 bằng `lengthBytesUTF8(url) + 1`; nếu $\le 4.096$ bytes thì ghi thẳng vào `_urlScratchPtr`, chỉ gọi `_malloc`/`_free` trong trường hợp hiếm gặp URL dài vượt quá 4 KB.

#### 4.3.3. Trang nền chặn mạng (`background.html` & `background.js`)
- **Hỗ trợ ES Module trên Manifest V2:** Firefox `Manifest V2` không hỗ trợ nạp `ES Module` trực tiếp qua trường `background.scripts`; việc dùng `background.html` chứa `<script type="module" src="background.js"></script>` cho phép nhập chuẩn `WasmAdblockEngine` từ `engine/wasm_bridge.js`.
- **Tương thích API đa trình duyệt:** Các hàm `storageGet`, `storageSet` và `getActiveTab` bọc `chrome.storage.local` và `chrome.tabs.query` trong `Promise`, đồng thời việc xác định tên miền trang gọi tài nguyên hỗ trợ cả `details.originUrl` (chuẩn Firefox), `details.documentUrl` và `details.initiator` (chuẩn Chromium).
- **Trì hoãn ghi đĩa (`Debounce`):** Khi trang web tải hàng chục tài nguyên cùng lúc, `scheduleSaveState()` gom việc lưu `chrome.storage.local` sau mỗi 800 ms để tránh ghi đĩa liên tục làm giảm tốc độ duyệt web.

#### 4.3.4. Bộ lọc giao diện và cửa sổ điều khiển (`content.js` & `popup/popup.js`)
- **Chèn CSS chống lỗi dây chuyền (`content.js`):** Hàm `applyRulesToSheet()` lặp qua từng `selector` và gọi `sheet.insertRule(...)` bên trong khối `try/catch`. Nếu `document.head` chưa sẵn sàng tại thời điểm `document_start`, kịch bản tự động đăng ký sự kiện `DOMContentLoaded` (cờ `{ once: true }`) để tiêm ngay khi cây `DOM` hình thành.
- **Chống `XSS` và cập nhật trực quan (`popup/popup.js`):** Mọi chuỗi động (URL quảng cáo, mẫu `EasyList` khớp được) đều đi qua hàm `escapeHtml()` trước khi đưa vào `innerHTML`. Ô kiểm thử URL hỗ trợ cả nhấn nút `Quét` lẫn phím `Enter`.

### 4.4. Quy ước mã nguồn

- Tên tệp dùng chữ thường nối bằng dấu gạch dưới đối với thư mục lõi (`wasm_engine.cpp`, `wasm_bridge.js`, `test_wasm_node.mjs`) và dấu gạch ngang hoặc ngắn gọn cho các phần tử giao diện (`popup.html`, `popup.css`).
- Tên biến, tên hàm và tên lớp viết bằng tiếng Anh: C++ dùng `snake_case` cho hàm/biến (`build_automaton`, `match_url`) và `PascalCase` cho cấu trúc (`AhoCorasickEngine`, `Node`); JavaScript dùng `camelCase` cho hàm/biến (`matchUrl`, `ensureReady`, `updateTabBadge`) và `PascalCase` cho lớp (`WasmAdblockEngine`).
- Toàn bộ hàm C ABI xuất sang `WebAssembly` mang tiền tố thống nhất `engine_` (`engine_load_easylist`, `engine_match_url`, `engine_get_pattern`...).
- Chuỗi hiển thị giao diện và chú thích giải thích nghiệp vụ viết bằng tiếng Việt chuẩn có dấu.
- Kiểm tra cú pháp bắt buộc bằng `node --check` cho mọi tệp JavaScript và chạy lại `node engine/test_wasm_node.mjs` sau mỗi thay đổi mã nguồn.

## Chương 5. Thiết kế và kết quả kiểm thử

### 5.1. Phương pháp và môi trường kiểm thử

Kiểm thử được tiến hành theo hai cấp độ: kiểm thử đơn vị và tích hợp tự động cho lõi C++ `WebAssembly` (kết hợp phân vùng tương đương, giá trị biên độ dài 4 và 5 ký tự, bước nhảy `suffix_link` và xử lý UTF-8), kèm đo lường hiệu năng đối chứng trên toàn bộ dữ liệu thực tế `blocklist/easylist.txt`.

| Thành phần môi trường | Cấu hình thực tế |
|---|---|
| Hệ điều hành | Windows (64-bit) |
| Trình biên dịch C++ $\rightarrow$ Wasm | `Emscripten SDK 7.0.3` (`em++ 7.0.2-git`, chuẩn C++17, cờ tối ưu `-O3`) |
| Môi trường chạy kiểm thử tự động | `Node.js v24.19.0` (`C:\emsdk\node\24.19.0_64bit\node.exe`) |
| Tập dữ liệu kiểm thử | `blocklist/easylist.txt` (phiên bản `202610140652`, 82.332 dòng, 2.156.714 bytes) |
| Kịch bản chạy kiểm thử | `node engine/test_wasm_node.mjs` và giao diện `tests/test_runner.html` |
| Kiểm tra tĩnh cú pháp | `node --check background.js`, `content.js`, `popup/popup.js` và phân tích JSON `manifest.json` |

### 5.2. Bảng quyết định (Decision Table) cho logic lọc URL

Bảng quyết định dưới đây mô tả toàn bộ các điều kiện kiểm soát luồng chặn trong hàm lắng nghe `chrome.webRequest.onBeforeRequest` của `background.js`:

| Điều kiện / Hành động | Quy tắc 1 | Quy tắc 2 | Quy tắc 3 | Quy tắc 4 | Quy tắc 5 | Quy tắc 6 |
|---|---|---|---|---|---|---|
| Tiện ích đang bật (`state.enabled`) và lõi `Wasm` đã nạp | Sai | Đúng | Đúng | Đúng | Đúng | Đúng |
| Loại tài nguyên khác `main_frame` | Không xét | Sai | Đúng | Đúng | Đúng | Đúng |
| Giao thức là `http://` hoặc `https://` | Không xét | Không xét | Sai | Đúng | Đúng | Đúng |
| Tên miền nguồn (`initiatorHost`) không nằm trong `whitelist` | Không xét | Không xét | Không xét | Sai | Đúng | Đúng |
| `wasmEngine.matchUrl(details.url).matched == true` | Không xét | Không xét | Không xét | Không xét | Sai | Đúng |
| **Gọi bộ máy C++ `Aho-Corasick`** | Không | Không | Không | Không | Có | Có |
| **Cập nhật bộ đếm & `Badge` tab** | Không | Không | Không | Không | Chỉ `totalScanned` | Tăng `totalBlocked` & `Badge` |
| **Giá trị trả về cho trình duyệt** | `{}` (Cho qua) | `{}` (Cho qua) | `{}` (Cho qua) | `{}` (Cho qua) | `{}` (Cho qua) | **`{ cancel: true }` (Chặn)** |

### 5.3. Bộ test case chức năng

Toàn bộ 18 ca kiểm thử chức năng dưới đây được định nghĩa và chạy tự động trực tiếp trong `tests/run_all.mjs` trên tệp nhị phân `engine/adblock_wasm.wasm`:

| Mã | Nhóm kiểm thử | Dữ liệu đầu vào | Kết quả mong đợi | Kết quả thực tế |
|---|---|---|---|---|
| TC-01 | Parser (`WASM-TC01`) | `! Version: 20261014` và `[Adblock Plus 2.0]` | Trả về chuỗi rỗng `""` | Đạt |
| TC-02 | Parser (`WASM-TC02`) | `@@\|\|googleadservices.com^$document` | Trả về `""` (bỏ qua luật ngoại lệ `@@`) | Đạt |
| TC-03 | Parser (`WASM-TC03`) | `\|\|pagead2.googlesyndication.com^$third-party` | Trả về `pagead2.googlesyndication.com` | Đạt |
| TC-04 | Parser (`WASM-TC04`) | `-ads-manager/$domain=~wordpress.org` | Trả về `""` (bỏ qua luật có `$domain=`) | Đạt |
| TC-05 | Parser (`WASM-TC05`) | `.com/watch.*.js?key=` và `ads.example.com^banner/ad.js` | Trả về `""` (bỏ qua wildcard ở giữa) | Đạt |
| TC-06 | Giá trị biên (`WASM-TC06`) | `\|\|ad.c^` (4 ký tự) và `\|\|ads12^` (5 ký tự) | `""` với 4 ký tự; `ads12` với 5 ký tự | Đạt |
| TC-07 | Suffix Link (`WASM-TC07`) | Từ điển `["abce_fake", "bcd_real"]`, URL `https://demo.site/abcd_real/banner.png` | `matched = true`, `pattern = "bcd_real"` | Đạt |
| TC-08 | UTF-8 (`WASM-TC08`) | Từ điển `["doubleclick.net"]`, URL `https://báo-mới.vn/click?dest=https://doubleclick.net/ads` | `matched = true`, `pattern = "doubleclick.net"` | Đạt |
| TC-09 | Nạp EasyList (`WASM-TC09`) | Toàn bộ `blocklist/easylist.txt` (82.332 dòng) | Nạp $> 50.000$ mẫu và $> 700.000$ nút | Đạt (52.764 mẫu, 778.376 nút) |
| TC-10 | Cosmetic (`WASM-TC10`) | `getCosmeticSelectors("vnexpress.net", 50)` | Trả về danh sách $\ge 50$ bộ chọn CSS hợp lệ | Đạt |
| TC-11 | URL thực tế | `https://vnexpress.net/khoa-hoc-cong-nghe` | `ALLOWED` (`matched = false`) | Đạt (`ALLOWED`) |
| TC-12 | URL thực tế | `https://securepubads.g.doubleclick.net/pcs/view?xai=AKAOjs` | `BLOCKED` (`matched = true`) | Đạt (`g.doubleclick.net`) |
| TC-13 | URL thực tế | `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js` | `BLOCKED` (`matched = true`) | Đạt (`pagead2.googlesyndication.com`) |
| TC-14 | URL thực tế | `https://github.com/torvalds/linux` | `ALLOWED` (`matched = false`) | Đạt (`ALLOWED`) |
| TC-15 | URL thực tế | `https://adserver.adtech.de/addyn/3.0/1234` | `BLOCKED` (`matched = true`) | Đạt (`adtech.de`) |
| TC-16 | URL thực tế | `https://cdn.example.com/assets/app.ads.controller.js?v=1` | `BLOCKED` (`matched = true`) | Đạt (`.ads.controller.js`) |
| TC-17 | URL thực tế | `https://scholar.google.com/scholar?q=aho+corasick+automaton` | `ALLOWED` (`matched = false`) | Đạt (`ALLOWED`) |
| TC-18 | URL thực tế | `https://track.adform.net/Serving/TrackPoint/?pm=12345` | `BLOCKED` (`matched = true`) | Đạt (`adform.net`) |

Tổng kết bộ kiểm thử tự động: **18/18 ca kiểm thử Đạt (tỷ lệ 100%, 0 lỗi)**. Đồng thời, bước kiểm tra cú pháp tĩnh bằng `node --check` trên `background.js`, `content.js`, `popup/popup.js` và phân tích JSON `manifest.json` đều kết thúc với mã thoát `0`.

![Hình 5.1: Kết quả chạy bộ kiểm thử tự động trên Node.js (engine/test_wasm_node.mjs)](images/test-node-result.png)

![Hình 5.2: Giao diện kiểm thử và đo hiệu năng trực quan (engine/test_runner.html)](images/test-runner-ui.png)

### 5.4. Kết quả đo hiệu năng (Benchmark)

Các số liệu dưới đây được đo trực tiếp trên máy thử nghiệm (`Node.js v24.19.0`) với bộ dữ liệu thực tế `blocklist/easylist.txt`.

#### 5.4.1. Thống kê khởi tạo và bộ nhớ trên toàn bộ `EasyList`

| Thông số đo đạc | Giá trị thực tế |
|---|---|
| Kích thước tệp `blocklist/easylist.txt` | 2.156.714 bytes (82.332 dòng) |
| Số dòng `Network Rules` hợp lệ | 53.267 dòng |
| Số mẫu `Network` duy nhất nạp vào `DFA` | 52.764 mẫu |
| Số quy tắc `Cosmetic` (`##`) hợp lệ | 23.989 luật (13.634 generic + 10.355 theo domain) |
| Tổng số nút trên cây `DFA` (`nodeCount`) | 778.376 nút |
| Dung lượng RAM mảng nút `g` (`memoryBytes`) | 15.567.520 bytes (**14,85 MB**) |
| Kích thước tệp biên dịch `adblock_wasm.wasm` | 23.647 bytes (**23,09 KB**) |
| Thời gian nạp & dựng `DFA` (trung bình 3 lần đo: 441,73 / 396,09 / 368,96 ms) | **402,26 ms** (lần chạy đơn `test_wasm_node.mjs`: 588,32 ms) |

#### 5.4.2. So sánh tốc độ quét: `Aho-Corasick WebAssembly` và duyệt tuần tự (`Brute-force`)

Phép đo thực hiện trên cùng tập 8 URL thực tế và cùng 52.764 mẫu mạng trích xuất từ `blocklist/easylist.txt` (10.000 lượt quét cho `Aho-Corasick WebAssembly` và 80 lượt quét cho phương pháp duyệt tuần tự bằng `String.prototype.includes`):

| Phương pháp đối sánh | Độ phức tạp lý thuyết | Thời gian quét trung bình ($\mu s$/URL) | Thông lượng ước tính (URL/giây) | Hệ số tăng tốc |
|---|---|---:|---:|---:|
| Duyệt tuần tự (`Brute-force`, 52.764 mẫu) | $O(K \times M)$ | 1.723,000 $\mu s$ | ~580 URL/s | 1,0× |
| **`Aho-Corasick` C++ `WebAssembly` (`.wasm`)** | **$O(M)$** | **3,637 $\mu s$** *(chạy đơn `test_wasm_node.mjs`: 3,868 $\mu s$)* | **~274.950 URL/s** | **473,7×** |

![Hình 5.3: Biểu đồ so sánh tốc độ quét URL giữa Aho-Corasick WebAssembly và duyệt tuần tự](images/benchmark-chart.png)

#### 5.4.3. Thời gian quét chi tiết cho từng URL kiểm thử (trung bình 1.000 lượt/URL)

| URL kiểm thử | Kết quả | Mẫu `EasyList` khớp | Thời gian trung bình ($\mu s$) |
|---|---|---|---:|
| `https://adserver.adtech.de/addyn/3.0/1234` | `BLOCKED` | `adtech.de` | 1,422 |
| `https://track.adform.net/Serving/TrackPoint/?pm=12345` | `BLOCKED` | `adform.net` | 1,774 |
| `https://securepubads.g.doubleclick.net/pcs/view?xai=AKAOjs` | `BLOCKED` | `g.doubleclick.net` | 1,992 |
| `https://github.com/torvalds/linux` | `ALLOWED` | — | 2,221 |
| `https://vnexpress.net/khoa-hoc-cong-nghe` | `ALLOWED` | — | 3,154 |
| `https://cdn.example.com/assets/app.ads.controller.js?v=1` | `BLOCKED` | `.ads.controller.js` | 3,161 |
| `https://scholar.google.com/scholar?q=aho+corasick+automaton` | `ALLOWED` | — | 4,341 |
| `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js` | `BLOCKED` | `pagead2.googlesyndication.com` | 4,835 |

Nhận xét thực nghiệm: Các URL bị chặn có mẫu khớp xuất hiện sớm ở phần tên miền (`adtech.de`, `adform.net`, `g.doubleclick.net`) đạt thời gian quét rất thấp (1,42 – 1,99 $\mu s$) nhờ cơ chế dừng sớm ngay khi `g[p].match_id != -1`. Các URL an toàn phải duyệt hết chiều dài chuỗi vẫn giữ thời gian từ 2,22 đến 4,34 $\mu s$, khẳng định tính tuyến tính $O(M)$ của thuật toán.

## Chương 6. Đánh giá

### 6.1. Kết quả đạt được

| Hạng mục | Kết quả hoàn thành |
|---|---|
| Thuật toán và tối ưu bộ nhớ | Cài đặt hoàn chỉnh thuật toán `Aho-Corasick` trên cây thưa `LCRS` bằng C++17; giảm dung lượng bộ nhớ từ ~404,76 MB (`Full DFA`) xuống **14,85 MB** (tiết kiệm 96,33%) cho 778.376 nút |
| Biên dịch `WebAssembly` | Đóng gói toàn bộ bộ phân tích `EasyList` và máy trạng thái vào tệp nhị phân `adblock_wasm.wasm` chỉ nặng **23,09 KB**, tuân thủ chặt `CSP` (`-sNO_DYNAMIC_EXECUTION=1`), tối ưu đường nóng bằng vùng đệm tĩnh 4 KB |
| Tiện ích trình duyệt | Hoàn thiện đầy đủ kiến trúc `Manifest V2` (`manifest.json`, `background.html`, `background.js`, `content.js`, `popup/`) chặn trực tiếp yêu cầu quảng cáo bằng `webRequestBlocking` và ẩn khung quảng cáo trống bằng `Cosmetic Filtering` |
| Hiệu năng thực tế | Thời gian nạp 82.332 dòng `EasyList` trung bình **402,26 ms**; tốc độ quét trung bình **3,637 $\mu s$/URL**, nhanh hơn **473,7 lần** so với duyệt tuần tự |
| Kiểm thử | Bộ kiểm thử tự động `tests/run_all.mjs` đạt **18/18 test case (100%)**; có trang `tests/test_runner.html` phục vụ trình diễn trực tiếp trên trình duyệt |

### 6.2. Hạn chế hiện tại và hướng phát triển

**Hạn chế hiện tại**

- **Phạm vi cú pháp `EasyList`:** Bộ phân tích hiện loại bỏ các quy tắc biểu thức chính quy (`/regex/`), quy tắc chứa ký tự đại diện `*` hoặc `^` ở giữa chuỗi, quy tắc ràng buộc tên miền (`$domain=`) và chưa xây dựng tầng đối sánh riêng cho các quy tắc ngoại lệ mạng (`@@`) của `EasyList`.
- **Kiểm tra hậu điều kiện neo:** Các ký tự neo `||` và `^` ở hai đầu được cắt bỏ để nạp chuỗi con vào cây `Aho-Corasick`, chưa đối chiếu lại biên tên miền hoặc loại tài nguyên (`$script`, `$third-party`) sau bước khớp chuỗi con.
- **Khả năng tương thích nền tảng:** Kiến trúc hiện tại dùng `Manifest V2` (`webRequestBlocking`) nên hoạt động tốt trên Firefox và các trình duyệt hỗ trợ MV2 (như Brave), nhưng chưa phát hành được trên Chrome Web Store vốn yêu cầu bắt buộc `Manifest V3`.
- **Cập nhật bộ quy tắc tĩnh:** Tệp `blocklist/easylist.txt` đang được đóng gói cục bộ trong thư mục dự án, chưa có cơ chế tự động tải bản cập nhật mới theo lịch.

**Hướng phát triển**

- **Kiến trúc lọc hai tầng (Candidate Filtering + Verification):** Giữ `Aho-Corasick` làm tầng lọc thô tốc độ cao để tìm ra các quy tắc ứng viên khớp chuỗi con đặc trưng (token dài nhất), sau đó kiểm tra các điều kiện phụ (`||`, `^`, `*`, `$third-party`, `$domain=`, ngoại lệ `@@`) trên tập ứng viên nhỏ đó để nâng cao độ phủ và giảm thiểu tuyệt đối tỷ lệ chặn nhầm.
- **Tiền biên dịch cây `DFA` ra định dạng nhị phân (`compiled_trie.bin`):** Tuần tự hóa sẵn mảng nút `LCRS` ở bước xây dựng để nạp thẳng vào `Linear Memory` của `WebAssembly` trong vài mili-giây thay vì phân tích lại tệp văn bản `easylist.txt` mỗi lần khởi động.
- **Mở rộng sang kiến trúc lai `Manifest V3`:** Hỗ trợ thêm nhánh triển khai cho Google Chrome bằng cách dùng lõi C++ `WebAssembly` quan sát yêu cầu mạng và tự động sinh luật động nạp vào `chrome.declarativeNetRequest.updateDynamicRules`.
- **Cập nhật quy tắc tự động và bộ quy tắc tùy biến:** Bổ sung tác vụ cập nhật định kỳ `EasyList` (và `ABPVN List` cho các trang web Việt Nam), cho phép người dùng tự thêm luật chặn hoặc nhập/xuất danh sách `whitelist`.

## Tài liệu tham khảo

1. A. V. Aho và M. J. Corasick, *Efficient String Matching: An Aid to Bibliographic Search*, Communications of the ACM, vol. 18, no. 6, tr. 333–340, 1975.
2. EasyList Project, *EasyList — Filter list for Adblock Plus*, https://easylist.to/.
3. Adblock Plus, *How to write filters*, https://help.adblockplus.org/hc/en-us/articles/360062733293-How-to-write-filters.
4. Emscripten Documentation, *Building Projects and Interacting with Code*, https://emscripten.org/docs/.
5. Mozilla Developer Network (MDN), *webRequest.onBeforeRequest — WebExtensions API*, https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/webRequest/onBeforeRequest.
6. Mozilla Developer Network (MDN), *Content Security Policy (CSP) in Manifest V2/V3*, https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Content_Security_Policy.
7. Chrome for Developers, *declarativeNetRequest API & Manifest V3 Overview*, https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest.
8. WebAssembly Community Group, *WebAssembly Core Specification*, https://webassembly.github.io/spec/core/.
