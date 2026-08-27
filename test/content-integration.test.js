// content.js 输出管线集成冒烟测试（Node 环境）。
// 通过最小化 stub 加载 content.js（init() 会因缺少真实 DOM 抛错，属预期），
// 然后直接调用函数声明（sloppy-mode 直接 eval 的函数声明会留在当前作用域）。
// 运行：node test/content-integration.test.js

const fs = require("fs");
const path = require("path");
const assert = require("assert");

global.location = { href: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" };
global.window = { setInterval: () => {}, setTimeout: (fn) => fn && fn, addEventListener: () => {} };
global.chrome = {
  runtime: { onMessage: { addListener: () => {} } },
  storage: { local: { get: async () => ({}), set: async () => {} } }
};
global.document = {
  getElementById: () => null,
  createElement: () => ({
    style: {},
    classList: { add() {}, remove() {} },
    appendChild() {},
    addEventListener() {},
    set innerHTML(v) {},
    set textContent(v) {}
  }),
  body: { appendChild() {} },
  querySelectorAll: () => [],
  querySelector: () => null
};

try {
  eval(fs.readFileSync(path.join(__dirname, "..", "content.js"), "utf8"));
} catch (error) {
  // init() 在 stub 环境必然失败（byId 找不到节点），不影响后续函数调用
  if (!/Missing node/.test(String(error.message))) {
    throw error;
  }
}

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`  ✗ ${name}`);
    console.error(`    ${error.message}`);
  }
}

const settings = {
  tags: "clippings,video",
  includeTimestampInBody: true,
  frontmatterFields: [
    "title",
    "url",
    "platform",
    "video_id",
    "bvid",
    "cid",
    "author",
    "upload_date",
    "subtitle_lang",
    "created",
    "tags"
  ]
};

const youtubeMeta = {
  site: "youtube",
  youtubeVideoId: "dQw4w9WgXcQ",
  bvid: "",
  cid: "",
  title: 'Never Gonna Give You Up "Official"',
  author: "Rick Astley",
  uploadDate: "2009-10-25",
  description: "0:00 Intro\n1:02 Verse",
  videoDuration: 213,
  selectedSubtitleLang: "English (auto-generated)",
  chapters: [
    { title: "Intro", from: 0, to: 62, source: "description" },
    { title: "Verse", from: 62, to: 0, source: "description" }
  ]
};

const body = [
  { from: 0, to: 2, content: "never gonna give you up" },
  { from: 2, to: 4, content: "never gonna let you down" },
  { from: 70, to: 72, content: "第二段中文歌词" }
];

console.log("detectSite");
test("站点识别", () => {
  assert.strictEqual(detectSite("https://www.youtube.com/watch?v=x"), "youtube");
  assert.strictEqual(detectSite("https://www.youtube.com/shorts/abc"), "youtube");
  assert.strictEqual(detectSite("https://www.bilibili.com/video/BV1xx"), "bilibili");
  assert.strictEqual(detectSite("https://www.youtube.com/"), "");
  assert.strictEqual(detectSite("https://www.youtube.com/results?search_query=x"), "");
  assert.strictEqual(detectSite("https://www.baidu.com/"), "");
});

console.log("buildMarkdown（YouTube）");
test("包含 YouTube 嵌入、platform/video_id、章节、时间轴字幕", () => {
  const md = buildMarkdown(youtubeMeta, body, settings, "list");
  assert.ok(md.includes("https://www.youtube.com/embed/dQw4w9WgXcQ"));
  assert.ok(!md.includes("player.bilibili.com"));
  assert.ok(md.includes('platform: "youtube"'));
  assert.ok(md.includes('video_id: "dQw4w9WgXcQ"'));
  assert.ok(md.includes("### Intro"));
  assert.ok(md.includes("`00:00` never gonna give you up"));
  assert.ok(md.includes("`01:10` 第二段中文歌词"));
  assert.ok(md.includes("## 字幕"));
});

test("全文模式：中英混合各自合理拼接", () => {
  const md = buildMarkdown(youtubeMeta, body, settings, "paragraph");
  assert.ok(md.includes("never gonna give you up never gonna let you down"));
  assert.ok(md.includes("第二段中文歌词"));
  assert.ok(!md.includes("`01:10`"));
});

