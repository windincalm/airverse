#!/usr/bin/env node
/**
 * airverse 冒烟测试
 *
 * 用法：
 *   airverse.exe --remote-debugging-port=9333 --user-data-dir=D:\Temp\av-data
 *   node scripts/smoke-cdp.js 9333 D:\Temp\av-data [--suite core|store|sanitize|reorder|vault|all]
 *
 * suite：
 *   core      加载、preload 桥、存取、媒体、Range、导出、主题（W0 基线，14 项）
 *   store     坏数据三态、备份轮转、v1→v2 迁移（A 轨）
 *   sanitize  8 条 XSS payload + 正常笔记不变（B 轨）
 *   reorder   排序持久化（D 轨）
 *   vault     创建/解锁/锁定/注销/隔离（E1+E2）
 *   all       跑全部已实现的 suite
 *
 * 显式请求一个还没实现的 suite 会报 SKIP 并以非 0 退出；
 * `all` 只跑已实现的，未实现的在结尾列出。
 *
 * 注意：会在目标 userData 里写入一条探针笔记和一张 1x1 PNG，别指向正在用的数据目录。
 */

const argv = process.argv.slice(2);
const port = argv[0] || "9333";
const dataDir = argv[1] || "";
const suiteFlag = argv.indexOf("--suite");
const suite = suiteFlag >= 0 ? argv[suiteFlag + 1] || "all" : "all";

const VALID = ["all", "core", "store", "sanitize", "reorder", "vault"];
if (!VALID.includes(suite)) {
  console.error(`未知 suite: ${suite}（可选：${VALID.join(", ")}）`);
  process.exit(3);
}

// 目前只有 core 实现；其余由各轨道补齐后把名字加进来
const IMPLEMENTED = new Set(["core"]);
const want = (s) => suite === "all" || suite === s;

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`);
}
function skip(name, why) {
  console.log(`SKIP  ${name}${why ? "  " + why : ""}`);
}

async function main() {
  if (suite !== "all" && !IMPLEMENTED.has(suite)) {
    skip(`suite=${suite}`, "尚未实现");
    process.exit(4);
  }

  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find((t) => t.type === "page" && String(t.url).startsWith("app://"));
  if (!page) throw new Error("没有找到 app:// 页面，确认程序带着 --remote-debugging-port 启动");

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  };
  const send = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, (m) => (m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });

  await new Promise((r) => (ws.onopen = r));
  await new Promise((r) => setTimeout(r, 800));
  await send("Runtime.enable");

  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error("页面内异常: " + JSON.stringify(r.exceptionDetails.exception));
    return r.result.value;
  };

  if (want("core")) {
    check("页面以 app://local 加载", String(page.url).startsWith("app://local/"), page.url);
    const info = await evaluate(`(() => ({
      title: document.title,
      hasBridge: !!window.avStore,
      methods: window.avStore ? Object.keys(window.avStore).sort() : [],
      sidebar: !!document.querySelector('#side'),
      storeInfo: ((document.querySelector('#storeInfo') || {}).textContent || '').trim()
    }))()`);
    check("窗口标题是 airverse", info.title === "airverse", info.title);
    check("preload 桥 6 个方法齐全", info.hasBridge && info.methods.length === 6, info.methods.join(","));
    check("侧栏渲染", info.sidebar === true);
    check("数据面板显示 notes.json 路径", /notes\.json/.test(info.storeInfo), info.storeInfo.slice(0, 90));

    const store = await evaluate(`(async () => {
      const before = await window.avStore.get();
      const list = Array.isArray(before) ? before : (before && before.notes) || [];
      const probe = [{
        id: "probe-" + Date.now(), created: Date.now(), updated: Date.now(),
        star: true, pinned: true, tags: ["probe"],
        title: "写入探针", body: "probe body",
        titleHtml: "<p>写入探针</p>", bodyHtml: "<p>probe body</p>",
        style: { tAlign: "center", tFont: "", tColor: "#5b8def", tWeight: "700", tItalic: false,
                 bFont: "", bColor: "", bWeight: "", bItalic: false }
      }];
      const okSet = await window.avStore.set(probe);
      const back = await window.avStore.get();
      const list2 = Array.isArray(back) ? back : (back && back.notes) || [];
      return { before: list.length, okSet, after: list2.length, title: list2[0] && list2[0].title,
               path: await window.avStore.path() };
    })()`);
    check("set() 返回 true", store.okSet === true, `before=${store.before} after=${store.after}`);
    check("get() 读回内容一致", store.title === "写入探针", store.title);
    check("path() 指向 notes.json", !!store.path && store.path.endsWith("notes.json"), store.path);
    if (dataDir) {
      const wanted = dataDir.replace(/\\/g, "/").toLowerCase();
      check("userData 落在预期目录", String(store.path).replace(/\\/g, "/").toLowerCase().startsWith(wanted), store.path);
    }

    const media = await evaluate(`(async () => {
      const b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const saved = await window.avStore.saveMedia("probe.png", bytes);
      const full = await fetch(saved.url);
      const fullBuf = await full.arrayBuffer();
      const ranged = await fetch(saved.url, { headers: { Range: "bytes=0-9" } });
      const partBuf = await ranged.arrayBuffer();
      return {
        ok: saved.ok, url: saved.url, status: full.status,
        size: fullBuf.byteLength, type: full.headers.get("content-type"),
        rangeStatus: ranged.status, rangeSize: partBuf.byteLength,
        contentRange: ranged.headers.get("content-range")
      };
    })()`);
    check("媒体落盘并返回 app:// URL", media.ok === true && /^app:\/\/local\/media\//.test(media.url || ""), media.url);
    check("媒体可读且 MIME 正确", media.status === 200 && media.type === "image/png" && media.size > 0,
          `${media.status} ${media.type} ${media.size}B`);
    check("Range 请求返回 206", media.rangeStatus === 206 && media.rangeSize === 10, `${media.rangeStatus} ${media.contentRange}`);

    const exp = await evaluate(`(async () => {
      const dir = ${JSON.stringify((dataDir || ".") + "/export-test")};
      return window.avStore.exportFolder({ dir, filename: "probe-export.md", markdown: "# probe\\n\\n导出测试", files: [] });
    })()`);
    check("导出 Markdown 到指定目录", exp.ok === true && !!exp.md, exp.md || JSON.stringify(exp));

    const theme = await evaluate(`(() => {
      const btn = document.querySelector('#themeBtn');
      const before = document.documentElement.getAttribute('data-theme');
      if (btn) btn.click();
      const after = document.documentElement.getAttribute('data-theme');
      if (btn) btn.click();
      return { before, after };
    })()`);
    check("主题按钮可切换", theme.before !== theme.after, `${theme.before} -> ${theme.after}`);
  }

  if (want("store")) skip("suite=store", "A 轨实现");
  if (want("sanitize")) skip("suite=sanitize", "B 轨实现");
  if (want("reorder")) skip("suite=reorder", "D 轨实现");
  if (want("vault")) skip("suite=vault", "E1/E2 实现");

  ws.close();
  const failed = results.filter((r) => !r.pass).length;
  if (results.length) console.log(`\n== ${results.length - failed}/${results.length} 通过 ==`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error("中止:", e.message);
  process.exit(2);
});
