#!/usr/bin/env node
/**
 * airverse 冒烟测试：连到已经跑起来的实例，验证桥、存储、媒体、Range、导出。
 *
 * 1) 先用调试端口启动程序（打包版或 `npm start -- --remote-debugging-port=9333`）：
 *      airverse.exe --remote-debugging-port=9333 --user-data-dir=D:\temp\av-data
 * 2) 再跑本脚本：
 *      node scripts/smoke-cdp.js 9333 D:\temp\av-data
 *
 * 第二个参数是可选的 userData 目录，给了就顺便校验 path() 落在该目录下。
 * 注意：会在该 userData 里写入一条探针笔记和一张 1x1 PNG，别指向正在用的数据目录。
 */

const port = process.argv[2] || "9333";
const dataDir = process.argv[3] || "";

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`);
}

async function main() {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find((t) => t.type === "page" && String(t.url).startsWith("app://"));
  if (!page) throw new Error("没有找到 app:// 页面，确认程序带着 --remote-debugging-port 启动");
  check("页面以 app://local 加载", true, page.url);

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
    return { before: before.length, okSet, after: back.length, title: back[0] && back[0].title,
             path: await window.avStore.path() };
  })()`);
  check("set() 返回 true", store.okSet === true, `before=${store.before} after=${store.after}`);
  check("get() 读回内容一致", store.title === "写入探针", store.title);
  check("path() 指向 notes.json", !!store.path && store.path.endsWith("notes.json"), store.path);
  if (dataDir) {
    const want = dataDir.replace(/\\/g, "/").toLowerCase();
    check("userData 落在预期目录", String(store.path).replace(/\\/g, "/").toLowerCase().startsWith(want), store.path);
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

  ws.close();
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n== ${results.length - failed}/${results.length} 通过 ==`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error("中止:", e.message);
  process.exit(2);
});
