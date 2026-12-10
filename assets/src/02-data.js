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
