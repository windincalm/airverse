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
