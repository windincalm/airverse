/* airverse · 03-view.js
 * 视图段：样式解析、列表渲染、侧栏、标签、搜索、toast。列表与排序改造（D 轨）在这一段。
 * 本文件不是独立模块：由 scripts/build-app.js 按文件名顺序拼进同一个 IIFE，共享作用域。
 */
  var PALETTE = ["", "#8b93a1", "#5b8def", "#4caf7d", "#e8934a", "#e5645f", "#9a7bea"];

  // 渲染入口统一走这里：清洗结果按原文缓存，搜索时逐字刷新列表也不用重复解析
  var safeCache = new Map();
  function safeHtml(html){
    if(!html) return "";
    html = String(html);
    var hit = safeCache.get(html);
    if(hit === undefined){
      if(safeCache.size > 2000) safeCache.clear();
      hit = window.sanitizeHtml(html);
      safeCache.set(html, hit);
    }
    return hit;
  }

  // style 字段会拼进 style="..."，和正文一样不可信
  function styleOf(n){
    var s = (n && n.style) || {}, v = window.sanitizeStyleValue;
    return {
      tAlign: v(s.tAlign) || "center",
      tFont: v(s.tFont),
      tColor: v(s.tColor),
      tWeight: v(s.tWeight) || "700",
      tItalic: !!s.tItalic,
      bFont: v(s.bFont),
      bColor: v(s.bColor),
      bWeight: v(s.bWeight) || "400",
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
        var tHtml = safeHtml(n.titleHtml), bHtml = safeHtml(n.bodyHtml);
        var head = tHtml.trim() ? '<div class="card-title" style="' + esc(styleAttr(st,"title")) + '">' + tHtml + "</div>" : "";
        var body = bHtml.trim() ? '<div class="md" style="' + esc(styleAttr(st,"body")) + '">' + bHtml + "</div>" : "";
        if(state.q){ head = highlight(head, state.q); body = highlight(body, state.q); }
        var refs = backrefs(n);
        var tagRow = (n.tags && n.tags.length)
          ? '<div class="card-tags">' +
              n.tags.map(function(t){ return "<span>#" + esc(t) + "</span>"; }).join("") + "</div>"
          : "";
        return '<article class="card' + (n.pinned ? " pinned" : "") + '" data-id="' + esc(n.id) + '">' +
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
      titleHtml: title ? safeHtml(mdToHtml(title).replace(/\n/g, "<br>")) : "",
      bodyHtml: body ? safeHtml(mdToHtml(body)) : "",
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

