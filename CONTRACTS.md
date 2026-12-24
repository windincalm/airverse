# CONTRACTS.md — airverse 接口契约（修订 3）

> **除 lead 外，任何 AI 或人不得自行修改。**
> 需要改接口 → 写进交付说明 → 由 lead 决定是否升修订号并通知所有轨道。
> 修订 2：2026-12-10，W0 冻结。修订 3：2026-12-24，见 §10。对应应用版本：1.1.0-dev
>
> 角色：**lead = Claude**，**DS = DeepSeek**。合并到 `main` 须经仓库所有者同意。

---

## 1. 文件地图与归属

| 路径 | 内容 | 归属 | 可否并行编辑 |
|---|---|---|---|
| `index.html` | 骨架、`<body>` 结构 | lead | ✗ |
| `assets/styles.css` | 主界面样式 | lead | ✗ |
| `assets/vault.css` | 隐私空间样式 | E2（DS） | ✓ |
| `assets/sanitize.js` | HTML 清洗器（占位 → B 轨实现） | B 轨（lead） | ✗ |
| `assets/vault.js` | 隐私空间内核封装（占位 → E1 实现） | E1（lead） | ✗ |
| `assets/src/01-boot.js` | 常量、localStorage 键、迁移、共享状态 | lead | ✗ |
| `assets/src/02-data.js` | `load` / `persist` / 工具函数 / 文本转换 | A 轨（lead） | ✗ |
| `assets/src/03-view.js` | 列表渲染、侧栏、标签、搜索、toast | D 轨（lead） | ✗ |
| `assets/src/04-editor.js` | 编辑器弹窗、富文本样式、媒体插入 | D 轨（lead） | ✗ |
| `assets/src/05-io.js` | 主题、菜单、导出导入、数据面板、boot | C 轨（lead） | ✗ |
| `assets/src/06-vault-ui.js` | 隐私空间界面（E2 新建） | E2（DS） | ✓ |
| `assets/app.js` | **生成物**（`npm run build:app` 的产物） | 脚本生成，禁止手改 | — |
| `main.js` | 主进程：协议、IPC、CSP | lead（A 段 / E1 段） | ✗ |
| `preload.js` | contextBridge 暴露面 | lead | ✗ |
| `scripts/build-app.js` | 片段拼接 | lead | ✗ |
| `scripts/smoke-cdp.js` 及新增测试脚本 | 冒烟测试（分 suite） | F 轨（DS） | ✓ |
| `README.md`、`CHANGELOG.md` | 说明与更新记录 | DS | ✓ |

