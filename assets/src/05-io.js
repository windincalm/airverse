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
