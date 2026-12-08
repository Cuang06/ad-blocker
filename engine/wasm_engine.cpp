/**
 * engine/wasm_engine.cpp
 * Lõi thuật toán Aho-Corasick & Bộ phân tích cú pháp EasyList viết bằng C++
 * để biên dịch sang WebAssembly (.wasm) chạy trực tiếp trong Chrome Extension Manifest V3.
 *
 * Cấu trúc tối ưu bộ nhớ:
 * - Cây Trie thưa Left-Child Right-Sibling (first_child / next_sibling)
 * - Chỉ tốn ~20 bytes/node (~15 MB cho toàn bộ >790.000 nodes của EasyList)
 * - Độ phức tạp đối sánh URL: O(M) theo độ dài URL, không phụ thuộc số lượng rule K
 */

#include <string>
#include <vector>
#include <deque>
#include <unordered_map>
#include <algorithm>
#include <cstring>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define WASM_EXPORT extern "C" EMSCRIPTEN_KEEPALIVE
#else
#define WASM_EXPORT extern "C"
#endif

using namespace std;

namespace {

struct AhoCorasickEngine {
    struct Node {
        int suffix_link = 0;
        int first_child = -1;
        int next_sibling = -1;
        int match_id = -1;     // -1 nếu không khớp, >= 0 là chỉ số trong patterns
        unsigned char ch = 0;
    };

    vector<Node> g;
    vector<string> patterns;

    // Lưu trữ luật Cosmetic Filtering (##)
    vector<string> cosmetic_generic;
    unordered_map<string, vector<string>> cosmetic_by_domain;

    // Thống kê quá trình nạp EasyList
    int total_lines = 0;
    int valid_network_rules = 0;
    int cosmetic_domain_rules = 0;
    bool is_built = false;

    // Bộ đệm chuỗi trả về cho JavaScript (tránh rò rỉ bộ nhớ heap)
    string return_buffer;

    AhoCorasickEngine() {
        reset();
    }

    void reset() {
        g.clear();
        g.reserve(800000);
        g.push_back(Node());
        patterns.clear();
        cosmetic_generic.clear();
        cosmetic_by_domain.clear();
        total_lines = 0;
        valid_network_rules = 0;
        cosmetic_domain_rules = 0;
        is_built = false;
        return_buffer.clear();
    }

    inline int find_child(int u, unsigned char c) const {
        for (int v = g[u].first_child; v != -1; v = g[v].next_sibling) {
            if (g[v].ch == c) return v;
        }
        return -1;
    }

    inline int next_state(int u, unsigned char c) const {
        while (u != 0) {
            int v = find_child(u, c);
            if (v != -1) return v;
            u = g[u].suffix_link;
        }
        int v = find_child(0, c);
        return v != -1 ? v : 0;
    }

    int insert_string(const string &s) {
        if (s.empty()) return -1;
        int p = 0;
        bool has_ascii = false;
        for (unsigned char c : s) {
            if (c >= 128) continue;
            has_ascii = true;
            int nxt = find_child(p, c);
            if (nxt == -1) {
                nxt = static_cast<int>(g.size());
                Node new_node;
                new_node.ch = c;
                new_node.next_sibling = g[p].first_child;
                g[p].first_child = nxt;
                g.push_back(new_node);
            }
            p = nxt;
        }
        if (!has_ascii) return -1;
        if (g[p].match_id == -1) {
            g[p].match_id = static_cast<int>(patterns.size());
            patterns.push_back(s);
        }
        is_built = false;
        return g[p].match_id;
    }

    void build_automaton() {
        deque<int> q;
        for (int v = g[0].first_child; v != -1; v = g[v].next_sibling) {
            g[v].suffix_link = 0;
            q.push_back(v);
        }

        while (!q.empty()) {
            int u = q.front();
            q.pop_front();

            int fail_u = g[u].suffix_link;
            if (g[u].match_id == -1 && g[fail_u].match_id != -1) {
                g[u].match_id = g[fail_u].match_id;
            }

            for (int v = g[u].first_child; v != -1; v = g[v].next_sibling) {
                g[v].suffix_link = next_state(fail_u, g[v].ch);
                q.push_back(v);
            }
        }
        g.shrink_to_fit();
        is_built = true;
    }

