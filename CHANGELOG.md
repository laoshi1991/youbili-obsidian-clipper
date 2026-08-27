# CHANGELOG

| 时间 | 版本/提交 | 类型 | 变更内容 |
| --- | --- | --- | --- |
| 2026-08-27 14:32:02 | v1.00 | init | 新建 YouBili Obsidian Clipper：基于 xbili-obsidian-clipper v1.0.12（B站字幕抓取）集成 YouTube 字幕支持。新增 youtube.js 纯函数模块（watch 页 ytInitialPlayerResponse 解析、timedtext fmt=json3 解析、简介章节解析），content.js 增加站点分发与 YouTube 抓取流程，与 B 站一致的「字幕（时间轴）/ 全文（无时间戳）」双视图；全文拼接符按中英内容自适应；Markdown 笔记含 YouTube 嵌入 iframe 与 platform/video_id frontmatter；manifest 增加 youtube.com 匹配与权限；新增 24 个 Node 单元/集成测试（全部通过） |
