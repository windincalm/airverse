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