console.log("buildMarkdown（B站回归）");
test("B 站仍走 bilibili 嵌入与 bvid 字段", () => {
  global.location.href = "https://www.bilibili.com/video/BV1xx411c7mD?p=2";
  const biliMeta = {
    site: "bilibili",
    bvid: "BV1xx411c7mD",
    aid: "753",
    cid: "1123",
    youtubeVideoId: "",
    title: "测试视频",
    author: "UP",
    uploadDate: "2024-01-01",
    description: "简介",
    videoDuration: 100,
    selectedSubtitleLang: "中文（自动生成）",
    chapters: []
  };
  const md = buildMarkdown(biliMeta, body, settings, "list");
  assert.ok(md.includes("player.bilibili.com/player.html?aid=753"));
  assert.ok(md.includes('platform: "bilibili"'));
  assert.ok(md.includes('bvid: "BV1xx411c7mD"'));
  global.location.href = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
});

console.log("SRT / TXT");
test("SRT 序号与时间格式", () => {
  const srt = buildSrt(body);
  assert.ok(srt.startsWith("1\n00:00:00,000 --> 00:00:02,000\nnever gonna give you up"));
  assert.ok(srt.includes("00:01:10,000 --> 00:01:12,000"));
});
test("TXT 列表模式带时间戳、全文模式不带", () => {
  const list = buildTxt(body, settings, "list");
  assert.ok(list.includes("00:00 never gonna give you up"));
  const para = buildTxt(body, settings, "paragraph");
  assert.ok(!para.includes("00:00"));
  assert.ok(para.includes("never gonna give you up"));
});

console.log("轨道排序与标注");
test("YouTube asr 轨道排在人工轨道之后且被识别为自动生成", () => {
  const tracks = [
    { id: "en", lan: "en", lanDoc: "English (auto-generated)", kind: "asr" },
    { id: "zh-Hans", lan: "zh-Hans", lanDoc: "中文（简体）", kind: "" }
  ];
  const sorted = [...tracks].sort((a, b) => subtitlePriority(a) - subtitlePriority(b));
  assert.strictEqual(sorted[0].id, "zh-Hans");
  assert.strictEqual(isAiSubtitle(tracks[0]), true);
  assert.strictEqual(isAiSubtitle(tracks[1]), false);
});
test("B站 ai- 轨道仍识别为 AI 字幕", () => {
  assert.strictEqual(isAiSubtitle({ lan: "ai-zh" }), true);
  assert.strictEqual(isAiSubtitle({ lan: "zh-CN" }), false);
});

console.log("buildObsidianProtocolUri");
test("剪贴板模式：file 编码 + clipboard 参数，无 vault 则省略", () => {
  const uri = buildObsidianProtocolUri({
    vault: "",
    file: "Clippings/Video/2026-08-27 标题.md",
    clipboardOk: true,
    content: ""
  });
  assert.strictEqual(
    uri,
    "obsidian://new?file=Clippings%2FVideo%2F2026-08-27%20%E6%A0%87%E9%A2%98.md&clipboard"
  );
});
test("带 vault + URL 兜底模式：vault/content 均编码", () => {
  const uri = buildObsidianProtocolUri({
    vault: "我的仓库",
    file: "note.md",
    clipboardOk: false,
    content: "# a & b\n中文"
  });
  assert.strictEqual(
    uri,
    "obsidian://new?file=note.md&vault=%E6%88%91%E7%9A%84%E4%BB%93%E5%BA%93&content=%23%20a%20%26%20b%0A%E4%B8%AD%E6%96%87"
  );
});
test("剪贴板可用时不内嵌 content（避免 URL 超长）", () => {
  const uri = buildObsidianProtocolUri({
    vault: "v",
    file: "n.md",
    clipboardOk: true,
    content: "很长的内容".repeat(1000)
  });
  assert.ok(!uri.includes("content="));
  assert.ok(uri.endsWith("&vault=v&clipboard"));
});

console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed > 0 ? 1 : 0);
