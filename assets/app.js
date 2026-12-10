(function(){
  "use strict";
/* airverse · 01-boot.js
 * 启动段：常量、localStorage 键、一次性迁移、共享状态声明。不要在这里写业务逻辑。
 * 本文件不是独立模块：由 scripts/build-app.js 按文件名顺序拼进同一个 IIFE，共享作用域。
 */
  var KEY = "airverse.v1";
  var DRAFT = "airverse.draft";
  var THEME = "airverse.theme";

  // 早期版本把这些存在 nota.* 键下。这里搬一次，老草稿和老笔记不会因为改名丢掉。
  try{
    var LEGACY_KEYS = [
      ["nota.v1", KEY], ["nota.draft", DRAFT], ["nota.theme", THEME],
      ["nota.dlgsize", "airverse.dlgsize"], ["nota.seeded", "airverse.seeded"]
    ];
    for(var _li = 0; _li < LEGACY_KEYS.length; _li++){
      var _old = localStorage.getItem(LEGACY_KEYS[_li][0]);
      if(_old !== null && localStorage.getItem(LEGACY_KEYS[_li][1]) === null){
        localStorage.setItem(LEGACY_KEYS[_li][1], _old);
      }
    }
  }catch(e){}

  var $ = function(s){ return document.querySelector(s); };
  var notes = [];
  var state = { mode:"all", tag:null, q:"", sort:"new" };
  var editing = null;
  var editingStyle = null;

  /* ---------------- storage ---------------- */

/* airverse · 02-data.js
 * 数据段：load / persist / 工具函数 / Markdown 与纯文本互转。存储层改造（A 轨）在这一段。
 * 本文件不是独立模块：由 scripts/build-app.js 按文件名顺序拼进同一个 IIFE，共享作用域。
 */
  function load(){
    function normalizeAll(d){
      var arr = Array.isArray(d) ? d : [];
      arr.forEach(function(n){
        if(!n) return;
        // 老数据 -> 富文本字段
        if(typeof n.titleHtml !== "string" || typeof n.bodyHtml !== "string"){
          var t = typeof n.title === "string" ? n.title : "";
          var b = typeof n.body === "string" ? n.body : String(n.text || "");
          if(typeof n.title !== "string" && typeof n.text === "string"){
            var parts = b.split("\n");
            t = (parts.shift() || "").replace(/^#+\s*/, "");
            b = parts.join("\n").replace(/^\n+/, "");
          }
          n.titleHtml = mdToHtml(t).replace(/\n/g, "<br>");
          n.bodyHtml = mdToHtml(b);
          n.title = stripMd(t);
          n.body = stripMd(b);
          delete n.text;
        }
      });
      return arr;
    }
    if(window.avStore){
      return window.avStore.get().then(function(d){
        notes = normalizeAll(d);
      }).catch(function(){ notes = []; });
    }
    try{
      var raw = localStorage.getItem(KEY);
      notes = normalizeAll(raw ? JSON.parse(raw) : []);
      if(!Array.isArray(notes)) notes = [];
    }catch(e){ notes = []; }
    return Promise.resolve();
  }
  function persist(){
    if(window.avStore){
      return window.avStore.set(notes.slice()).then(function(ok){
        if(ok === false) toast("保存失败：笔记库被锁定或磁盘不可写，请先导出备份");
        return ok;
      }).catch(function(){ toast("保存失败"); return false; });
    }
    try{ localStorage.setItem(KEY, JSON.stringify(notes)); }
    catch(e){ toast("保存失败：浏览器存储已满"); return Promise.resolve(false); }
    return Promise.resolve(true);
  }
  function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2,7); }

  /* ---------------- helpers ---------------- */
  function esc(s){
    return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  }
  function dayKey(ts){
    var d = new Date(ts);
    return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0");
  }
  function todayKey(){ return dayKey(Date.now()); }
  function fmtTime(ts){
    var d = new Date(ts), now = new Date();
    var sameDay = dayKey(ts) === dayKey(now);
    var hm = String(d.getHours()).padStart(2,"0") + ":" + String(d.getMinutes()).padStart(2,"0");
    if(sameDay) return "今天 " + hm;
    var y = new Date(now.getTime() - 86400000);
    if(dayKey(ts) === dayKey(y.getTime())) return "昨天 " + hm;
    return (d.getMonth()+1) + "月" + d.getDate() + "日 " + hm;
  }
  function tagsOf(n){
    if(typeof n === "string") n = { text: n, tags: [] };
    var out = [], seen = {};
    function push(t){
      t = String(t || "").replace(/^#+/, "").replace(/\/+$/, "").trim();
      if(t && !seen[t]){ seen[t] = 1; out.push(t); }
    }
    (n.tags || []).forEach(push);
    // 剥掉标签、媒体、旧样式标记，避免 #hex / #w= 被当成标签
    var text = String((n.title || "") + "\n" + (n.body || ""))
      .replace(/<[^>]*>/g, " ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\{(?:c|f|w):[^}]*\}|\{\/(?:c|f|w|i)\}|\{i\}/g, " ");
    var re = /#([\p{L}\p{N}_\-\/]+)/gu, m;
    while((m = re.exec(text))){ push(m[1]); }
    return out;
  }
  function titleOf(text){
    var first = text.split("\n").find(function(l){ return l.trim().length; }) || "";
    return first.replace(/^#+\s*/,"").replace(/[*`>\[\]]/g,"").slice(0,42);
  }
  function titleKey(s){
    return String(s)
      .replace(/^#+\s*/,"")
      .replace(/[*`>\[\]]/g,"")
      .replace(/[。！？!?，,、；;：:.\s]+$/,"")
      .trim()
      .toLowerCase();
  }

  /* ---------------- markdown（仅用于：把老数据/快速输入的纯文本转成富文本） ---------------- */
  function mediaTag(url, alt){
    var u = String(url);
    var src = u.split("#")[0];
    if(/\.(mp4|webm|ogv|ogg|mov|m4v|mkv)$/i.test(src) || /^data:video\//i.test(src)){
      return '<video controls preload="metadata" src="' + src + '" style="width:60%"></video>';
    }
    return '<img alt="' + (alt || "") + '" src="' + src + '" style="width:60%">';
  }

  function inline(s){
    s = esc(s);
    s = s.replace(/`([^`]+)`/g, function(_,c){ return "<code>" + c + "</code>"; });
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, function(_, alt, url){ return mediaTag(url, alt); });
    s = s.replace(/\[\[([^\]]+)\]\]/g, function(_,t){
      return '<a class="wl" data-title="' + t.replace(/"/g,"&quot;") + '">' + t + "</a>";
    });
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    s = s.replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
    s = s.replace(/#([\p{L}\p{N}_\-\/]+)/gu, function(_,t){
      return '<span class="tag" data-tag="' + t + '">#' + t + "</span>";
    });
    return s;
  }

  // 纯文本 -> 富文本 HTML（老数据迁移 / 快速输入）
  function mdToHtml(text){
    var t = String(text || "");
    // 兼容旧的局部样式标记
    t = t.replace(/\{c:(#[0-9a-fA-F]{3,8})\}/g, '<span style="color:$1">')
         .replace(/\{f:([^}]+)\}/g, '<span style="font-family:$1">')
         .replace(/\{w:(\d{3})\}/g, '<span style="font-weight:$1">')
         .replace(/\{i\}/g, '<span style="font-style:italic">')
         .replace(/\{\/(?:c|f|w|i)\}/g, "</span>");
    return renderMd(t, 0);
  }

  function stripMd(text){
    var d = document.createElement("div");
    d.innerHTML = mdToHtml(text);
    d.querySelectorAll("br").forEach(function(b){
      b.parentNode.replaceChild(document.createTextNode("\n"), b);
    });
    ["P","DIV","LI","H1","H2","H3","H4","BLOCKQUOTE"].forEach(function(tag){
      d.querySelectorAll(tag).forEach(function(el){
        el.appendChild(document.createTextNode("\n"));
      });
    });
    return (d.textContent || "").replace(/\n{3,}/g, "\n\n").replace(/[ \t]+\n/g, "\n").replace(/\s+$/, "");
  }

  function splitTitle(text){
    var i = text.indexOf("\n");
    if(i < 0){ return { title: text.replace(/^#+\s*/,"").trim(), body: "" }; }
    return {
      title: text.slice(0, i).replace(/^#+\s*/,"").trim(),
      body: text.slice(i + 1)
    };
  }

  /* ---------------- per-note style ---------------- */

/* airverse · 03-view.js
 * 视图段：样式解析、列表渲染、侧栏、标签、搜索、toast。列表与排序改造（D 轨）在这一段。
 * 本文件不是独立模块：由 scripts/build-app.js 按文件名顺序拼进同一个 IIFE，共享作用域。
 */
  var PALETTE = ["", "#8b93a1", "#5b8def", "#4caf7d", "#e8934a", "#e5645f", "#9a7bea"];

  function styleOf(n){
    var s = (n && n.style) || {};
    return {
      tAlign: s.tAlign || "center",
      tFont: s.tFont || "",
      tColor: s.tColor || "",
      tWeight: s.tWeight || "700",
      tItalic: !!s.tItalic,
      bFont: s.bFont || "",
      bColor: s.bColor || "",
      bWeight: s.bWeight || "400",
      bItalic: !!s.bItalic
    };
  }

  function styleAttr(st, part){
    var out = "";
    if(part === "title"){
      out += "text-align:" + st.tAlign + ";";
      if(st.tFont) out += "font-family:" + st.tFont + ";";
      if(st.tColor) out += "color:" + st.tColor + ";";
      out += "font-weight:" + st.tWeight + ";";
      if(st.tItalic) out += "font-style:italic;";
    }else{
      if(st.bFont) out += "font-family:" + st.bFont + ";";
      if(st.bColor) out += "color:" + st.bColor + ";";
      out += "font-weight:" + st.bWeight + ";";
      if(st.bItalic) out += "font-style:italic;";
    }
    return out;
  }

  function mountSwatches(box, current, onPick){
    box.innerHTML = "";
    PALETTE.forEach(function(c){
      var i = document.createElement("i");
      i.style.background = c || "linear-gradient(135deg,var(--text) 0 42%,transparent 42% 58%,var(--text) 58% 100%)";
      if((current || "") === c) i.className = "sel";
      i.title = c || "默认";
      i.addEventListener("click", function(){ onPick(c); });
      box.appendChild(i);
    });
  }

  function renderMd(text, offset){
    offset = offset || 0;
    var lines = text.split("\n"), out = [], i = 0;
    var listType = null;
    function closeList(){ if(listType){ out.push("</" + listType + ">"); listType = null; } }
    while(i < lines.length){
      var line = lines[i];

      // fenced code
      if(/^```/.test(line)){
        closeList();
        var buf = [];
        i++;
        while(i < lines.length && !/^```/.test(lines[i])){ buf.push(lines[i]); i++; }
        i++;
        out.push("<pre><code>" + esc(buf.join("\n")) + "</code></pre>");
        continue;
      }
      // checkbox
      var chk = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/);
      if(chk){
        closeList();
        var done = chk[1].toLowerCase() === "x";
        out.push('<div class="chk' + (done ? " done" : "") + '" data-line="' + (i + offset) + '">' +
          '<input type="checkbox" ' + (done ? "checked" : "") + ' data-line="' + (i + offset) + '">' +
          "<span>" + inline(chk[2]) + "</span></div>");
        i++; continue;
      }
      // heading
      var h = line.match(/^(#{1,4})\s+(.*)$/);
      if(h){
        closeList();
        var lv = Math.min(h[1].length, 3);
        out.push("<h" + lv + ">" + inline(h[2]) + "</h" + lv + ">");
        i++; continue;
      }
      // quote
      if(/^>\s?/.test(line)){
        closeList();
        var qb = [];
        while(i < lines.length && /^>\s?/.test(lines[i])){ qb.push(lines[i].replace(/^>\s?/,"")); i++; }
        out.push("<blockquote>" + qb.map(inline).join("<br>") + "</blockquote>");
        continue;
      }
      // hr
      if(/^\s*(---|\*\*\*)\s*$/.test(line)){ closeList(); out.push("<hr>"); i++; continue; }
      // ordered list
      var ol = line.match(/^\s*(\d+)\.\s+(.*)$/);
      if(ol){
        if(listType !== "ol"){ closeList(); out.push("<ol>"); listType = "ol"; }
        out.push("<li>" + inline(ol[2]) + "</li>"); i++; continue;
      }
      // bullet list
      var ul = line.match(/^\s*[-*]\s+(.*)$/);
      if(ul){
        if(listType !== "ul"){ closeList(); out.push("<ul>"); listType = "ul"; }
        out.push("<li>" + inline(ul[1]) + "</li>"); i++; continue;
      }
      // blank
      if(!line.trim()){ closeList(); i++; continue; }
      // paragraph
      closeList();
      var pb = [line];
      i++;
      while(i < lines.length && lines[i].trim() &&
            !/^\s*([-*]\s|\d+\.\s|#{1,4}\s|>\s?|```)/.test(lines[i])){
        pb.push(lines[i]); i++;
      }
      out.push("<p>" + pb.map(inline).join("<br>") + "</p>");
    }
    closeList();
    return out.join("");
  }

  /* ---------------- filtering ---------------- */
  function matches(n){
    if(state.tag){
      var okTag = tagsOf(n).some(function(t){
        return t === state.tag || t.indexOf(state.tag + "/") === 0;
      });
      if(!okTag) return false;
    }
    if(state.mode === "star" && !n.star) return false;
    if(state.mode === "today" && dayKey(n.created) !== todayKey()) return false;
    if(state.mode === "week" && n.created < Date.now() - 7*86400000) return false;
    if(state.q){
      var hay = ((n.title || "") + " " + (n.body || "") + " " + tagsOf(n).join(" ")).toLowerCase();
      if(hay.indexOf(state.q.toLowerCase()) === -1) return false;
    }
    return true;
  }
  function visible(){
    var arr = notes.filter(matches);
    arr.sort(function(a,b){
      if(!!b.pinned - !!a.pinned) return (b.pinned?1:0) - (a.pinned?1:0);
      return state.sort === "new" ? b.created - a.created : a.created - b.created;
    });
    return arr;
  }

  function highlight(html, q){
    if(!q) return html;
    try{
      var re = new RegExp("(" + q.replace(/[.*+?^${}()|[\]\\]/g,"\\$&") + ")", "gi");
      return html.replace(/(>)([^<]+)(<)/g, function(m,a,txt,b){
        return a + txt.replace(re, "<mark>$1</mark>") + b;
      });
    }catch(e){ return html; }
  }

  /* ---------------- render ---------------- */
  function render(){
    var list = visible();
    var feed = $("#feed");

    if(!list.length){
      feed.innerHTML = '<div class="blank">' +
        (notes.length ? "没有匹配的笔记。<br>换个关键词或标签试试。" :
         "<b>还没有笔记。</b><br>在上面写一句，Ctrl + Enter 就存下来了。") + "</div>";
    }else{
      var html = list.map(function(n){
        var st = styleOf(n);
        var head = (n.titleHtml || "").trim() ? '<div class="card-title" style="' + styleAttr(st,"title") + '">' + n.titleHtml + "</div>" : "";
        var body = (n.bodyHtml || "").trim() ? '<div class="md" style="' + styleAttr(st,"body") + '">' + n.bodyHtml + "</div>" : "";
        if(state.q){ head = highlight(head, state.q); body = highlight(body, state.q); }
        var refs = backrefs(n);
        var tagRow = (n.tags && n.tags.length)
          ? '<div class="card-tags">' +
              n.tags.map(function(t){ return "<span>#" + esc(t) + "</span>"; }).join("") + "</div>"
          : "";
        return '<article class="card' + (n.pinned ? " pinned" : "") + '" data-id="' + n.id + '">' +
          head + body +
          tagRow +
          (refs.length ? '<div class="backref">↩ 被引用：' + refs.map(function(t){
            return '<a class="wl" data-title="' + esc(t) + '">' + esc(t) + "</a>";
          }).join("、") + "</div>" : "") +
          '<div class="meta">' +
            '<span title="' + new Date(n.created).toLocaleString() + '">' + fmtTime(n.created) + "</span>" +
            '<span style="color:var(--line)">·</span>' +
            "<span>" + ((n.title || "").length + (n.body || "").length) + " 字</span>" +
            '<span class="sp"></span>' +
            '<button data-act="star" class="' + (n.star ? "starred" : "") + '">' + (n.star ? "★" : "☆") + "</button>" +
            '<button data-act="pin">' + (n.pinned ? "📌 已置顶" : "📌 置顶") + "</button>" +
            '<button data-act="copy">复制</button>' +
            '<button data-act="export">导出</button>' +
            '<button data-act="edit">编辑</button>' +
            '<button data-act="del">删除</button>' +
          "</div></article>";
      }).join("");
      feed.innerHTML = html;
    }

    $("#feedInfo").textContent = infoText(list.length);
    renderSidebar();
  }

  function infoText(count){
    if(state.tag) return "#" + state.tag + " · " + count + " 条";
    var m = { all:"全部笔记", star:"收藏", today:"今天", week:"近七天" };
    var base = m[state.mode] || "全部笔记";
    if(state.q) base += ' · 搜索「' + state.q + "」";
    return base + " · " + count + " 条";
  }

  function backrefs(n){
    var key = titleKey(n.title || "");
    if(key.length < 2) return [];
    var head = key.slice(0, 10);
    var re = /\[\[([^\]]+)\]\]/g;
    var hits = [];
    notes.forEach(function(o){
      if(o.id === n.id) return;
      var m, found = false;
      var src = (o.title || "") + "\n" + (o.body || "");
      re.lastIndex = 0;
      while((m = re.exec(src))){
        var tk = titleKey(m[1]);
        if(!tk) continue;
        if(tk === key || tk.slice(0,10) === head || key.slice(0,10) === tk.slice(0,10)){ found = true; break; }
      }
      if(found) hits.push(o.title || "");
    });
    return hits.slice(0, 4);
  }

  function renderSidebar(){
    var now = Date.now(), t0 = todayKey();
    $("#c-all").textContent = notes.length;
    $("#c-star").textContent = notes.filter(function(n){ return n.star; }).length;
    $("#c-today").textContent = notes.filter(function(n){ return dayKey(n.created) === t0; }).length;
    $("#c-week").textContent = notes.filter(function(n){ return n.created > now - 7*86400000; }).length;

    // tag tree（含父级节点）
    var counts = {};
    notes.forEach(function(n){
      var seen = {};
      tagsOf(n).forEach(function(t){
        var parts = t.split("/");
        for(var k = 1; k <= parts.length; k++){
          var path = parts.slice(0, k).join("/");
          if(seen[path]) continue;
          seen[path] = 1;
          counts[path] = (counts[path] || 0) + 1;
        }
      });
    });
    var keys = Object.keys(counts).sort();
    var box = $("#tags");
    var sec = $("#tagsSec");
    if(!keys.length){
      box.innerHTML = "";
      if(sec) sec.style.display = "none";
    }else{
      if(sec) sec.style.display = "";
      box.innerHTML = keys.map(function(t){
        var depth = (t.match(/\//g) || []).length;
        var name = t.split("/").pop();
        return '<button data-tag="' + esc(t) + '" class="' + (state.tag === t ? "on" : "") + '"' +
          ' style="padding-left:' + (10 + depth*12) + 'px">' +
          '<span class="t">' + (depth ? "└ " : "") + esc(name) + "</span>" +
          '<span style="color:var(--dim);font-size:11.5px">' + counts[t] + "</span></button>";
      }).join("");
    }

    // heatmap: last 18 weeks
    var days = 18 * 7;
    var byDay = {};
    notes.forEach(function(n){ var k = dayKey(n.created); byDay[k] = (byDay[k]||0)+1; });
    var cells = [];
    var today = new Date(); today.setHours(0,0,0,0);
    var start = new Date(today.getTime() - (days-1)*86400000);
    for(var i=0;i<days;i++){
      var d = new Date(start.getTime() + i*86400000);
      var k = dayKey(d.getTime());
      var c = byDay[k] || 0;
      var lv = c === 0 ? 0 : c === 1 ? 1 : c <= 3 ? 2 : c <= 6 ? 3 : 4;
      cells.push('<i data-l="' + lv + '" title="' + k + " · " + c + ' 条"></i>');
    }
    $("#heat").innerHTML = cells.join("");
    $("#f-total").textContent = notes.length;
    $("#f-today").textContent = notes.filter(function(n){ return dayKey(n.created) === t0; }).length;
  }

  /* ---------------- actions ---------------- */
  function toast(msg){
    var t = $("#toast");
    t.textContent = msg; t.classList.add("on");
    clearTimeout(t._h);
    t._h = setTimeout(function(){ t.classList.remove("on"); }, 1800);
  }

  function addNote(title, body, tags){
    title = String(title || "").replace(/\s+$/, "");
    body = String(body || "").replace(/^\n+/, "");
    if(!title.trim() && !body.trim()){ return false; }
    notes.push({
      id:uid(),
      titleHtml: title ? mdToHtml(title).replace(/\n/g, "<br>") : "",
      bodyHtml: body ? mdToHtml(body) : "",
      title: stripMd(title),
      body: stripMd(body),
      created:Date.now(), updated:Date.now(),
      star:false, pinned:false, tags:(tags || []).slice()
    });
    persist();
    return true;
  }

  /* ---------------- 标签行 ---------------- */
  var draftTags = [];
  var editTags = [];

  function renderChips(box, list, onRemove){
    box.innerHTML = "";
    list.forEach(function(t, i){
      var chip = document.createElement("span");
      chip.className = "chip";
      var b = document.createElement("b");
      b.textContent = "#" + t;
      var x = document.createElement("i");
      x.textContent = "×";
      x.addEventListener("click", function(){ onRemove(i); });
      chip.appendChild(b); chip.appendChild(x);
      box.appendChild(chip);
    });
  }

  function bindTagInput(input, list, onChange){
    function commit(){
      var v = input.value.replace(/^#+/, "").replace(/[,，\s]/g, "").trim();
      input.value = "";
      if(!v) return;
      if(list.indexOf(v) === -1){ list.push(v); onChange(); }
    }
    input.addEventListener("keydown", function(e){
      if(e.key === "Enter" || e.key === "," || e.key === "，" || e.key === " "){
        e.preventDefault(); commit();
      }else if(e.key === "Backspace" && !input.value && list.length){
        list.pop(); onChange();
      }
    });
    input.addEventListener("blur", commit);
  }

  function paintDraftTags(){
    renderChips($("#draftChips"), draftTags, function(i){
      draftTags.splice(i, 1); paintDraftTags(); saveDraftCache();
    });
  }
  function paintEditTags(){
    renderChips($("#editChips"), editTags, function(i){
      editTags.splice(i, 1); paintEditTags();
    });
  }

  function find(id){
    for(var i=0;i<notes.length;i++){ if(notes[i].id === id) return i; }
    return -1;
  }


/* airverse · 04-editor.js
 * 编辑器段：弹窗、富文本样式、媒体插入与粘贴、对话框尺寸。编辑器改动（D 轨）在这一段。
 * 本文件不是独立模块：由 scripts/build-app.js 按文件名顺序拼进同一个 IIFE，共享作用域。
 */
  function openEditor(id){
    lastSel = null;
    var i = find(id);
    if(i < 0) return;
    editing = id;
    editingStyle = styleOf(notes[i]);
    $("#editTitle").innerHTML = notes[i].titleHtml || "";
    $("#editArea").innerHTML = notes[i].bodyHtml || "";
    autoGrowTitle();
    paintMediaStrip();
    $("#editInfo").textContent = "创建于 " + new Date(notes[i].created).toLocaleString();
    syncFontSelect($("#tFont"), editingStyle.tFont, editingStyle.tItalic);
    syncFontSelect($("#bFont"), editingStyle.bFont, editingStyle.bItalic);
    $("#tWeight").value = editingStyle.tWeight;
    $("#bWeight").value = editingStyle.bWeight;
    editTags.length = 0;
    (notes[i].tags || []).forEach(function(t){ editTags.push(t); });
    paintEditTags();
    syncAlignBtn();
    paintTitleColors();
    paintBodyColors();
    applyEditorStyle();
    applySavedDlgSize();
    $("#mask").classList.add("on");
    setTimeout(function(){ autoGrowTitle(); $("#editArea").focus(); }, 30);
  }

  function syncAlignBtn(){
    var b = $("#alignBtn");
    var centered = editingStyle && editingStyle.tAlign === "center";
    b.textContent = centered ? "居中" : "居左";
    b.classList.toggle("on", !!centered);
  }

  /* ---------- 富文本：有选区 = 只改选中；没选区 = 改整篇 ---------- */
  var lastSel = null;
  function captureEditorSelection(){
    try{
      var s = window.getSelection();
      if(!s || s.rangeCount === 0) return;
      var r = s.getRangeAt(0);
      if(s.isCollapsed){ lastSel = null; return; }
      var body = $("#editArea"), title = $("#editTitle");
      if(!body || !title) return;
      var node = r.commonAncestorContainer;
      if(body.contains(node)) lastSel = { host: body, range: r.cloneRange() };
      else if(title.contains(node)) lastSel = { host: title, range: r.cloneRange() };
    }catch(e){}
  }
  document.addEventListener("selectionchange", captureEditorSelection);

  // 点工具栏不要把编辑区选区弄丢（select 除外，否则下拉打不开）
  document.addEventListener("mousedown", function(e){
    if(!e.target || !e.target.closest) return;
    if(e.target.closest(".fmtbar") && !e.target.closest("select")) e.preventDefault();
  });

  function selHost(){
    var s = window.getSelection();
    var body = $("#editArea"), title = $("#editTitle");
    if(s && s.rangeCount > 0 && !s.isCollapsed){
      var node = s.getRangeAt(0).commonAncestorContainer;
      if(body && body.contains(node)) return { host: body, sel: s, range: s.getRangeAt(0) };
      if(title && title.contains(node)) return { host: title, sel: s, range: s.getRangeAt(0) };
    }
    if(lastSel && lastSel.range && !lastSel.range.collapsed && lastSel.host &&
       lastSel.host.contains(lastSel.range.startContainer) &&
       lastSel.host.contains(lastSel.range.endContainer)){
      try{
        s.removeAllRanges();
        s.addRange(lastSel.range);
      }catch(e){}
      return { host: lastSel.host, sel: s, range: lastSel.range.cloneRange() };
    }
    return null;
  }

  function wrapRange(ctx, styleProp, value){
    var span = document.createElement("span");
    span.style[styleProp] = value;
    try {
      ctx.range.surroundContents(span);
    } catch(e) {
      var frag = ctx.range.extractContents();
      span.appendChild(frag);
      ctx.range.insertNode(span);
    }
    var nr = document.createRange();
    nr.selectNodeContents(span);
    ctx.sel.removeAllRanges();
    ctx.sel.addRange(nr);
    lastSel = null;
    return span;
  }

  function applyColorTo(role, c){
    var ctx = selHost();
    if(ctx){
      wrapRange(ctx, "color", c);
      toast("只改选中部分");
      return;
    }
    if(role === "title"){ editingStyle.tColor = c; paintTitleColors(); }
    else { editingStyle.bColor = c; paintBodyColors(); }
    applyEditorStyle();
    toast("未选中文字 → 已应用于整篇" + (role === "title" ? "标题" : "正文"));
  }

  function applyFontTo(role, v){
    var ctx = selHost();
    if(ctx){
      if(v.font) wrapRange(ctx, "fontFamily", v.font);
      if(v.italic){
        var ctx2 = selHost();
        if(ctx2) wrapRange(ctx2, "fontStyle", "italic");
      }
      if(!v.font && !v.italic){ toast("默认字体，无需设置"); return; }
      toast("只改选中部分");
      return;
    }
    if(role === "title"){ editingStyle.tFont = v.font; editingStyle.tItalic = v.italic; }
    else { editingStyle.bFont = v.font; editingStyle.bItalic = v.italic; }
    applyEditorStyle();
    toast("未选中文字 → 已应用于整篇" + (role === "title" ? "标题" : "正文"));
  }

  function applyWeightTo(role, w){
    var ctx = selHost();
    if(ctx){
      wrapRange(ctx, "fontWeight", w);
      toast("只改选中部分");
      return;
    }
    if(role === "title") editingStyle.tWeight = w; else editingStyle.bWeight = w;
    applyEditorStyle();
    toast("未选中文字 → 已应用于整篇" + (role === "title" ? "标题" : "正文"));
  }

  function paintTitleColors(){
    mountSwatches($("#tColors"), editingStyle.tColor, function(c){
      applyColorTo("title", c);
    });
  }
  function paintBodyColors(){
    mountSwatches($("#bColors"), editingStyle.bColor, function(c){
      applyColorTo("body", c);
    });
  }

  function syncFontSelect(sel, font, italic){
    var f = font || "", it = !!italic;
    for(var i = 0; i < sel.options.length; i++){
      var o = sel.options[i];
      if((o.getAttribute("data-font") || "") === f && (o.getAttribute("data-italic") === "1") === it){
        sel.selectedIndex = i; return;
      }
    }
    sel.selectedIndex = 0;
  }

  function readFontSelect(sel){
    var o = sel.options[sel.selectedIndex] || sel.options[0];
    return {
      font: o.getAttribute("data-font") || "",
      italic: o.getAttribute("data-italic") === "1"
    };
  }

  function applyEditorStyle(){
    if(!editingStyle) return;
    var ti = $("#editTitle"), ta = $("#editArea");
    ti.style.textAlign = editingStyle.tAlign;
    ti.style.fontFamily = editingStyle.tFont || "";
    ti.style.color = editingStyle.tColor || "";
    ti.style.fontWeight = editingStyle.tWeight;
    ti.style.fontStyle = editingStyle.tItalic ? "italic" : "normal";
    ta.style.fontFamily = editingStyle.bFont || "";
    ta.style.color = editingStyle.bColor || "";
    ta.style.fontWeight = editingStyle.bWeight;
    ta.style.fontStyle = editingStyle.bItalic ? "italic" : "normal";
  }

  $("#alignBtn").addEventListener("click", function(){
    if(!editingStyle) return;
    editingStyle.tAlign = editingStyle.tAlign === "center" ? "left" : "center";
    syncAlignBtn(); applyEditorStyle();
  });
  $("#tFont").addEventListener("change", function(){
    if(!editingStyle) return;
    applyFontTo("title", readFontSelect(this));
  });
  $("#bFont").addEventListener("change", function(){
    if(!editingStyle) return;
    applyFontTo("body", readFontSelect(this));
  });
  $("#tWeight").addEventListener("change", function(){
    if(!editingStyle) return;
    applyWeightTo("title", this.value);
  });
  $("#bWeight").addEventListener("change", function(){
    if(!editingStyle) return;
    applyWeightTo("body", this.value);
  });

  function closeEditor(){ lastSel = null; editing = null; editingStyle = null; $("#mask").classList.remove("on"); }

  // 只保留安全标签与样式属性
  var ALLOWED_TAGS = /^(DIV|BR|P|SPAN|B|STRONG|I|EM|U|S|STRIKE|CODE|PRE|BLOCKQUOTE|UL|OL|LI|IMG|VIDEO|SOURCE|INPUT|A|H1|H2|H3|H4|HR|FONT)$/;
  var ALLOWED_ATTR = /^(style|src|alt|href|controls|width|height|class|data-title|type|checked|data-line|data-tag|rel|target)$/;
  function cleanHtml(el){
    var clone = el.cloneNode(true);
    var walk = document.createTreeWalker(clone, NodeFilter.SHOW_ELEMENT, null);
    var bad = [];
    while(walk.nextNode()){
      var n = walk.currentNode;
      if(!ALLOWED_TAGS.test(n.tagName)){ bad.push(n); continue; }
      if(n.tagName === "INPUT"){
        if(n.checked) n.setAttribute("checked", ""); else n.removeAttribute("checked");
      }
      for(var i = n.attributes.length - 1; i >= 0; i--){
        var a = n.attributes[i];
        if(!ALLOWED_ATTR.test(a.name)) n.removeAttribute(a.name);
        if(a.name === "style" && /expression|url\s*\(/i.test(a.value)) n.removeAttribute("style");
        if(a.name === "src" || a.name === "href"){
          var probe = String(a.value).replace(/[\u0000-\u0020]+/g, "");
          if(/^(javascript|vbscript|file|data:text\/html)/i.test(probe)) n.removeAttribute(a.name);
        }
      }
    }
    bad.forEach(function(n){
      while(n.firstChild) n.parentNode.insertBefore(n.firstChild, n);
      n.parentNode.removeChild(n);
    });
    return clone.innerHTML.replace(/(<br>\s*)+$/i, "").trim();
  }

  function autoGrowTitle(){
    var el = $("#editTitle");
    if(!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
  }

  /* ---------------- events ---------------- */
  document.addEventListener("click", function(e){
    var el = e.target.closest ? e.target.closest("[data-act],[data-tag],[data-mode],[data-sort],.wl") : null;
    if(!el) return;

    if(el.classList.contains("wl")){
      e.preventDefault();
      var t = el.getAttribute("data-title") || "";
      $("#q").value = t; state.q = t; state.tag = null;
      document.querySelectorAll("[data-mode]").forEach(function(b){ b.classList.remove("on"); });
      render();
      return;
    }
    if(el.hasAttribute("data-tag")){
      var tg = el.getAttribute("data-tag");
      state.tag = (state.tag === tg) ? null : tg;
      render(); return;
    }
    if(el.hasAttribute("data-mode")){
      state.mode = el.getAttribute("data-mode"); state.tag = null;
      document.querySelectorAll("[data-mode]").forEach(function(b){
        b.classList.toggle("on", b.getAttribute("data-mode") === state.mode);
      });
      render(); return;
    }
    if(el.hasAttribute("data-sort")){
      state.sort = el.getAttribute("data-sort");
      document.querySelectorAll("[data-sort]").forEach(function(b){
        b.classList.toggle("on", b.getAttribute("data-sort") === state.sort);
      });
      render(); return;
    }

    var card = el.closest(".card");
    if(!card) return;
    var id = card.getAttribute("data-id");
    var i = find(id);
    if(i < 0) return;
    var act = el.getAttribute("data-act");

    if(act === "star"){ notes[i].star = !notes[i].star; persist(); render(); }
    else if(act === "pin"){ notes[i].pinned = !notes[i].pinned; persist(); render(); }
    else if(act === "edit"){ openEditor(id); }
    else if(act === "export"){ exportNote(notes[i]); }
    else if(act === "del"){
      if(confirm("删除这条笔记？")){ notes.splice(i,1); persist(); render(); toast("已删除"); }
    }
    else if(act === "copy"){
      var txt = ((notes[i].title || "") + (notes[i].body ? "\n\n" + notes[i].body : "")).trim();
      if(navigator.clipboard && navigator.clipboard.writeText){
        navigator.clipboard.writeText(txt).then(function(){ toast("已复制"); },
          function(){ fallbackCopy(txt); });
      }else{ fallbackCopy(txt); }
    }
  });

  function fallbackCopy(txt){
    var ta = document.createElement("textarea");
    ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try{ document.execCommand("copy"); toast("已复制"); }catch(e){ toast("复制失败"); }
    document.body.removeChild(ta);
  }

  // checkbox toggle
  document.addEventListener("change", function(e){
    if(e.target.matches('.md .chk input[type=checkbox]')){
      var card = e.target.closest(".card");
      if(!card) return;
      var i = find(card.getAttribute("data-id"));
      if(i < 0) return;
      var ln = parseInt(e.target.getAttribute("data-line"), 10);
      var lines = String(notes[i].body || "").split("\n");
      if(lines[ln] !== undefined){
        lines[ln] = e.target.checked
          ? lines[ln].replace(/\[( |)\]/, "[x]")
          : lines[ln].replace(/\[(x|X)\]/, "[ ]");
        notes[i].body = lines.join("\n");
        try{
          var tmp = document.createElement("div");
          tmp.innerHTML = notes[i].bodyHtml || "";
          var boxes = tmp.querySelectorAll("input[type=checkbox]");
          for(var k = 0; k < boxes.length; k++){
            if(parseInt(boxes[k].getAttribute("data-line"), 10) === ln){
              if(e.target.checked) boxes[k].setAttribute("checked", "");
              else boxes[k].removeAttribute("checked");
            }
          }
          notes[i].bodyHtml = tmp.innerHTML;
        }catch(err){}
        persist(); render();
      }
    }
  });

  // save composer
  function saveDraftCache(){
    try{
      localStorage.setItem(DRAFT, JSON.stringify({
        t: $("#draftTitle").value, b: $("#draft").value, g: draftTags
      }));
    }catch(e){}
  }

  function saveDraft(){
    var title = $("#draftTitle").value.replace(/\s+$/, "");
    var body = $("#draft").value.replace(/^\n+/, "");
    if(!title.trim() && !body.trim()){ toast("先写点什么"); return; }
    addNote(title, body, draftTags);
    $("#draftTitle").value = "";
    $("#draft").value = "";
    $("#draftTagInput").value = "";
    draftTags.length = 0;
    paintDraftTags();
    try{ localStorage.removeItem(DRAFT); }catch(e){}
    state.mode = "all"; state.tag = null;
    document.querySelectorAll("[data-mode]").forEach(function(b){
      b.classList.toggle("on", b.getAttribute("data-mode") === "all");
    });
    render();
    autoGrow();
    toast("已记下");
    $("#draftTitle").focus();
  }

  $("#saveBtn").addEventListener("click", saveDraft);
  $("#clearBtn").addEventListener("click", function(){
    $("#draftTitle").value = "";
    $("#draft").value = "";
    $("#draftTagInput").value = "";
    draftTags.length = 0;
    paintDraftTags();
    try{ localStorage.removeItem(DRAFT); }catch(e){}
    autoGrow(); autoGrowDraftTitle(); $("#draftTitle").focus();
  });
  $("#draftTitle").addEventListener("input", function(){
    autoGrowDraftTitle();
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraftCache, 500);
  });

  function autoGrowDraftTitle(){
    var el = $("#draftTitle");
    if(!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 220) + "px";
  }

  var draftTimer = null;
  function autoGrow(){
    var el = $("#draft");
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, window.innerHeight*0.44) + "px";
  }
  $("#draft").addEventListener("input", function(){
    autoGrow();
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraftCache, 500);
  });
  $("#draftTitle").addEventListener("input", function(){
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraftCache, 500);
  });
  bindTagInput($("#draftTagInput"), draftTags, function(){
    paintDraftTags(); saveDraftCache();
  });

  $("#q").addEventListener("input", function(){
    state.q = this.value.trim(); render();
  });

  document.addEventListener("keydown", function(e){
    if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k"){
      e.preventDefault(); $("#q").focus(); $("#q").select();
    }
    if((e.ctrlKey || e.metaKey) && e.key === "Enter"){
      if($("#mask").classList.contains("on")){ $("#okBtn").click(); }
      else { saveDraft(); }
      e.preventDefault();
    }
    if(e.key === "Escape"){
      if($("#mask").classList.contains("on")) closeEditor();
      if($("#menuMask").classList.contains("on")) $("#menuMask").classList.remove("on");
    }
  });

  // editor modal
  $("#okBtn").addEventListener("click", function(){
    var i = find(editing);
    if(i < 0){ closeEditor(); return; }
    var tEl = $("#editTitle"), bEl = $("#editArea");
    var tHtml = cleanHtml(tEl), bHtml = cleanHtml(bEl);
    var tText = (tEl.innerText || "").replace(/\s+$/, "");
    var bText = bEl.innerText || "";
    if(!tText.trim() && !bText.trim()){ toast("内容不能为空"); return; }
    notes[i].titleHtml = tHtml; notes[i].bodyHtml = bHtml;
    notes[i].title = tText; notes[i].body = bText;
    notes[i].updated = Date.now();
    notes[i].tags = editTags.slice();
    if(editingStyle) notes[i].style = Object.assign({}, editingStyle);
    persist(); closeEditor(); render(); toast("已保存");
  });
  $("#delBtn").addEventListener("click", function(){
    var i = find(editing);
    if(i >= 0 && confirm("删除这条笔记？")){
      notes.splice(i,1); persist(); closeEditor(); render(); toast("已删除");
    }
  });
  $("#cancelBtn").addEventListener("click", closeEditor);
  $("#editTitle").addEventListener("input", autoGrowTitle);
  bindTagInput($("#editTagInput"), editTags, paintEditTags);

  /* ---------------- 正文插入图片 / 视频（富文本，直接内嵌） ---------------- */
  function makeMediaNode(url, isVideo){
    var el;
    if(isVideo){
      el = document.createElement("video");
      el.controls = true;
      el.preload = "metadata";
      el.src = url;
      el.addEventListener("error", function(){
        toast("这个视频格式放不了，建议转成 mp4（H.264）再插");
      });
    }else{
      el = document.createElement("img");
      el.src = url;
    }
    el.style.width = "60%";
    return el;
  }

  function insertNodeAtCaret(node){
    var host = $("#editArea");
    host.focus();
    var sel = window.getSelection();
    var r = (sel && sel.rangeCount && host.contains(sel.anchorNode)) ? sel.getRangeAt(0) : null;
    if(r){
      r.deleteContents();
      r.insertNode(node);
      var br = document.createElement("br");
      node.parentNode.insertBefore(br, node.nextSibling);
      var nr = document.createRange();
      nr.setStartAfter(br);
      nr.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nr);
    }else{
      host.appendChild(node);
      host.appendChild(document.createElement("br"));
    }
    paintMediaStrip();
  }

  function addMediaFiles(files){
    var i = 0;
    function next(){
      if(i >= files.length) return;
      var f = files[i++];
      if(f && f.size > 200 * 1024 * 1024){ toast("文件超过 200MB，请先压缩或转码"); next(); return; }
      var isVideo = /^video\//.test(f.type) || /\.(mp4|webm|ogv|ogg|mov|m4v|mkv)$/i.test(f.name);
      var reader = new FileReader();
      reader.onload = function(){
        if(window.avStore && window.avStore.saveMedia){
          window.avStore.saveMedia(f.name, new Uint8Array(reader.result)).then(function(r){
            if(r && r.ok){ insertNodeAtCaret(makeMediaNode(r.url, isVideo)); }
            else { toast("插入失败：" + ((r && r.error) || "未知错误")); }
            next();
          }).catch(function(){ toast("插入失败"); next(); });
        }else{
          var b = new Blob([reader.result], { type: f.type });
          var fr = new FileReader();
          fr.onload = function(){
            insertNodeAtCaret(makeMediaNode(fr.result, isVideo));
            next();
          };
          fr.readAsDataURL(b);
        }
      };
      reader.onerror = function(){ toast("读取文件失败：" + f.name); next(); };
      reader.readAsArrayBuffer(f);
    }
    next();
  }

  $("#pickImg").addEventListener("click", function(){
    var inp = $("#mediaFile"); inp.accept = "image/*"; inp.click();
  });
  $("#pickVid").addEventListener("click", function(){
    var inp = $("#mediaFile"); inp.accept = "video/*"; inp.click();
  });
  $("#mediaFile").addEventListener("change", function(){
    var files = Array.prototype.slice.call(this.files || []);
    this.value = "";
    if(files.length) addMediaFiles(files);
  });

  /* 媒体条：列出正文里的图片/视频，可调宽度或删除 */
  function paintMediaStrip(){
    var box = $("#mediaStrip");
    if(!box) return;
    var host = $("#editArea");
    var medias = host ? Array.prototype.slice.call(host.querySelectorAll("img,video")) : [];
    if(!medias.length){ box.style.display = "none"; box.innerHTML = ""; mediaStripKey = mediaSrcKey(); return; }
    box.style.display = "flex";
    box.innerHTML = "";
    medias.forEach(function(m){
      var isVid = m.tagName === "VIDEO";
      var row = document.createElement("div");
      row.className = "mediaItem";

      var th = document.createElement("div");
      th.className = "thumb";
      if(isVid){
        var v = document.createElement("video");
        v.src = m.getAttribute("src");
        v.muted = true; v.controls = true; v.preload = "metadata";
        th.appendChild(v);
      }else{
        var im = document.createElement("img");
        im.src = m.getAttribute("src");
        th.appendChild(im);
      }

      var ctl = document.createElement("div");
      ctl.className = "ctl";

      var name = document.createElement("div");
      name.className = "name";
      name.textContent = (isVid ? "🎬 " : "🖼 ") + String(m.getAttribute("src") || "").split("/").pop();

      var cur = parseInt(m.style.width, 10) || 60;
      var rowRange = document.createElement("div");
      rowRange.className = "row";
      var range = document.createElement("input");
      range.type = "range"; range.min = "20"; range.max = "100"; range.step = "5";
      range.value = String(cur);
      var pct = document.createElement("span");
      pct.className = "pct";
      pct.textContent = cur + "%";
      range.addEventListener("input", function(){
        pct.textContent = this.value + "%";
        m.style.width = this.value + "%";
      });
      rowRange.appendChild(range);
      rowRange.appendChild(pct);

      var rm = document.createElement("button");
      rm.type = "button";
      rm.textContent = "移除";
      rm.addEventListener("click", function(){
        m.remove();
        paintMediaStrip();
      });
      rowRange.appendChild(rm);

      ctl.appendChild(name);
      ctl.appendChild(rowRange);
      row.appendChild(th);
      row.appendChild(ctl);
      box.appendChild(row);
    });
    mediaStripKey = mediaSrcKey();
  }

  // ---- 粘贴：Ctrl+V 直接贴截图/图片文件 ----
  $("#editArea").addEventListener("paste", function(e){
    var items = (e.clipboardData && e.clipboardData.items) || [];
    var files = [], i, f;
    for(i = 0; i < items.length; i++){
      if(items[i].kind === "file"){
        f = items[i].getAsFile();
        if(f) files.push(f);
      }
    }
    var hasPlainText = false;
    for(i = 0; i < items.length; i++){
      if(items[i].kind === "string" && items[i].type === "text/plain") hasPlainText = true;
    }
    if(files.length && !hasPlainText){
      e.preventDefault();
      addMediaFiles(files);
    }
  });

  // ---- 拖拽：从资源管理器把图片/视频拖进正文 ----
  function dragHasFiles(e){
    var t = (e.dataTransfer && e.dataTransfer.types) ? Array.prototype.slice.call(e.dataTransfer.types) : [];
    return t.indexOf("Files") !== -1;
  }
  document.addEventListener("dragover", function(e){
    if(!dragHasFiles(e)) return;
    if(e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    e.preventDefault();
  });
  document.addEventListener("drop", function(e){
    if(!dragHasFiles(e)) return;
    e.preventDefault();
    var files = e.dataTransfer && e.dataTransfer.files ? Array.prototype.slice.call(e.dataTransfer.files) : [];
    var host = $("#editArea");
    if(!files.length) return;
    if(host && host.contains(e.target)){
      addMediaFiles(files);
    }else{
      toast("把文件拖到正文区域里才能插入");
    }
  });

  // ---- 正文变化时刷新媒体条：防抖 + 只在媒体真的变了才重建 ----
  var mediaStripTimer = null;
  var mediaStripKey = "";
  function mediaSrcKey(){
    var host = $("#editArea");
    if(!host) return "";
    var arr = Array.prototype.slice.call(host.querySelectorAll("img,video"));
    var out = [], i;
    for(i = 0; i < arr.length; i++){ out.push(arr[i].tagName + "|" + (arr[i].getAttribute("src") || "")); }
    return out.join("##");
  }
  $("#editArea").addEventListener("input", function(){
    clearTimeout(mediaStripTimer);
    mediaStripTimer = setTimeout(function(){
      if(mediaSrcKey() !== mediaStripKey) paintMediaStrip();
    }, 200);
  });

  // 编辑弹窗尺寸：拖右下角自由缩放，记住大小
  var DLGSIZE = "airverse.dlgsize";
  function applySavedDlgSize(){
    var dlg = $("#editDlg");
    if(!dlg) return;
    try{
      var s = JSON.parse(localStorage.getItem(DLGSIZE) || "null");
      if(s && s.w > 0 && s.h > 0){
        dlg.style.width = Math.max(560, Math.min(s.w, window.innerWidth - 40)) + "px";
        dlg.style.height = Math.max(420, Math.min(s.h, window.innerHeight - 40)) + "px";
      }
    }catch(e){}
  }
  (function(){
    var dlg = $("#editDlg");
    if(!dlg) return;
    applySavedDlgSize();
    dlg.addEventListener("mouseup", function(){
      if(!dlg.offsetWidth || !dlg.offsetHeight) return;
      try{
        localStorage.setItem(DLGSIZE, JSON.stringify({ w: dlg.offsetWidth, h: dlg.offsetHeight }));
      }catch(e){}
    });
    window.addEventListener("resize", function(){
      if(!dlg.offsetWidth) return;
      if(dlg.offsetWidth > window.innerWidth - 20 || dlg.offsetHeight > window.innerHeight - 20){
        dlg.style.width = Math.min(dlg.offsetWidth, window.innerWidth - 40) + "px";
        dlg.style.height = Math.min(dlg.offsetHeight, window.innerHeight - 40) + "px";
      }
    });
  })();
  $("#mask").addEventListener("click", function(e){ if(e.target === this) closeEditor(); });
  $("#menuMask").addEventListener("click", function(e){ if(e.target === this) this.classList.remove("on"); });

  // theme

/* airverse · 05-io.js
 * 输入输出与启动：主题、菜单、导出导入、数据面板、boot 序列。导入导出改造（C 轨）在这一段。
 * 本文件不是独立模块：由 scripts/build-app.js 按文件名顺序拼进同一个 IIFE，共享作用域。
 */
  function applyTheme(t){
    if(t === "auto"){
      t = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    document.documentElement.setAttribute("data-theme", t);
  }
  var savedTheme = "auto";
  try{ savedTheme = localStorage.getItem(THEME) || "auto"; }catch(e){}
  applyTheme(savedTheme);
  $("#themeBtn").addEventListener("click", function(){
    var cur = document.documentElement.getAttribute("data-theme");
    var next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try{ localStorage.setItem(THEME, next); }catch(e){}
  });

  // menu
  $("#moreBtn").addEventListener("click", function(){ $("#menuMask").classList.add("on"); });

  function download(name, text, type){
    var blob = new Blob([text], { type: type || "text/plain;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  $("#expJson").addEventListener("click", function(){
    download("airverse-backup-" + todayKey() + ".json", JSON.stringify(notes, null, 2), "application/json");
    toast("已导出 " + notes.length + " 条");
  });

  function htmlForExport(html){
    return String(html || "").replace(/app:\/\/local\/media\//g, "media/");
  }

  function buildMarkdown(){
    var sorted = notes.slice().sort(function(a,b){ return a.created - b.created; });
    var out = ["# airverse 笔记导出", "> 共 " + sorted.length + " 条 · " + new Date().toLocaleString(), ""];
    sorted.forEach(function(n){
      out.push("## " + ((n.title || "").split("\n")[0] || new Date(n.created).toLocaleString()));
      out.push("");
      if(n.titleHtml) out.push(htmlForExport(n.titleHtml));
      if(n.bodyHtml) out.push(htmlForExport(n.bodyHtml));
      if(n.tags && n.tags.length){
        out.push("");
        out.push(n.tags.map(function(t){ return "#" + t; }).join(" "));
      }
      out.push("");
      out.push("---");
      out.push("");
    });
    return out.join("\n");
  }

  function collectMedia(){
    var seen = {}, list = [];
    notes.forEach(function(n){
      mediaFilesOf((n.titleHtml || "") + " " + (n.bodyHtml || "")).forEach(function(f){
        if(!seen[f]){ seen[f] = 1; list.push(f); }
      });
    });
    return list;
  }

  function mediaFilesOf(text){
    var seen = {}, list = [];
    var re = /app:\/\/local\/media\/([A-Za-z0-9._-]+)/g, m;
    while((m = re.exec(String(text || "")))){ if(!seen[m[1]]){ seen[m[1]] = 1; list.push(m[1]); } }
    return list;
  }

  function exportNote(n){
    var titlePlain = String(n.title || "");
    var md = (titlePlain ? "# " + titlePlain.split("\n")[0] + "\n\n" : "") +
      htmlForExport(n.titleHtml || "") + "\n\n" +
      htmlForExport(n.bodyHtml || "") + "\n" +
      (n.tags && n.tags.length ? "\n" + n.tags.map(function(t){ return "#" + t; }).join(" ") + "\n" : "");
    var files = mediaFilesOf((n.titleHtml || "") + (n.bodyHtml || ""));
    var fname = "airverse-" + todayKey() + "-" + (titlePlain.split("\n")[0] || "note").replace(/[\\/:*?"<>|]/g, "").slice(0, 24) + ".md";
    if(window.avStore && window.avStore.exportFolder){
      window.avStore.exportFolder({ markdown: md, files: files, filename: fname }).then(function(r){
        if(r && r.ok){ toast("已导出到 " + r.dir + (r.media ? "（含 " + r.media + " 个媒体）" : "")); }
        else if(!(r && r.canceled)){ toast("导出失败：" + ((r && r.error) || "未知错误")); }
      }).catch(function(){ toast("导出失败"); });
    }else{
      download(fname, md, "text/markdown;charset=utf-8");
      toast("已导出 Markdown");
    }
  }

  $("#expMd").addEventListener("click", function(){
    var md = buildMarkdown();
    if(window.avStore && window.avStore.exportFolder){
      window.avStore.exportFolder({ markdown: md, files: collectMedia() }).then(function(r){
        if(r && r.ok){
          $("#menuMask").classList.remove("on");
          toast("已导出到 " + r.dir + (r.media ? "（含 " + r.media + " 个媒体）" : ""));
        }else if(r && r.canceled){
          /* 用户取消 */
        }else{
          toast("导出失败：" + ((r && r.error) || "未知错误"));
        }
      }).catch(function(){ toast("导出失败"); });
    }else{
      download("airverse-" + todayKey() + ".md", md, "text/markdown;charset=utf-8");
      toast("已导出 Markdown");
    }
  });

  $("#impBtn").addEventListener("click", function(){ $("#impFile").click(); });
  $("#impFile").addEventListener("change", function(){
    var files = Array.prototype.slice.call(this.files || []);
    if(!files.length) return;
    var done = 0, added = 0;
    files.forEach(function(f){
      var r = new FileReader();
      r.onload = function(){
        var txt = String(r.result || "");
        if(/\.json$/i.test(f.name)){
          try{
            var data = JSON.parse(txt);
            var arr = Array.isArray(data) ? data : (data.notes || []);
            arr.forEach(function(o){
              if(typeof o === "string"){ if(addNote(o, "")) added++; }
              else if(o && (typeof o.text === "string" || typeof o.body === "string" || typeof o.title === "string")){
                var t = typeof o.title === "string" ? o.title : "";
                var b = typeof o.body === "string" ? o.body : "";
                if(typeof o.title !== "string" || typeof o.body !== "string"){
                  var parts = String(o.text || "").split("\n");
                  t = (parts.shift() || "").replace(/^#+\s*/, "");
                  b = parts.join("\n").replace(/^\n+/, "");
                }
                notes.push({
                  id:uid(), title:t, body:b,
                  created:o.created || Date.now(), updated:o.updated || Date.now(),
                  star:!!o.star, pinned:!!o.pinned,
                  tags:Array.isArray(o.tags) ? o.tags.slice() : [],
                  style:o.style || undefined
                });
                added++;
              }
            });
            persist();
          }catch(e){ toast("JSON 解析失败：" + f.name); }
        }else{
          if(addNote("", txt)) added++;
        }
        done++;
        if(done === files.length){
          render();
          toast("导入 " + added + " 条");
          $("#menuMask").classList.remove("on");
        }
      };
      r.readAsText(f, "utf-8");
    });
    this.value = "";
  });

  // review: random past note
  $("#reviewBtn").addEventListener("click", function(){
    if(!notes.length){ toast("还没有笔记"); return; }
    var old = Date.now() - 86400000;
    var pool = notes.filter(function(n){ return n.created < old; });
    if(!pool.length) pool = notes;
    var pick = pool[Math.floor(Math.random()*pool.length)];
    state.q = ""; state.tag = null; state.mode = "all";
    document.querySelectorAll("[data-mode]").forEach(function(b){
      b.classList.toggle("on", b.getAttribute("data-mode") === "all");
    });
    $("#q").value = "";
    render();
    setTimeout(function(){
      var el = document.querySelector('.card[data-id="' + pick.id + '"]');
      if(el){
        el.scrollIntoView({ behavior:"smooth", block:"center" });
        el.style.borderColor = "var(--star)";
        setTimeout(function(){ el.style.borderColor = ""; }, 2200);
      }
    }, 60);
  });

  // mobile menu
  if(window.matchMedia("(max-width:820px)").matches){
    $("#menuBtn").style.display = "grid";
    $("#menuBtn").addEventListener("click", function(){ $("#side").classList.toggle("open"); });
  }

  /* ---------------- boot ---------------- */
  // 数据面板里写清楚真实路径：桌面端是 notes.json，浏览器里才是 localStorage
  function paintStoreInfo(){
    var el = $("#storeInfo");
    if(!el) return;
    if(window.avStore && window.avStore.path){
      window.avStore.path().then(function(p){
        if(typeof p === "string" && p){
          el.textContent = "笔记存在 " + p + "，图片和视频在同目录的 media 文件夹。删掉数据目录才会丢，建议偶尔导出备份。";
        }
      }).catch(function(){});
    }else{
      el.textContent = "浏览器里预览时数据存在 localStorage。桌面版的笔记是 notes.json，删掉数据目录才会丢。";
    }
  }
  paintStoreInfo();

  load().then(function(){
    try{
      var d = localStorage.getItem(DRAFT);
      if(d){
        var parsed = null;
        try{ parsed = JSON.parse(d); }catch(e){}
        if(parsed && typeof parsed === "object"){
          $("#draftTitle").value = parsed.t || "";
          $("#draft").value = parsed.b || "";
          if(Array.isArray(parsed.g)){ draftTags.length = 0; parsed.g.forEach(function(t){ draftTags.push(t); }); }
        }else{
          $("#draft").value = d;
        }
      }
    }catch(e){}
    autoGrow();
    autoGrowDraftTitle();
    paintDraftTags();
    render();
  });

  // seed hint on very first run
  if(!notes.length && !localStorage.getItem("airverse.seeded")){
    try{ localStorage.setItem("airverse.seeded", "1"); }catch(e){}
  }

})();
