/* airverse · sanitize.js —— 笔记 HTML 的白名单清洗器（B 轨）
 *
 * 对外接口（见 CONTRACTS.md §6）：
 *     window.sanitizeHtml(html, { vault }) -> string
 *     window.sanitizeNotes(notes, { vault }) -> Note[]（新数组，不改原对象）
 *     window.sanitizeStyleValue(value) -> string（不安全时返回空串）
 *
 * 做法：DOMParser 解析成惰性文档（不执行脚本、不加载资源），
 * 再按白名单逐个节点重建。没列出来的一律进不去，不靠正则去"找坏东西"。
 */
(function () {
  "use strict";

  var TEXT_TAGS = "p br div span strong b em i u s strike del mark h1 h2 h3 h4 h5 h6 ul ol li pre code blockquote hr";
  var KEEP = Object.create(null);
  TEXT_TAGS.split(" ").forEach(function (t) { KEEP[t] = 1; });

  // 连同内容一起删除；其余未列出的标签只剥标签、保留文字
  var DROP = Object.create(null);
  ("script style iframe object embed svg math template noscript noembed noframes " +
   "textarea select title head link meta base").split(" ").forEach(function (t) { DROP[t] = 1; });

  var CSS_PROPS = Object.create(null);
  ("color background-color font-family font-size font-weight font-style text-align text-decoration")
    .split(" ").forEach(function (p) { CSS_PROPS[p] = 1; });

  var CLASSES = { wl: 1, tag: 1, chk: 1, done: 1 };
  var CSS_FUNCS = { rgb: 1, rgba: 1, hsl: 1, hsla: 1 };
  var FONT_SIZES = ["", "x-small", "small", "medium", "large", "x-large", "xx-large", "xxx-large"];

  var LOCAL_MEDIA = /^app:\/\/local\/media\/([A-Za-z0-9._-]+)$/;
  var VAULT_MEDIA = /^vault-media:\/\/local\/([A-Za-z0-9._-]+)$/;
  // 不含 svg：旧笔记可能内嵌位图，删掉等于丢内容
  var DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp|bmp|avif);base64,[A-Za-z0-9+\/=\s]+$/i;

  function styleValue(value) {
    var v = String(value == null ? "" : value).trim();
    if (!v || v.length > 300) return "";
    // 只放行常规字符；反斜杠、尖括号、花括号、分号、冒号、@ 都不在内
    if (!/^[\w#,.%()\s'"+\/\-\u0080-\uffff]+$/.test(v) || v.indexOf("/*") >= 0) return "";
    if ((v.split("'").length - 1) % 2 || (v.split('"').length - 1) % 2) return "";
    var re = /([\w-]*)\s*\(/g, m;
    while ((m = re.exec(v))) { if (!CSS_FUNCS[m[1].toLowerCase()]) return ""; }
    return v;
  }

  function cleanStyle(text, isMedia) {
    var raw = String(text || ""), kept = [], changed = false;
    raw.split(";").forEach(function (part) {
      if (!part.trim()) return;
      var i = part.indexOf(":");
      var prop = i > 0 ? part.slice(0, i).trim().toLowerCase() : "";
      var val = i > 0 ? styleValue(part.slice(i + 1)) : "";
      var ok = !!val && (CSS_PROPS[prop] === 1 ||
        (isMedia && prop === "width" && /^\d{1,4}(?:\.\d+)?(?:%|px)$/.test(val)));
      if (ok) kept.push(prop + ": " + val); else changed = true;
    });
    // 全部合格就原样返回，避免无意义地改写正常笔记
    return changed ? (kept.length ? kept.join("; ") + ";" : "") : raw.trim();
  }

  function httpUrl(value) {
    var v = String(value || "").replace(/[\u0000-\u0020]+/g, "");
    if (v.indexOf("//") === 0) v = "https:" + v;
    if (!/^https?:\/\//i.test(v)) return "";
    try {
      var u = new URL(v);
      return u.protocol === "http:" || u.protocol === "https:" ? v : "";
    } catch (e) { return ""; }
  }

  function mediaUrl(value, isImage, vault) {
    var v = String(value || "").trim();
    var m = LOCAL_MEDIA.exec(v) || (vault ? VAULT_MEDIA.exec(v) : null);
    if (m) return /^\.+$/.test(m[1]) ? "" : v;
    return isImage && DATA_IMAGE.test(v) ? v : "";
  }

  function pass(html, vault) {
    var src = new DOMParser().parseFromString("<!doctype html><body>" + html, "text/html");
    var doc = document.implementation.createHTMLDocument("");
    var root = doc.createElement("div");

    function common(from, to) {
      var cls = (from.getAttribute("class") || "").split(/\s+/).filter(function (c) {
        return Object.prototype.hasOwnProperty.call(CLASSES, c);
      });
      if (cls.length) to.setAttribute("class", cls.join(" "));
      var line = from.getAttribute("data-line");
      if (line !== null && /^\d{1,9}$/.test(line)) to.setAttribute("data-line", line);
      var tag = to.localName;
      var st = cleanStyle(from.getAttribute("style"), tag === "img" || tag === "video");
      if (st) to.setAttribute("style", st);
      if (tag === "a" && cls.indexOf("wl") >= 0 && from.hasAttribute("data-title")) {
        to.setAttribute("data-title", from.getAttribute("data-title"));
      }
      if (tag === "span" && cls.indexOf("tag") >= 0 && from.hasAttribute("data-tag")) {
        to.setAttribute("data-tag", from.getAttribute("data-tag"));
      }
    }

    // 远程媒体不加载，但把地址留给用户
    function remoteLink(url, label, inLink) {
      if (inLink) return doc.createTextNode(label + " " + url);
      var a = doc.createElement("a");
      a.setAttribute("href", url);
      a.setAttribute("target", "_blank");
      a.setAttribute("rel", "noopener noreferrer");
      a.textContent = label;
      return a;
    }

    function size(from, to) {
      ["width", "height"].forEach(function (k) {
        var v = from.getAttribute(k);
        if (v !== null && /^\d{1,5}%?$/.test(v)) to.setAttribute(k, v);
      });
    }

    function image(n, out, inLink) {
      var alt = n.getAttribute("alt"), raw = n.getAttribute("src");
      var url = mediaUrl(raw, true, vault);
      if (!url) {
        var far = httpUrl(raw);
        if (far) out.appendChild(remoteLink(far, "🖼 " + (alt || "远程图片"), inLink));
        else if (alt) out.appendChild(doc.createTextNode(alt));
        return;
      }
      var el = doc.createElement("img");
      if (alt !== null) el.setAttribute("alt", alt);
      el.setAttribute("src", url);
      common(n, el); size(n, el);
      out.appendChild(el);
    }

    function video(n, out, inLink) {
      var el = doc.createElement("video"), far = "", ok = false;
      if (n.hasAttribute("controls")) el.setAttribute("controls", "");
      var pre = n.getAttribute("preload");
      if (/^(none|metadata|auto)$/.test(pre || "")) el.setAttribute("preload", pre);
      var own = mediaUrl(n.getAttribute("src"), false, vault);
      if (own) { el.setAttribute("src", own); ok = true; }
      else far = httpUrl(n.getAttribute("src"));
      Array.prototype.forEach.call(n.children, function (c) {
        if (c.localName !== "source") return;
        var u = mediaUrl(c.getAttribute("src"), false, vault);
        if (!u) { far = far || httpUrl(c.getAttribute("src")); return; }
        var s = doc.createElement("source");
        s.setAttribute("src", u);
        var type = c.getAttribute("type");
        if (/^video\/[\w.+-]+$/.test(type || "")) s.setAttribute("type", type);
        el.appendChild(s); ok = true;
      });
      if (ok) { common(n, el); size(n, el); out.appendChild(el); }
      else if (far) out.appendChild(remoteLink(far, "🎬 远程视频", inLink));
    }

    function walk(from, out, inLink) {
      for (var n = from.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3) { out.appendChild(doc.createTextNode(n.data)); continue; }
        if (n.nodeType !== 1) continue; // 注释等
        var tag = n.localName, el;
        if (DROP[tag] || n.namespaceURI !== "http://www.w3.org/1999/xhtml") continue;
        if (tag === "img") { image(n, out, inLink); continue; }
        if (tag === "video") { video(n, out, inLink); continue; }
        if (tag === "input") {
          if ((n.getAttribute("type") || "").toLowerCase() !== "checkbox") continue;
          el = doc.createElement("input");
          el.setAttribute("type", "checkbox");
          if (n.hasAttribute("checked")) el.setAttribute("checked", "");
          common(n, el);
          out.appendChild(el);
          continue;
        }
        if (tag === "a") {
          el = doc.createElement("a");
          var href = httpUrl(n.getAttribute("href"));
          if (href) {
            el.setAttribute("href", href);
            el.setAttribute("target", "_blank");
            el.setAttribute("rel", "noopener noreferrer");
          }
          common(n, el);
          walk(n, el, true);
          out.appendChild(el);
          continue;
        }
        if (tag === "font") {
          el = doc.createElement("span");
          common(n, el);
          var st = [el.getAttribute("style") || ""].filter(Boolean);
          var color = styleValue(n.getAttribute("color")), face = styleValue(n.getAttribute("face"));
          var fs = FONT_SIZES[parseInt(n.getAttribute("size"), 10)] || "";
          if (color) st.push("color: " + color);
          if (face) st.push("font-family: " + face);
          if (fs) st.push("font-size: " + fs);
          if (st.length) el.setAttribute("style", st.join("; ").replace(/;\s*;/g, ";"));
          walk(n, el, inLink);
          out.appendChild(el);
          continue;
        }
        if (KEEP[tag] !== 1) { walk(n, out, inLink); continue; }
        el = doc.createElement(tag);
        common(n, el);
        walk(n, el, inLink);
        // <pre> 开头的第一个换行会被解析器吃掉，补一个才能原样往返
        if (tag === "pre" && el.firstChild && el.firstChild.nodeType === 3 && el.firstChild.data.charAt(0) === "\n") {
          el.firstChild.data = "\n" + el.firstChild.data;
        }
        out.appendChild(el);
      }
    }

    walk(src.body, root, false);
    return root.innerHTML;
  }

  function sanitizeHtml(html, opts) {
    var cur = String(html == null ? "" : html);
    if (cur.indexOf("<") < 0 && cur.indexOf("&") < 0) return cur; // 纯文本，没有可解析的东西
    var vault = !!(opts && opts.vault);
    // 剥掉外层标签可能产生浏览器会重排的嵌套；重复到结果稳定为止
    for (var i = 0; i < 5; i++) {
      var next = pass(cur, vault);
      if (next === cur) return cur;
      cur = next;
    }
    // 五轮还不稳定，说明是刻意构造的内容：退回纯文字
    var d = document.implementation.createHTMLDocument("").createElement("div");
    d.textContent = new DOMParser().parseFromString(cur, "text/html").body.textContent;
    return d.innerHTML;
  }

  function sanitizeNotes(notes, opts) {
    if (!Array.isArray(notes)) return [];
    return notes.filter(function (n) {
      return n && typeof n === "object" && !Array.isArray(n);
    }).map(function (n) {
      var out = Object.assign({}, n);
      ["titleHtml", "bodyHtml"].forEach(function (k) {
        if (typeof n[k] === "string") out[k] = sanitizeHtml(n[k], opts);
        else delete out[k];
      });
      return out;
    });
  }

  window.sanitizeHtml = sanitizeHtml;
  window.sanitizeNotes = sanitizeNotes;
  window.sanitizeStyleValue = styleValue;
})();
