# CONTRACTS.md — airverse 接口契约（v2）

> **这份文件由 W0 冻结。任何 AI 或人不得自行修改。**
> 需要改接口 → 写进交付说明 → 由 lead 决定是否升版本并通知所有轨道。
> 冻结时间：2026-12-10　基线提交：W0（`W0: split`）　对应应用版本：1.1.0-dev

---

## 1. 文件地图与归属

| 路径 | 内容 | 归属 | 可否并行编辑 |
|---|---|---|---|
| `index.html` | 骨架、`<body>` 结构 | lead | ✗ |
| `assets/styles.css` | 全部样式 | lead（E2 可追加 `vault.css`） | ✗ |
| `assets/sanitize.js` | HTML 清洗器（占位 → B 轨实现） | B 轨（Grok Bot） | ✓ |
| `assets/vault.js` | 隐私空间内核封装（占位 → E1 实现） | E1（lead） | ✗ |
| `assets/src/01-boot.js` | 常量、localStorage 键、迁移、共享状态 | lead | ✗ |
| `assets/src/02-data.js` | `load` / `persist` / 工具函数 / 文本转换 | A 轨（lead） | ✗ |
| `assets/src/03-view.js` | 列表渲染、侧栏、标签、搜索、toast | D 轨（Codex） | ✓ |
| `assets/src/04-editor.js` | 编辑器弹窗、富文本样式、媒体插入 | D 轨（Codex） | ✓ |
| `assets/src/05-io.js` | 主题、菜单、导出导入、数据面板、boot | C 轨（Codex） | ✓ |
| `assets/app.js` | **生成物**（`npm run build:app` 的产物） | 脚本生成，禁止手改 | — |
| `main.js` | 主进程：协议、IPC、CSP | lead（A 段 / E1 段） | ✗ |
| `preload.js` | contextBridge 暴露面 | lead | ✗ |
| `scripts/build-app.js` | 片段拼接 | lead | ✗ |
| `scripts/smoke-cdp.js` | 冒烟测试（分 suite） | F 轨（Grok Bot） | ✓ |

**规则**：只改自己名下的文件。`assets/app.js` 是生成物，改它会被下一次 `build:app` 覆盖。

---

## 2. 构建与运行

```bash
npm run build:app     # assets/src/*.js → assets/app.js（按文件名排序拼接进同一个 IIFE）
npm start             # 先自动 build:app，再 electron .
npm run dist          # 先自动 build:app，再 electron-builder --dir
```

拼接进同一个 IIFE 意味着：**所有片段共享作用域**，函数声明互相可见（提升），`var` 按拼接顺序执行。
所以片段之间可以直接调用对方的函数，不需要 import/export，也不许引入打包器。

片段命名规则：`NN-<领域>.js`，`NN` 决定顺序，两位数字。

---

## 3. 笔记数据格式 v2

`%APPDATA%\airverse\notes.json`：

```json
{
  "schemaVersion": 2,
  "savedAt": 1796860800000,
  "notes": [ Note, ... ]
}
```

`Note`：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | ✓ | 唯一 |
| `created` | number | ✓ | 毫秒时间戳 |
| `updated` | number | ✓ | 毫秒时间戳 |
| `star` | boolean | ✓ | 收藏 |
| `pinned` | boolean | ✓ | 置顶 |
| `tags` | string[] | ✓ | 标签 |
| `style` | object | ✓ | `{tAlign,tFont,tColor,tWeight,tItalic,bFont,bColor,bWeight,bItalic}` |
| `title` | string | ✓ | 纯文本，列表/搜索用 |
| `body` | string | ✓ | 纯文本 |
| `titleHtml` | string | ✓ | 富文本，**渲染前必须过 `sanitizeHtml`** |
| `bodyHtml` | string | ✓ | 同上 |
| `order` | number |  | 手动排序序号，缺省按 `created` 兜底 |

**迁移**：读到裸数组（v1）时自动包装成 v2；迁移前把原文件复制为 `notes.json.pre-v2-<时间戳>`。
`state !== "ok"` 时禁止写入。

---

## 4. 主进程 IPC

### 4.1 存储（A 轨实现）

```
store:get   ()            → { state, notes, detail }
store:set   (notes: Note[]) → { ok: boolean, error?: string }
store:path  ()            → string
```

`state` 取值：

| 值 | 含义 | 前端行为 |
|---|---|---|
| `ok` | 正常 | 正常渲染 |
| `corrupt` | 文件存在但 JSON 解析失败 | 红条提示 + 禁止写入 |
| `shape` | JSON 合法但不是约定结构 | 红条提示 + 禁止写入 |
| `readfail` | 读文件失败（权限/占用） | 红条提示 + 禁止写入 |

`detail`：可选，人话描述，可直接显示。**不得包含文件内容片段。**

### 4.2 隐私空间（E1 实现）

