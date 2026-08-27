# CHANGELOG

| 时间 | 版本/提交 | 类型 | 变更内容 |
| --- | --- | --- | --- |
| 2026-08-27 14:49:33 | v1.02 | fix | 修复 YouTube 字幕拉取报「Unexpected end of JSON input」：timedtext 接口对直连请求返回 200 空体（YouTube 风控）。改为多策略兜底链：json3（带 Cookie）→ json3（无 Cookie）→ innertube get_transcript（与页面「显示转录」同接口，clientVersion/params 直接从 watch 页 HTML 提取）→ timedtext XML（srv1/srv3 正则解析，纯函数无 DOMParser 依赖）；youtube.js 新增 parseTimedTextXml/decodeXmlEntities/extractInnertubeClientVersion/extractTranscriptParams/parseGetTranscriptResponse（递归收集 cue，兼容 transcriptCueRenderer/transcriptSegmentRenderer 两种形态）；manifest 版本 1.0.2；测试增至 33 项全部通过 |
| 2026-08-27 14:44:05 | v1.01 | fix | 修复 YouTube 页面报「Could not establish connection. Receiving end does not exist」：原匹配规则只覆盖 /watch*，YouTube 是 SPA，从首页/搜索页点进视频不会重新注入 content script。改为整站匹配 https://www.youtube.com/*（非视频页保持待命，URL 监听器照常工作）；detectSite 对未知页面返回空并给出明确提示；popup 对「Receiving end does not exist」显示「请刷新页面后重试」的可操作提示；manifest 版本 1.0.1，测试同步更新（24 项全部通过） |
| 2026-08-27 14:32:02 | v1.00 | init | 新建 YouBili Obsidian Clipper：基于 xbili-obsidian-clipper v1.0.12（B站字幕抓取）集成 YouTube 字幕支持。新增 youtube.js 纯函数模块（watch 页 ytInitialPlayerResponse 解析、timedtext fmt=json3 解析、简介章节解析），content.js 增加站点分发与 YouTube 抓取流程，与 B 站一致的「字幕（时间轴）/ 全文（无时间戳）」双视图；全文拼接符按中英内容自适应；Markdown 笔记含 YouTube 嵌入 iframe 与 platform/video_id frontmatter；manifest 增加 youtube.com 匹配与权限；新增 24 个 Node 单元/集成测试（全部通过） |