**规则**：只改自己名下的文件。`assets/app.js` 是生成物，改它会被下一次 `build:app` 覆盖；合并时它冲突了不要手工解，重新跑 `build:app`。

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
  "notes": [ Note, ... ],
  "trash": [ { "note": Note, "deletedAt": 1796860800000 }, ... ]
}
```

`trash` 是回收站，最多 50 条，超出丢最旧的；缺省视为 `[]`。回收站里的笔记不参与列表、搜索、标签、热力图和普通导出。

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
`{notes:[...]}` 但没有 `schemaVersion` 的文件按 v1 处理，同样先留底再迁移。
`schemaVersion` 大于 2（新版本写的文件）按 `shape` 处理，不得覆盖。
`state !== "ok"` 时禁止写入。

**备份轮转**：每次成功写入前，把旧文件轮转为 `notes.json.bak`（最新）、`.bak.1` … `.bak.4`，共 5 份。
为避免连续保存把 5 份冲成几乎一样的内容，距上次轮转不足 5 分钟时只更新 `.bak`。

---

## 4. 主进程 IPC

### 4.1 存储（A 轨实现）

```
store:get   ()                → { state, notes, trash, detail }
store:set   ({ notes, trash }) → { ok: boolean, error?: string }
store:path  ()                → string
```

`store:set` 也接受裸 `Note[]`，此时保留磁盘上现有的 `trash` 不变。参数两种都不是时返回 `{ ok:false }`，不写盘。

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
  界面文案统一为「密码不对，或隐私空间文件已损坏」。
- `moveIn` / `moveOut` 必须先写成功目标库，再从来源库移除；中途失败宁可两边都有，不可两边都没有。
- `moveIn` 要连同笔记引用的媒体一起加密搬走，并改写 URL；明文媒体仅在主空间（含回收站）不再引用时删除。
- `moveIn` 成功后，`notes.json.bak*` 和回收站里不得再留有这些笔记的明文。
  `.bad-*`、`.pre-v2-*` 和用户自己导出的备份不自动处理，界面须提示用户它们可能仍含明文。
- 未解锁时除 `status` / `create` / `unlock` / `reset` 外，其余调用返回 `{ ok:false, error:"locked" }`。
- 注销（`reset`）删除 `vault.json`、`vault-media/`，并清空内存中的密钥。

### 4.3 媒体

```
media:save    ({name, data}) → { ok, file, url, kind }
media:import  (path)         → { ok, file, url, kind, size }
export:folder (payload)      → { ok, dir, md, media }
```

新增（C 轨，完整备份）：

```
backup:export ({ notes, dir? }) → { ok, canceled?, error?, dir, notes: number, media: number, missing: string[] }
backup:import ({ dir? })        → { ok, canceled?, error?, notes: Note[], media: number, missing: string[] }
```

- 备份是一个文件夹 `airverse-backup-<日期时间>/`，内含 `backup.json`（结构同 §3，不含 `trash`）和 `media/`。不用 zip，保持零依赖。
- 不传 `dir` 时弹系统选择框；`dir` 供自动化测试使用。
- `missing` 列出被引用但找不到的媒体文件名，界面必须如实提示，不得静默。
- 导入时媒体重名且内容不同 → 换新文件名并改写笔记里的 URL；内容相同 → 复用。
- `backup:import` 只复制媒体并返回笔记，**不写 `notes.json`**；清洗、查重、落盘由前端完成。
- 旧的单文件 JSON 备份必须继续可以导入。
- 隐私空间的内容不进入任何备份。

新增（E1）：

```
vault:mediaSave  ({name, data}) → { ok, file, url }   // url = vault-media://local/<file>
vault:mediaRead  (file)          → ArrayBuffer
```

协议：

| 协议 | 用途 | 锁定态 |
|---|---|---|
| `app://local/…` | 应用静态文件 + 主空间媒体 | 正常 |
| `vault-media://local/<file>` | 隐私空间媒体 | **全部 404** |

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
window.sanitizeHtml(html: string, opts?: { vault?: boolean }) -> string
window.sanitizeNotes(notes: Note[], opts?) -> Note[]   // 逐条清洗 titleHtml/bodyHtml，返回新数组
```

- 白名单标签：
  - 文本：`p br div span strong b em i u s strike del mark`
  - 结构：`h1`～`h6` `ul ol li pre code blockquote hr`
  - 媒体与链接：`img video source a`
  - 待办：`input`，仅限 `type="checkbox"`，其他 `input` 整个删除
  - `font` 转成等效的 `span`
- 白名单属性：
  - `style`：`color` `background-color` `font-family` `font-size` `font-weight` `font-style` `text-align` `text-decoration`；`img` / `video` 另外允许 `width`（百分比或 px）。值里出现 `url(`、`expression(`、反斜杠转义的一律丢弃该条
  - `class`：只保留 `wl` `tag` `chk` `done` 这四个值
  - `data-title`（`a.wl`）、`data-tag`（`span.tag`）、`data-line`（纯数字）
  - `checked` `type`（`input`）、`alt` `controls` `preload` `width` `height`
  - `href`：仅 http / https，并强制 `target="_blank" rel="noopener noreferrer"`
- 媒体 `src`：
  - `app://local/media/<文件名>`；`opts.vault` 为真时另外允许 `vault-media://local/<文件名>`，主空间一律不允许
  - `img` 允许 base64 的 `data:image/` 位图（png / jpeg / gif / webp / bmp / avif），**不含 svg**。旧笔记可能内嵌这种图，删掉等于丢内容
  - http / https 的远程图片不加载，转成指向原地址的链接，不静默丢弃
- 连同内容一起删除：`script style iframe object embed svg math template noscript`；其余未列出的标签只剥标签、保留文字
- 一律剥除：所有 `on*`、`javascript:`、`vbscript:`、上面未允许的 `data:`、`srcdoc`、`formaction`、`xlink:href`
- 「正常笔记不变」的判定：清洗前后解析出的 DOM 等价，且再清洗一次结果不变（幂等）。不要求字符串逐字节相同，浏览器序列化会改写引号和空格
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

- E1 落地时，`img-src` 和 `media-src` 各追加 `vault-media:`，其余指令不变。
- `style-src` 的 `'unsafe-inline'` 是**有意保留**的：界面大量使用 `style="..."` 属性，去掉会整站失去样式。它不影响脚本执行边界。
- 禁止新增内联 `<script>`；所有脚本必须走 `assets/*.js` 外链。
- 隐私空间的页内样式若需动态注入，用 `element.style.x =`（CSSOM），不要拼 `<style>` 标签。

---

## 8. 测试契约

```bash
node scripts/smoke-cdp.js <port> <userDataDir> [--suite core|store|sanitize|io|interaction|vault|all]
```

用例由 DS 按本契约编写，实现由 lead 完成；断言以契约为准，不以实现的当前行为为准。
测试一律用临时 `--user-data-dir`，不得读写 `%APPDATA%\airverse`。

| suite | 内容 | 归属 |
|---|---|---|
| `core` | 现有 14 项：加载、桥、存取、媒体、Range、导出、主题 | W0 |
| `store` | 三种坏法、备份轮转、迁移 | A |
| `sanitize` | XSS payload + 正常笔记不变（含列表、待办、双链、图片宽度） | B |
| `io` | JSON 往返、查重、Markdown 导出、`.md` 导入、完整备份往返 | C |
| `interaction` | 编辑脏检查、撤销删除、回收站、排序重启后不变（取代原 `reorder`） | D |
| `vault` | 创建/解锁/错密码/锁定/注销、主空间零命中、媒体 404 | E1 + E2 |

`all` = 全部已实现的 suite，未实现的在结尾列 SKIP；**显式请求**一个未实现的 suite 必须报 SKIP 并以非 0 退出，不许静默通过。

---

## 9. 变更流程

1. 需要改本文件任何一行 → 写进交付说明的「待决定」段。
2. lead 评估影响面（哪些轨道要跟着改），升 `CONTRACTS.md` 内的修订号，通知全部轨道。
3. 未获批准就按新接口写代码的，合并时一律回退。
4. 合并顺序：契约 → B → A → C → D → E1 → E2；每条轨道的测试与该轨道同批合并。

---

## 10. 修订 3 的变更（2026-12-24）

| 位置 | 变更 | 原因 |
|---|---|---|
| §1 | 归属改为 lead 与 DS 两方 | Codex、Grok Bot 不再参与 |
| §3 | 增加 `trash`、备份轮转规则、未知版本保护 | 回收站原先没有落盘位置 |
| §4.1 | `store:get` / `store:set` 带上 `trash` | 同上 |
| §4.2 | 明确移入移出的顺序、媒体搬迁和旧备份明文清理 | 否则移入后仍能在 `.bak` 里读到明文 |
| §4.3 | 新增 `backup:*`；`vault-media` URL 加上固定主机名 | JSON 备份不含媒体；避免文件名被当成主机名解析 |
| §6 | 扩充白名单，改写「不变」的判定标准 | 原清单会删掉列表、标题、代码、引用、待办、双链和图片宽度 |
| §7 | 预告 E1 追加 `vault-media:` | 原 CSP 会拦掉隐私空间媒体 |
| §8 | 增加 `io`，`reorder` 并入 `interaction` | 覆盖 C 轨和 D 轨的全部验收项 |
