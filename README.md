# YouBili Obsidian Clipper

在 **B 站** 和 **YouTube** 视频页抓取字幕，预览后一键保存到 Obsidian。基于 [Bilibili-Obsidian-Clipper](https://github.com/haixiong1997/Bilibili-Obsidian-Clipper) 集成 YouTube 字幕支持。

## 功能

- 支持 B 站视频页（多分P）与 YouTube watch / shorts 页
- 字幕语言轨道选择（YouTube 区分人工字幕与「自动生成」ASR 字幕）
- 两种视图，与 B 站体验一致：
  - **字幕**：带时间轴的时间戳字幕
  - **全文**：无时间戳、按行拼接的全文文本
- 输出 Markdown（含 frontmatter、视频嵌入 iframe、简介、章节、字幕正文）、SRT、TXT
- 通过 Obsidian Local REST API 一键写入 vault；也可复制 / 下载
- 字幕本地缓存，避免重复请求

## 安装（开发者模式）

1. 打开 `chrome://extensions`，开启「开发者模式」
2. 「加载已解压的扩展程序」→ 选择本目录

## 使用

1. 在设置页配置 Obsidian **Local REST API** 地址与 API Key（社区插件市场安装，勾选 HTTP Server，默认 `http://127.0.0.1:27123`）
2. 打开 B 站或 YouTube 视频页，点击扩展图标
3. 点击「刷新」抓取 → 选择语言 → 切换「字幕 / 全文」视图 → 「保存到 Obsidian」

## 技术说明（YouTube）

- 在 YouTube 页面内同源请求 `watch` 页 HTML，解析 `ytInitialPlayerResponse` 获取 `captionTracks`（与 SPA 站内跳转状态无关，始终为当前视频）
- 请求 `timedtext ... &fmt=json3` 获取结构化字幕，归一化为与 B 站一致的 `{from, to, content}` 时间轴
- 章节从视频简介的时间戳行解析（`0:00 标题` 格式）

## 测试

```bash
node test/youtube.test.js
```