    int match_url(const char *url) const {
        if (!url) return -1;
        int p = 0;
        for (const unsigned char *ptr = reinterpret_cast<const unsigned char *>(url); *ptr != '\0'; ++ptr) {
            unsigned char c = *ptr;
            if (c >= 128) {
                p = 0;
                continue;
            }
            p = next_state(p, c);
            if (g[p].match_id != -1) {
                return g[p].match_id;
            }
        }
        return -1;
    }
};

AhoCorasickEngine g_engine;

static inline string trim_str(const string &s) {
    size_t start = 0;
    while (start < s.size() && (s[start] == ' ' || s[start] == '\t' || s[start] == '\r' || s[start] == '\n')) {
        start++;
    }
    size_t end = s.size();
    while (end > start && (s[end - 1] == ' ' || s[end - 1] == '\t' || s[end - 1] == '\r' || s[end - 1] == '\n')) {
        end--;
    }
    return s.substr(start, end - start);
}

static bool is_valid_css_selector(const string &sel) {
    if (sel.empty() || sel.size() > 240) return false;
    // Loại bỏ các bộ chọn mở rộng không phải chuẩn CSS thuần
    if (sel.find(":-abp-") != string::npos ||
        sel.find(":has-text") != string::npos ||
        sel.find(":upward") != string::npos ||
        sel.find(":remove") != string::npos ||
        sel.find(":xpath") != string::npos ||
        sel.find(":matches-css") != string::npos ||
        sel.find(":style(") != string::npos ||
        sel.find(":watch-attr") != string::npos ||
        sel.find("+js(") != string::npos ||
        sel.find('{') != string::npos ||
        sel.find('}') != string::npos) {
        return false;
    }
    return true;
}

static string parse_network_rule(const string &raw_line) {
    string line = trim_str(raw_line);
    if (line.empty()) return "";

    // 1. Bỏ qua comment (!), header ([Adblock]) và whitelist (@@)
    if (line[0] == '!' || line[0] == '[' || line.rfind("@@", 0) == 0) {
        return "";
    }

    // 2. Bỏ qua Cosmetic rules
    if (line.find("##") != string::npos ||
        line.find("#@#") != string::npos ||
        line.find("#?#") != string::npos ||
        line.find("#$#") != string::npos) {
        return "";
    }

    // 3. Xử lý phần tùy chọn sau dấu '$'
    size_t dollar_pos = line.find('$');
    if (dollar_pos != string::npos) {
        string opts = line.substr(dollar_pos + 1);
        if (opts.find("domain=") != string::npos ||
            opts.find("csp=") != string::npos ||
            opts.find("rewrite=") != string::npos ||
            opts.find("popup") != string::npos) {
            return "";
        }
        line = line.substr(0, dollar_pos);
    }

    // 4. Bỏ qua Regex rule (/.../)
    if (line.size() >= 2 && line.front() == '/' && line.back() == '/') {
        return "";
    }

    // 5. Cắt bỏ ký tự neo ở đầu (||, |, *)
    if (line.rfind("||", 0) == 0) {
        line = line.substr(2);
    } else {
        while (!line.empty() && (line.front() == '|' || line.front() == '*')) {
            line.erase(line.begin());
        }
    }

    // 6. Cắt bỏ ký tự neo ở cuối (^, |, *)
    while (!line.empty() && (line.back() == '^' || line.back() == '|' || line.back() == '*')) {
        line.pop_back();
    }

    // 7. Nếu còn wildcard (*, ^, |) ở giữa chuỗi -> bỏ qua
    if (line.find('*') != string::npos ||
        line.find('^') != string::npos ||
        line.find('|') != string::npos) {
        return "";
    }

    // 8. Giữ pattern >= 5 ký tự để tránh chặn nhầm (False Positive)
    if (line.length() < 5) {
        return "";
    }

    // 9. Chỉ nhận ký tự ASCII thuần (< 128) để tương thích hoàn toàn với Chrome DNR urlFilter
    for (unsigned char c : line) {
        if (c >= 128 || c < 32) {
            return "";
        }
    }

    return line;
}

static void parse_cosmetic_rule(const string &raw_line) {
    string line = trim_str(raw_line);
    if (line.empty() || line[0] == '!' || line.rfind("@@", 0) == 0) return;
    if (line.find("#@#") != string::npos ||
        line.find("#?#") != string::npos ||
        line.find("#$#") != string::npos) {
        return;
    }

    size_t pos = line.find("##");
    if (pos == string::npos) return;

    string domain_part = trim_str(line.substr(0, pos));
    string selector = trim_str(line.substr(pos + 2));

    if (!is_valid_css_selector(selector)) return;

    if (domain_part.empty()) {
        g_engine.cosmetic_generic.push_back(selector);
        return;
    }

    size_t start = 0;
    bool added = false;
    while (start < domain_part.size()) {
        size_t comma = domain_part.find(',', start);
        string dom = trim_str(
            comma == string::npos
                ? domain_part.substr(start)
                : domain_part.substr(start, comma - start)
        );
        if (!dom.empty() && dom[0] != '~') {
            g_engine.cosmetic_by_domain[dom].push_back(selector);
            added = true;
        }
        if (comma == string::npos) break;
        start = comma + 1;
    }
    if (added) {
        g_engine.cosmetic_domain_rules++;
    }
}

} // namespace

