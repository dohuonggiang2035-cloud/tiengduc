import * as XLSX from "xlsx";
import mammoth from "mammoth";
import { getDocumentProxy, extractText } from "unpdf";

const MAX_BYTES = 8 * 1024 * 1024;
const DATA_PATH = "data/vocabulary.json";

function cors(origin, env) {
  const allowed = env.ALLOWED_ORIGIN || "https://dohuonggiang2035-cloud.github.io";
  const permitted = origin === allowed ? origin : allowed;
  return {
    "Access-Control-Allow-Origin": permitted,
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}
function reply(body, status, origin, env) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(origin, env), "Content-Type": "application/json; charset=utf-8" }
  });
}
function normalize(s) {
  return String(s || "").trim().toLocaleLowerCase("de").replace(/\s+/g, " ");
}
function clean(s) {
  return String(s ?? "").replace(/\u0000/g, "").trim();
}
function makeEntry(de, vi, ex, topic) {
  de = clean(de); vi = clean(vi);
  if (!de || !vi) return null;
  return { de, vi, ex: clean(ex), t: clean(topic) || "Từ mới từ cộng đồng" };
}
function parseText(source, defaultTopic = "Từ mới từ cộng đồng") {
  const entries = [];
  let topic = defaultTopic;
  for (const raw of String(source || "").replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      topic = line.replace(/^#+\s*/, "").trim() || topic;
      continue;
    }
    let parts;
    if (line.includes("|")) parts = line.split("|").map(x => x.trim());
    else if (line.includes("\t")) parts = line.split("\t").map(x => x.trim());
    else {
      const match = line.match(/^(.+?):\s+(.+)$/);
      if (!match) continue;
      parts = [match[1].trim(), match[2].trim()];
    }
    if (parts.length >= 2) {
      const entry = makeEntry(parts[0], parts[1], parts.slice(2).join(" | "), topic);
      if (entry) entries.push(entry);
    }
  }
  return entries;
}
function rowsToEntries(rows, defaultTopic = "Từ mới từ cộng đồng") {
  if (!rows.length) return [];
  const header = rows[0].map(v => normalize(v));
  const find = keys => header.findIndex(h => keys.some(k => h.includes(k)));
  const deCol = find(["deutsch", "german", "wort", "từ tiếng đức", "từ đức"]);
  const viCol = find(["vietnamese", "meaning", "translation", "nghĩa", "tiếng việt"]);
  const exCol = find(["example", "beispiel", "ví dụ"]);
  const topicCol = find(["topic", "category", "chủ đề"]);
  const hasHeader = deCol >= 0 && viCol >= 0;
  const start = hasHeader ? 1 : 0;
  const entries = [];
  let activeTopic = defaultTopic;
  for (const row of rows.slice(start)) {
    const cells = row.map(clean);
    if (!cells.some(Boolean)) continue;
    const de = cells[hasHeader ? deCol : 0];
    const vi = cells[hasHeader ? viCol : 1];
    const ex = cells[hasHeader ? exCol : 2] || "";
    const topic = (hasHeader && topicCol >= 0 ? cells[topicCol] : "") || activeTopic;
    const entry = makeEntry(de, vi, ex, topic);
    if (entry) entries.push(entry);
  }
  return entries;
}
async function extractEntries(file, ext) {
  const buffer = await file.arrayBuffer();
  if (ext === "txt" || ext === "md") {
    return parseText(new TextDecoder("utf-8").decode(buffer));
  }
  if (["csv", "xlsx", "xls"].includes(ext)) {
    const workbook = XLSX.read(buffer, { type: "array", raw: false });
    const all = [];
    for (const sheetName of workbook.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: "", raw: false });
      all.push(...rowsToEntries(rows, sheetName || "Từ mới từ cộng đồng"));
    }
    return all;
  }
  if (ext === "docx") {
    const result = await mammoth.extractRawText({ arrayBuffer });
    return parseText(result.value);
  }
  if (ext === "pdf") {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const result = await extractText(pdf, { mergePages: true });
    const text = Array.isArray(result.text) ? result.text.join("\n") : result.text;
    return parseText(text);
  }
  throw new Error("Định dạng file không được hỗ trợ.");
}
async function githubRequest(url, token, options = {}) {
  return fetch(url, {
    ...options,
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
}
async function updateGitHub(entries, env) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPOSITORY) throw new Error("Worker chưa được cấu hình GITHUB_TOKEN hoặc GITHUB_REPOSITORY.");
  const [owner, repo] = env.GITHUB_REPOSITORY.split("/");
  if (!owner || !repo) throw new Error("GITHUB_REPOSITORY phải có dạng owner/repository.");
  const api = "https://api.github.com/repos/" + owner + "/" + repo + "/contents/" + DATA_PATH;
  const get = await githubRequest(api, env.GITHUB_TOKEN);
  let current = [];
  let sha;
  if (get.ok) {
    const payload = await get.json();
    sha = payload.sha;
    const binary = atob(payload.content.replace(/\n/g, ""));
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    current = JSON.parse(new TextDecoder().decode(bytes));
    if (!Array.isArray(current)) throw new Error("Kho dữ liệu hiện tại không phải một mảng JSON.");
  } else if (get.status !== 404) {
    throw new Error("GitHub không cho phép đọc kho dữ liệu: HTTP " + get.status);
  }
  const known = new Set(current.map(item => normalize(item.de)));
  let added = 0;
  let duplicates = 0;
  for (const item of entries) {
    const key = normalize(item.de);
    if (!key || known.has(key)) { duplicates++; continue; }
    known.add(key);
    current.push(item);
    added++;
  }
  if (!added) return { added: 0, duplicates, commit: "Không tạo commit vì không có từ mới." };
  const content = btoa(Array.from(new TextEncoder().encode(JSON.stringify(current, null, 2)), b => String.fromCharCode(b)).join(""));
  const put = await githubRequest(api, env.GITHUB_TOKEN, {
    method: "PUT",
    body: JSON.stringify({
      message: "Add " + added + " vocabulary entries from admin upload",
      content,
      ...(sha ? { sha } : {})
    })
  });
  const result = await put.json();
  if (!put.ok) throw new Error("GitHub cập nhật thất bại: " + (result.message || put.status));
  return { added, duplicates, commit: result.commit?.sha || "Đã cập nhật" };
}
export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin, env) });
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return reply({ ok: true, service: "vocabulary-upload" }, 200, origin, env);
    if (request.method !== "POST" || url.pathname !== "/upload") return reply({ error: "Không tìm thấy endpoint." }, 404, origin, env);
    const auth = request.headers.get("Authorization") || "";
    const supplied = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!env.ADMIN_PASSWORD || supplied !== env.ADMIN_PASSWORD) return reply({ error: "Sai mật khẩu quản trị." }, 401, origin, env);
    const length = Number(request.headers.get("Content-Length") || 0);
    if (length > MAX_BYTES + 100000) return reply({ error: "File vượt quá giới hạn 8 MB." }, 413, origin, env);
    try {
      const form = await request.formData();
      const file = form.get("file");
      if (!file || typeof file.arrayBuffer !== "function") return reply({ error: "Không nhận được file." }, 400, origin, env);
      if (file.size > MAX_BYTES) return reply({ error: "File vượt quá giới hạn 8 MB." }, 413, origin, env);
      const ext = String(file.name || "").split(".").pop().toLowerCase();
      if (!["txt", "md", "csv", "xlsx", "xls", "docx", "pdf"].includes(ext)) return reply({ error: "Định dạng file chưa được hỗ trợ." }, 415, origin, env);
      const entries = await extractEntries(file, ext);
      if (!entries.length) return reply({ error: "Không tìm thấy từ vựng. Hãy dùng dạng Từ tiếng Đức | Nghĩa tiếng Việt | Ví dụ." }, 422, origin, env);
      const result = await updateGitHub(entries, env);
      return reply({ parsed: entries.length, ...result }, 200, origin, env);
    } catch (error) {
      return reply({ error: error?.message || "Lỗi xử lý file." }, 500, origin, env);
    }
  }
};