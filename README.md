# YouBili Obsidian Clipper

**中文** · [English](#english)

在 **B 站** 与 **YouTube** 视频页一键抓取字幕，保存为 Obsidian 笔记。基于 [Obsidian Web Clipper](https://github.com/obsidianmd/obsidian-clipper) 与 [Bilibili-Obsidian-Clipper](https://github.com/haixiong1997/Bilibili-Obsidian-Clipper) 二次开发迭代。

<table>
<tr>
<th>微信群 · 无限进步</th>
<th>作者小红书账号</th>
</tr>
<tr>
<td><img src="wechatgroup.png" width="180" alt="微信群二维码"></td>
<td><img src="followme.jpg" width="140" alt="小红书二维码"></td>
</tr>
</table>

## 功能亮点

- **双平台**：B 站视频页（多分P）与 YouTube（watch / shorts）
- **两种视图**（与 B 站体验一致）：
  - **字幕**：带时间轴的时间戳字幕
  - **全文**：无时间戳、按行拼接的全文文本
- **多语言轨道切换**：YouTube 区分人工字幕与「自动生成」（ASR）字幕
- **章节识别**：YouTube 结构化章节优先，视频简介时间戳兜底
- **完整笔记**：frontmatter 属性 + 视频嵌入 + 简介 + 章节 + 字幕正文
- **两种保存方式**：
  - **obsidian:// 协议**（默认）：免插件、免 API Key、免配置，内容经剪贴板调起 Obsidian 创建笔记
  - **Local REST API**：静默写入仓库（需在 Obsidian 安装 Local REST API 插件并填 Key）
- 复制完整 Markdown / 下载 SRT、TXT
- 字幕本地缓存，避免重复请求
- 扩展重载后已打开页面无需手动刷新（弹窗自动注入脚本）

## 安装（开发者模式）

```bash
git clone https://github.com/laoshi1991/youbili-obsidian-clipper.git
```

1. 打开 `chrome://extensions`，开启右上角「开发者模式」
2. 「加载已解压的扩展程序」→ 选择仓库目录
3. 建议同时开启「固定到工具栏」，方便随时调用

> 也可以在仓库页面的绿色 **Code** 按钮里选 **Download ZIP**，解压后按同样方式加载。

## 使用

**协议模式（默认，零配置）**：

1. 打开 B 站或 YouTube 视频页，点击扩展图标
2. 点击「刷新」抓取 → 选择字幕语言 → 切换「字幕 / 全文」视图
3. 点击「保存到 Obsidian」——首次会弹出「打开 Obsidian？」确认框，勾选「始终允许」后即可无感使用

**Local REST API 模式（静默写入）**：

1. 在 Obsidian 社区插件市场安装并启用 **Local REST API**
2. 插件设置中勾选 **Enable Non-encrypted (HTTP) Server**（默认 `http://127.0.0.1:27123`）
3. 复制 API Key，回到本插件设置页填写地址与 Key，先「测试连接」再保存
4. 在设置页把「保存方式」切换为 **Local REST API**

## 技术要点（YouTube）

- 字幕轨通过 innertube `youtubei/v1/player` 接口获取，按 **IOS → ANDROID → WEB** 三客户端依次尝试（不带 Cookie，对齐 [defuddle](https://github.com/kepano/defuddle) 的实现）；三客户端均失败才退回 watch 页 HTML 解析
- 字幕正文从 `timedtext` 的 srv3 / srv1 XML 解析：属性顺序无关的 `<p t="" d="">` 提取 + 链式 XML 实体解码（处理 YouTube 双重转义）
- 章节优先取 `youtubei/v1/next` 的结构化数据（进度条 markersMap），简介时间戳行兜底
- 全流程每一步的失败原因都会拼进弹窗错误信息，无需开控制台即可定位

## 测试

```bash
node test/youtube.test.js
node test/content-integration.test.js
```

41 项断言全部通过。

## 致谢

- [obsidianmd/obsidian-clipper](https://github.com/obsidianmd/obsidian-clipper)（Obsidian Web Clipper）— YouTube 字幕抓取方案
- [haixiong1997/Bilibili-Obsidian-Clipper](https://github.com/haixiong1997/Bilibili-Obsidian-Clipper) — B 站字幕抓取与整体交互

---

# English

**[中文](#youbili-obsidian-clipper)** · English

Clip subtitles from **Bilibili** and **YouTube** video pages into Obsidian notes with one click. Built on top of [Obsidian Web Clipper](https://github.com/obsidianmd/obsidian-clipper) and [Bilibili-Obsidian-Clipper](https://github.com/haixiong1997/Bilibili-Obsidian-Clipper).

<table>
<tr>
<th>WeChat Group</th>
<th>RED (Xiaohongshu)</th>
</tr>
<tr>
<td><img src="wechatgroup.png" width="180" alt="WeChat group QR code"></td>
<td><img src="followme.jpg" width="140" alt="Xiaohongshu QR code"></td>
</tr>
</table>

## Highlights

- **Two platforms**: Bilibili video pages (multi-part) and YouTube (watch / shorts)
- **Two views** (consistent with the Bilibili experience):
  - **Subtitles**: timestamped cues on a timeline
  - **Full text**: plain text without timestamps
- **Language track switching**: YouTube distinguishes manual captions from auto-generated (ASR) ones
- **Chapter detection**: structured YouTube chapters first, description timestamps as fallback
- **Complete notes**: frontmatter properties + embedded player + description + chapters + subtitle body
- **Two save methods**:
  - **obsidian:// protocol** (default): no plugin, no API key, no setup — content is passed via the clipboard
  - **Local REST API**: silent writes into your vault (requires the Local REST API community plugin + key)
- Copy full Markdown / download SRT, TXT
- Local subtitle caching to avoid repeated requests
- No manual page refresh needed after reloading the extension (the popup auto-injects scripts)

## Install (Developer Mode)

```bash
git clone https://github.com/laoshi1991/youbili-obsidian-clipper.git
```

1. Open `chrome://extensions` and enable **Developer mode**
2. Click **Load unpacked** and select the repo folder
3. Pin the extension to the toolbar for quick access

> You can also choose **Download ZIP** from the green **Code** button and load the unzipped folder the same way.

## Usage

**Protocol mode (default, zero config)**:

1. Open a Bilibili or YouTube video page and click the extension icon
2. Click **Refresh** → pick a subtitle language → switch between the **Subtitles / Full text** views
3. Click **Save to Obsidian** — the first time, allow the "Open Obsidian?" prompt (check "Always allow" for a seamless experience afterwards)

**Local REST API mode (silent writes)**:

1. Install and enable **Local REST API** from the Obsidian community plugins
2. Enable **Enable Non-encrypted (HTTP) Server** in its settings (default `http://127.0.0.1:27123`)
3. Copy the API key, fill in the address and key on this extension's settings page, run **Test connection**, then save
4. Switch **Save method** to **Local REST API** in the settings page

## Technical Notes (YouTube)

- Caption tracks come from the innertube `youtubei/v1/player` endpoint, trying clients in the order **IOS → ANDROID → WEB** (no cookies, aligned with [defuddle](https://github.com/kepano/defuddle)); the watch-page HTML path remains as a last-resort fallback
- Subtitles are parsed from `timedtext` srv3 / srv1 XML with attribute-order-independent extraction and chained XML entity decoding (YouTube double-escapes entities)
- Chapters come from structured `youtubei/v1/next` data (progress-bar markersMap) with description-timestamp fallback
- Failure details from every step are surfaced in the popup error message — no devtools needed

## Tests

```bash
node test/youtube.test.js
node test/content-integration.test.js
```

All 41 assertions pass.

## Credits

- [obsidianmd/obsidian-clipper](https://github.com/obsidianmd/obsidian-clipper) (Obsidian Web Clipper) — YouTube subtitle extraction approach
- [haixiong1997/Bilibili-Obsidian-Clipper](https://github.com/haixiong1997/Bilibili-Obsidian-Clipper) — Bilibili subtitle clipping and overall UX