// ============================================================================
// CÁC HÀM EXPORT SANG JAVASCRIPT / WEBASSEMBLY
// ============================================================================

WASM_EXPORT void engine_reset() {
    g_engine.reset();
}

WASM_EXPORT const char *engine_parse_line(const char *raw_line) {
    if (!raw_line) {
        g_engine.return_buffer.clear();
        return g_engine.return_buffer.c_str();
    }
    g_engine.return_buffer = parse_network_rule(raw_line);
    return g_engine.return_buffer.c_str();
}

WASM_EXPORT int engine_insert_pattern(const char *pattern) {
    if (!pattern) return -1;
    return g_engine.insert_string(pattern);
}

WASM_EXPORT void engine_build() {
    g_engine.build_automaton();
}

WASM_EXPORT int engine_load_easylist(const char *content) {
    g_engine.reset();
    if (!content) return 0;

    const char *p = content;
    while (*p != '\0') {
        const char *line_start = p;
        while (*p != '\0' && *p != '\n') {
            p++;
        }
        string line(line_start, static_cast<size_t>(p - line_start));
        if (*p == '\n') p++;

        g_engine.total_lines++;
        string net_pat = parse_network_rule(line);
        if (!net_pat.empty()) {
            g_engine.valid_network_rules++;
            g_engine.insert_string(net_pat);
        } else if (line.find("##") != string::npos) {
            parse_cosmetic_rule(line);
        }
    }

    g_engine.build_automaton();
    return static_cast<int>(g_engine.patterns.size());
}

WASM_EXPORT int engine_match_url(const char *url) {
    return g_engine.match_url(url);
}

WASM_EXPORT const char *engine_get_pattern(int pattern_id) {
    if (pattern_id < 0 || pattern_id >= static_cast<int>(g_engine.patterns.size())) {
        return "";
    }
    return g_engine.patterns[pattern_id].c_str();
}

/**
 * Trả về danh sách CSS Selector (ngăn cách bởi ký tự '\n') cho hostname hiện tại:
 * - Tất cả domain-specific rules khớp với hostname và các domain cha (vd: news.vnexpress.net -> vnexpress.net)
 * - Kèm tối đa max_generic luật generic phổ biến để ẩn khung quảng cáo chung
 */
WASM_EXPORT const char *engine_get_cosmetic_selectors(const char *hostname, int max_generic) {
    g_engine.return_buffer.clear();

    if (hostname && hostname[0] != '\0') {
        string host(hostname);
        // Duyệt từ subdomain đầy đủ lên root domain (vd: a.b.com -> b.com)
        size_t pos = 0;
        while (true) {
            string sub = host.substr(pos);
            auto it = g_engine.cosmetic_by_domain.find(sub);
            if (it != g_engine.cosmetic_by_domain.end()) {
                for (const string &sel : it->second) {
                    g_engine.return_buffer.append(sel);
                    g_engine.return_buffer.push_back('\n');
                }
            }
            size_t dot = host.find('.', pos);
            if (dot == string::npos) break;
            pos = dot + 1;
        }
    }

    int limit = max_generic > 0 ? min(max_generic, static_cast<int>(g_engine.cosmetic_generic.size())) : 0;
    for (int i = 0; i < limit; ++i) {
        g_engine.return_buffer.append(g_engine.cosmetic_generic[i]);
        g_engine.return_buffer.push_back('\n');
    }

    return g_engine.return_buffer.c_str();
}

WASM_EXPORT int engine_get_total_lines() {
    return g_engine.total_lines;
}

WASM_EXPORT int engine_get_valid_rules() {
    return g_engine.valid_network_rules;
}

WASM_EXPORT int engine_get_unique_patterns() {
    return static_cast<int>(g_engine.patterns.size());
}

WASM_EXPORT int engine_get_node_count() {
    return static_cast<int>(g_engine.g.size());
}

WASM_EXPORT int engine_get_memory_bytes() {
    return static_cast<int>(g_engine.g.size() * sizeof(AhoCorasickEngine::Node));
}

WASM_EXPORT int engine_get_cosmetic_generic_count() {
    return static_cast<int>(g_engine.cosmetic_generic.size());
}

WASM_EXPORT int engine_get_cosmetic_domain_count() {
    return g_engine.cosmetic_domain_rules;
}