```
vault:status   ()               → { exists: boolean, unlocked: boolean }
vault:create   (password)       → { ok, error? }
vault:unlock   (password)       → { ok, error? }        // error 只允许 "bad-password"
vault:lock     ()               → { ok }
vault:reset    ()               → { ok }                // 删除 vault.json 与 vault-media/
vault:get      ()               → { ok, state, notes, error? }
vault:set      (notes)          → { ok, error? }
vault:moveIn   (ids: string[])  → { ok, moved: number }
vault:moveOut  (ids: string[])  → { ok, moved: number }
```

约束：

- `vault:unlock` 失败**不得**区分"密码错"和"文件坏"，一律 `bad-password`，不得返回尝试次数。
- 未解锁时除 `status` / `create` / `unlock` / `reset` 外，其余调用返回 `{ ok:false, error:"locked" }`。
- 注销（`reset`）删除 `vault.json`、`vault-media/`，并清空内存中的密钥。

### 4.3 媒体

```
media:save    ({name, data}) → { ok, file, url, kind }
media:import  (path)         → { ok, file, url, kind, size }
export:folder (payload)      → { ok, dir, md, media }
```

新增（E1）：

```
vault:mediaSave  ({name, data}) → { ok, file, url }   // url = vault-media://<file>
vault:mediaRead  (file)          → ArrayBuffer
```

协议：

| 协议 | 用途 | 锁定态 |
|---|---|---|
| `app://local/…` | 应用静态文件 + 主空间媒体 | 正常 |
| `vault-media://<file>` | 隐私空间媒体 | **全部 404** |

---

## 5. 加密格式（A 方案）

`%APPDATA%\airverse\vault.json`：

```json
{
  "v": 1,
  "kdf": { "name": "scrypt", "N": 32768, "r": 8, "p": 1, "salt": "<base64 16B>" },
  "iv": "<base64 12B>",
  "tag": "<base64 16B>",
  "ct": "<base64>"
}
```

- 算法：AES-256-GCM；密钥 = scrypt(password, salt, N, r, p, 32)。
- 明文结构：`{"schemaVersion":2,"notes":[Note,...]}`（与主库同构）。
- **每次保存重新生成 iv**，绝不复用。
- 隐私媒体：文件字节单独用同一密钥加密，各自独立 iv，落盘为 `vault-media/<file>.venc`。
- 文件里不得出现明文笔记标题、正文或键名。

---

## 6. 清洗器契约（B 轨实现）

```js
window.sanitizeHtml(html: string) -> string
window.sanitizeNotes(notes: Note[]) -> Note[]   // 逐条清洗 titleHtml/bodyHtml，返回新数组
```

- 白名单标签：`p br div span strong b em i u s img video source a`
- 白名单属性：`style`（仅八个 CSS 属性）、`src`（`img`/`video`/`source` 仅 `app://local/media/`）、`alt`、`controls`、`width`、`height`、`href`（仅 http/https）、`target`、`rel`
- 一律剥除：所有 `on*`、`javascript:`、`data:`、`vbscript:`、`srcdoc`、`formaction`、`xlink:href`
- 禁止用正则实现，必须走 `DOMParser` + 节点重建
- 占位实现（W0 的 `assets/sanitize.js`）是直通，**在 B 轨替换前不得宣称安全**

---

## 7. CSP（W0 已落地）

`main.js` 对所有 `app://local/*` 静态响应注入：

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
img-src 'self' app: data:; media-src 'self' app:; connect-src 'self' app:;
font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'
```

- `style-src` 的 `'unsafe-inline'` 是**有意保留**的：界面大量使用 `style="..."` 属性，去掉会整站失去样式。它不影响脚本执行边界。
- 禁止新增内联 `<script>`；所有脚本必须走 `assets/*.js` 外链。
- 隐私空间的页内样式若需动态注入，用 `element.style.x =`（CSSOM），不要拼 `<style>` 标签。

---

## 8. 测试契约

```bash
node scripts/smoke-cdp.js <port> <userDataDir> [--suite core|store|sanitize|reorder|vault|all]
```

| suite | 内容 | 归属 |
|---|---|---|
| `core` | 现有 14 项：加载、桥、存取、媒体、Range、导出、主题 | W0 |
| `store` | 三种坏法、备份轮转、迁移 | A |
| `sanitize` | 8 条 XSS payload + 正常笔记不变 | B |
| `reorder` | 拖拽/键盘后重启顺序不变 | D |
| `vault` | 创建/解锁/错密码/锁定/注销、主空间零命中、媒体 404 | E1 + E2 |

`all` = 全部已实现的 suite，未实现的在结尾列 SKIP；**显式请求**一个未实现的 suite 必须报 SKIP 并以非 0 退出，不许静默通过。

---

## 9. 变更流程

1. 需要改本文件任何一行 → 写进交付说明的「待决定」段。
2. lead 评估影响面（哪些轨道要跟着改），升 `CONTRACTS.md` 内的修订号，通知全部轨道。
3. 未获批准就按新接口写代码的，合并时一律回退。
