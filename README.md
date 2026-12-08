# airverse

一个不联网的本地笔记应用，Windows 桌面端，Electron 打包。

*A lightweight, fully local note-taking app. No account, no cloud, no telemetry.*

Windows 10 / 11 · Electron 45 · 零运行时依赖 · MIT

下载见 [Releases](https://github.com/windincalm/airverse/releases)：`airverse-1.0.1-portable.exe` 单文件免安装，双击就能用。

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
npm run dist:portable  # 单文件免安装 exe
```

`build.files` 是白名单，只打运行时需要的 6 个文件。`docs/` 和截图不会进包。

产物没有代码签名，Windows SmartScreen 会拦一次，点"更多信息 → 仍要运行"。

没配 NSIS 安装包：electron-builder 26 生成安装包前要先跑一个"吐卸载器"的中间包，这一步在部分 Windows 环境上会失败（退出码 2，卸载器写不出来）。想要安装包就自定义 `nsis` 脚本绕开这段。

## 目录结构

```
main.js        主进程：app:// 协议、IPC 存取、媒体落盘、Markdown 导出
preload.js     contextBridge，只向渲染进程暴露 6 个方法
index.html     全部界面与逻辑，CSS/JS 内联，无框架、无构建步骤
icon.ico       应用图标（Windows）
icon.png       应用图标（预览用）
docs/          README 截图
```

渲染进程的安全设置是紧的：`contextIsolation: true`、`nodeIntegration: false`、没有 Node 权限；`app://` 协议对静态文件做了目录穿越校验；所有 `http(s)` 链接交给系统浏览器打开，不在应用内导航。

## 已知问题

- 只在 Windows 10 / 11 上验证过，macOS 和 Linux 没测
- 媒体文件不去重，同一张图粘两次就是两份
- 删除笔记不会回收 `media/` 里的孤儿文件
- `notes.json` 没有版本号字段，将来改结构需要另外写迁移
- 打包产物没有签名，也没有安装程序，只有免安装版

## 许可证

[MIT](LICENSE)
