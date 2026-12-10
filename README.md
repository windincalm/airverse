# airverse

一个不联网的本地笔记应用，Windows 桌面端，Electron 打包。

*A lightweight, fully local note-taking app. No account, no cloud, no telemetry.*

Windows 10 / 11 · Electron 45 · 零运行时依赖 · MIT

下载见 [Releases](https://github.com/windincalm/airverse/releases)，三种任选：安装包 `airverse-1.0.2-setup.exe`、单文件免安装 `airverse-1.0.2-portable.exe`、解压即用的 `airverse-1.0.2-win-x64.zip`。

<p align="center">
  <img src="docs/screenshot-light.png" width="49%" alt="浅色主题">
  <img src="docs/screenshot-dark.png" width="49%" alt="深色主题">
</p>

## 为什么还写一个

笔记的数据量小得离谱，但大多数应用先要一个账号、一个云、一份服务条款。airverse 反过来：一个 exe，一个 `notes.json`，断网能用，删掉 `%APPDATA%\airverse` 就是彻底清空，不留尾巴。

没有同步、没有协作、没有插件市场。这些都不做，是因为在这个体量里它们只会让"我的数据到底在哪"变成一句说不清的话。

## 功能

- 全部笔记 / 收藏 / 今天 / 近七天 / 按标签筛选
- 写作热力图，按天统计条数
- `Ctrl K` 全量搜索，标题和正文一起搜
- 标题居中，6 组字体（默认 / 微软雅黑 / 宋体 / 楷体 / 等线 / 等宽），斜体、三档字重，标题与正文分开取色
- 图片、视频直接粘贴或选择，单个上限 200MB，视频可拖进度条
- 标签、置顶、🎲 随机回顾、最新 / 最早排序
- 导出 JSON 备份（可再导入）、导出 Markdown + media 文件夹、复制 HTML
- 浅色 / 深色主题

## 数据存在哪

| 内容 | 路径 |
| --- | --- |
| 笔记 | `%APPDATA%\airverse\notes.json` |
| 图片视频 | `%APPDATA%\airverse\media\` |
| 窗口尺寸 | `%APPDATA%\airverse\window.json` |

`notes.json` 就是一个 JSON 数组，可以用任何文本编辑器直接打开改。

写入走 `.tmp` → rename 的原子替换，每次保存前留一份 `notes.json.bak`。启动时如果文件解析失败，程序不会覆盖它，而是另存一份 `notes.json.bad-<时间戳>` 然后停止写入——宁可变成只读，也不吃掉你的笔记。

## 快捷键

| 按键 | 作用 |
| --- | --- |
| `Ctrl K` | 聚焦搜索框 |
| `Ctrl Enter` | 保存草稿 / 保存正在编辑的笔记 |
| `Ctrl Shift E` | 打开导入导出菜单 |
| `Esc` | 关闭弹窗、编辑器或菜单 |

## 开发

需要 Node 18 以上。

```bash
npm install
npm start
```

## 打包

```bash
npm run dist           # electron-builder --dir，输出未打包目录
npm run dist:nsis      # NSIS 安装包（可选安装目录，卸载不删笔记）
npm run dist:portable  # 单文件免安装 exe
```

`build.files` 是白名单，只打运行时需要的 6 个文件。`docs/` 和截图不会进包。

产物没有代码签名，Windows SmartScreen 会拦一次，点"更多信息 → 仍要运行"。

### Electron 版本

`devDependencies.electron` 锁在 `45.3.4`，和最初那份安装包用的是同一个运行时。锁死而不是写 `^45.3.4`，是为了同一份源码每次打出来的二进制一致。

升到 45.6.1 也验过：打包、启动、笔记读写、媒体存取、Range 播放、导出全部正常（见下）。所以这个锁定是"求稳"，不是"新版跑不了"。

一次改动的完整验证口径（在真机装完跑，不是"页面能开就算过"）：

- 页面以 `app://local/index.html` 加载，窗口标题 `airverse`
- preload 桥 6 个方法齐全：`get` / `set` / `path` / `saveMedia` / `importMedia` / `exportFolder`
- `set()` 写入后 `get()` 读回内容一致，`notes.json` 落盘
- 媒体写入 `media/`，`app://local/media/<file>` 可读，MIME 正确，`Range: bytes=0-9` 返回 `206`
- 导出 Markdown 到指定目录、主题切换

这套检查写成了脚本，跟着仓库走：

```bash
# 1. 带着调试端口启动（用临时 userData，别指向正在用的数据目录）
airverse.exe --remote-debugging-port=9333 --user-data-dir=D:\temp\av-data

# 2. 另开一个终端
node scripts/smoke-cdp.js 9333 D:\temp\av-data
```

14 项全 PASS 才算过。1.0.2 的安装包、便携版、zip 三种产物都各跑过一遍。

## 目录结构

```
main.js              主进程：app:// 协议、IPC 存取、媒体落盘、CSP、Markdown 导出
preload.js           contextBridge，只向渲染进程暴露 6 个方法
index.html           页面骨架
assets/styles.css    全部样式
assets/sanitize.js   HTML 清洗器（当前是直通占位实现）
assets/vault.js      隐私空间内核封装（占位）
assets/src/*.js      界面与逻辑的源片段，按文件名顺序拼成一个 IIFE
assets/app.js        生成物：npm run build:app 的产物，不要手改
scripts/             构建脚本与冒烟测试
CONTRACTS.md         接口契约（数据格式、IPC、加密参数）
docs/                README 截图
```

界面代码拆成 `assets/src/` 下的五个片段，`npm run build:app` 把它们按顺序拼回一个 `<script>`。这么做不是为了"模块化"，是因为单文件 1,900 行没法多人并行改；拼接后运行语义和原来完全一致，依然没有打包器、没有运行时依赖。

渲染进程的安全设置是紧的：`contextIsolation: true`、`nodeIntegration: false`、没有 Node 权限；`app://` 协议对静态文件做了目录穿越校验；所有 `http(s)` 链接交给系统浏览器打开，不在应用内导航。

## 已知问题

- 只在 Windows 10 / 11 上验证过，macOS 和 Linux 没测
- 媒体文件不去重，同一张图粘两次就是两份
- 删除笔记不会回收 `media/` 里的孤儿文件
- `notes.json` 没有版本号字段，将来改结构需要另外写迁移
- 打包产物没有签名，第一次运行 Windows 会拦一次
- 卸载会删程序目录，不会删 `%APPDATA%\airverse` 里的笔记

## 许可证

[MIT](LICENSE)
