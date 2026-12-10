/* airverse · sanitize.js —— B 轨占位实现
 *
 * 现在只是直通：返回原字符串，不做任何过滤。
 * W1 由 B 轨替换为真正的白名单清洗器，必须满足 CONTRACTS.md 里的签名：
 *     window.sanitizeHtml(html) -> string
 *     window.sanitizeNotes(notes) -> notes
 * 在替换之前，任何"看起来安全"的结论都不成立。
 */
window.sanitizeHtml = function (html) {
  return String(html == null ? "" : html);
};

window.sanitizeNotes = function (notes) {
  return Array.isArray(notes) ? notes : [];
};
