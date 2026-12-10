#!/usr/bin/env node
/**
 * 把 assets/src 下的片段按文件名顺序拼成 assets/app.js（同一个 IIFE，共享作用域）。
 *
 * 为什么不用打包器：这个项目的卖点之一是"没有构建步骤也能跑"。
 * 拼接只是把原本就在一个 <script> 里的代码按文件切开，运行语义完全不变；
 * 浏览器实际加载的仍然是 assets/app.js，一个普通的 <script src>。
 *
 * 用法：
 *   node scripts/build-app.js        # 生成 assets/app.js
 *   npm run build:app
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const srcDir = path.join(root, "assets", "src");
const outFile = path.join(root, "assets", "app.js");

const files = fs
  .readdirSync(srcDir)
  .filter((f) => f.endsWith(".js"))
  .sort();

if (!files.length) {
  console.error("assets/src 下没有 .js 片段");
  process.exit(1);
}

const body = files.map((f) => fs.readFileSync(path.join(srcDir, f), "utf8")).join("\n");
const out = `(function(){\n  "use strict";\n${body}\n})();\n`;

fs.writeFileSync(outFile, out, "utf8");
console.log("assets/app.js <- " + files.join(", "));
console.log(out.length + " chars");
