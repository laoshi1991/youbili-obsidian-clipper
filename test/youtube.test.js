// YouBili YouTube 解析模块单元测试（Node 环境，无依赖）。
// 运行：node test/youtube.test.js

const fs = require("fs");
const path = require("path");
const assert = require("assert");

// youtube.js 是给 content script 用的普通脚本（挂 globalThis），这里用 eval 加载。
eval(fs.readFileSync(path.join(__dirname, "..", "youtube.js"), "utf8"));
const Y = globalThis.YouBiliYouTube;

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

console.log("extractYouTubeVideoId");
test("watch?v= 提取", () => {
  assert.strictEqual(Y.extractYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
});
test("带其他参数的 watch URL", () => {
  assert.strictEqual(
    Y.extractYouTubeVideoId("https://www.youtube.com/watch?v=abc123XYZ_-&t=30s&list=xyz"),
    "abc123XYZ_-"
  );
});
test("shorts 路径提取", () => {
  assert.strictEqual(Y.extractYouTubeVideoId("https://www.youtube.com/shorts/abcdefghijk"), "abcdefghijk");
});
test("youtu.be 短链提取", () => {
  assert.strictEqual(Y.extractYouTubeVideoId("https://youtu.be/dQw4w9WgXcQ?t=1"), "dQw4w9WgXcQ");
});
test("非 YouTube 地址返回空", () => {
  assert.strictEqual(Y.extractYouTubeVideoId("https://www.bilibili.com/video/BV1xx411c7mD"), "");
  assert.strictEqual(Y.extractYouTubeVideoId("https://www.youtube.com/feed/subscriptions"), "");
});

console.log("parseYouTubePlayerResponse / normalizePlayerResponse");
const playerResponse = {
  videoDetails: {
    videoId: "dQw4w9WgXcQ",
    title: 'Never Gonna Give You Up "Official"',
    author: "Rick Astley",
    shortDescription: "0:00 Intro\n1:02 Verse\n1:23:45 Outro",
    lengthSeconds: "213",
    viewCount: "1000"
  },
  microformat: {
    playerMicroformatRenderer: {
      publishDate: "2009-10-25T06:57:33-07:00",
      uploadDate: "2009-10-25"
    }
  },
  captions: {
    playerCaptionsTracklistRenderer: {
      captionTracks: [
        {
          baseUrl: "https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en",
          name: { runs: [{ text: "English " }, { text: "(auto-generated)" }] },
          languageCode: "en",
          kind: "asr",
          vssId: ".en"
        },
        {
          baseUrl: "https://www.youtube.com/api/timedtext?lang=zh-Hans&v=dQw4w9WgXcQ",
          name: { simpleText: "中文（简体）" },
          languageCode: "zh-Hans",
          vssId: ".zh-Hans"
        }
      ]
    }
  }
};

test("从 HTML 提取（含字符串内花括号与转义）", () => {
  const tricky = {
    ...playerResponse,
    extra: 'brace } inside "string" and \\" escaped quote { '
  };
  const html =
    '<html><script>var ytInitialPlayerResponse = ' +
    JSON.stringify(tricky) +
    ';</script><script>var other = {};</script></html>';
  const parsed = Y.parseYouTubePlayerResponse(html);
  assert.ok(parsed);
  assert.strictEqual(parsed.videoDetails.videoId, "dQw4w9WgXcQ");
  assert.strictEqual(parsed.extra.includes("} inside"), true);
});

test("找不到 marker 时返回 null", () => {
  assert.strictEqual(Y.parseYouTubePlayerResponse("<html>consent page</html>"), null);
  assert.strictEqual(Y.parseYouTubePlayerResponse(""), null);
});

test("归一化轨道：名称、asr、baseUrl 原样保留", () => {
  const meta = Y.normalizePlayerResponse(playerResponse);
  assert.strictEqual(meta.videoId, "dQw4w9WgXcQ");
  assert.strictEqual(meta.title, 'Never Gonna Give You Up "Official"');
  assert.strictEqual(meta.author, "Rick Astley");
  assert.strictEqual(meta.uploadDate, "2009-10-25");
  assert.strictEqual(meta.durationSeconds, 213);
  assert.strictEqual(meta.tracks.length, 2);

  const asr = meta.tracks[0];
  assert.strictEqual(asr.id, "en");
  assert.strictEqual(asr.lan, "en");
  assert.strictEqual(asr.lanDoc, "English (auto-generated)");
  assert.strictEqual(asr.kind, "asr");
  assert.strictEqual(asr.subtitleUrl, "https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ&lang=en");

  const zh = meta.tracks[1];
  assert.strictEqual(zh.id, "zh-Hans");
  assert.strictEqual(zh.lanDoc, "中文（简体）");
  assert.strictEqual(zh.kind, "");
  assert.strictEqual(zh.subtitleUrl, "https://www.youtube.com/api/timedtext?lang=zh-Hans&v=dQw4w9WgXcQ");
});

test("无字幕视频 tracks 为空数组", () => {
  const meta = Y.normalizePlayerResponse({ videoDetails: { videoId: "x" } });
  assert.deepStrictEqual(meta.tracks, []);
  assert.strictEqual(Y.normalizePlayerResponse(null), null);
});

console.log("parseJson3Transcript");
test("常规解析：毫秒转秒、segs 拼接、过滤空行", () => {
  const json = {
    events: [
      { tStartMs: 0, dDurMs: 2000, segs: [{ utf8: "hello " }, { utf8: "world" }] },
      { tStartMs: 2000, dDurMs: 1500, segs: [{ utf8: "\n" }] },
      { tStartMs: 3500, dDurMs: 0, segs: [{ utf8: "second line\n" }] },
      { tStartMs: 5000 }
    ]
  };
  const body = Y.parseJson3Transcript(json);
  assert.deepStrictEqual(body, [
    { from: 0, to: 2, content: "hello world" },
    { from: 3.5, to: 3.5, content: "second line" }
  ]);
});

test("空响应返回空数组", () => {
  assert.deepStrictEqual(Y.parseJson3Transcript({}), []);
  assert.deepStrictEqual(Y.parseJson3Transcript(null), []);
});

console.log("parseYouTubeChapters");
test("从简介解析章节并计算 to", () => {
  const desc = "Some description\n\n0:00 Intro\n1:02 Verse - part one\n1:23:45 Outro\nnotes";
  const chapters = Y.parseYouTubeChapters(desc, 5025);
  assert.strictEqual(chapters.length, 3);
  assert.deepStrictEqual(chapters[0], { title: "Intro", from: 0, to: 62, source: "description" });
  assert.deepStrictEqual(chapters[1], { title: "Verse - part one", from: 62, to: 5025, source: "description" });
  assert.deepStrictEqual(chapters[2], { title: "Outro", from: 5025, to: 0, source: "description" });
});

test("少于 2 条时间戳不算章节", () => {
  assert.deepStrictEqual(Y.parseYouTubeChapters("0:00 only one", 100), []);
  assert.deepStrictEqual(Y.parseYouTubeChapters("no timestamps here", 100), []);
});

test("时间倒序/超时长时截断", () => {
  assert.deepStrictEqual(Y.parseYouTubeChapters("5:00 a\n2:00 b\n1:00 c", 100), []);
});

console.log("parseTimestampToSeconds");
test("m:ss / h:mm:ss / 非法输入", () => {
  assert.strictEqual(Y.parseTimestampToSeconds("0:00"), 0);
  assert.strictEqual(Y.parseTimestampToSeconds("1:23"), 83);
  assert.strictEqual(Y.parseTimestampToSeconds("1:23:45"), 5025);
  assert.strictEqual(Y.parseTimestampToSeconds("ab:cd"), -1);
  assert.strictEqual(Y.parseTimestampToSeconds(""), -1);
});

console.log("buildTrackUrl");
test("带/不带 query 的拼接", () => {
  assert.strictEqual(Y.buildTrackUrl("https://x/api/timedtext?lang=en"), "https://x/api/timedtext?lang=en&fmt=json3");
  assert.strictEqual(Y.buildTrackUrl("https://x/api/timedtext"), "https://x/api/timedtext?fmt=json3");
  assert.strictEqual(Y.buildTrackUrl(""), "");
});

console.log("parseTimedTextXml");
test("srv1 旧版 XML 解析（含实体转义）", () => {
  const xml = '<transcript><text start="0.48" dur="2.1">hello &amp; welcome</text><text start="2.7" dur="1.5">world</text></transcript>';
  assert.deepStrictEqual(Y.parseTimedTextXml(xml), [
    { from: 0.48, to: 2.58, content: "hello & welcome" },
    { from: 2.7, to: 4.2, content: "world" }
  ]);
});
test("srv3 新版 XML 解析（嵌套 <s> 标签）", () => {
  const xml = '<timedtext><body><p t="480" d="2100"><s>hello </s><s>there</s></p></body></timedtext>';
  assert.deepStrictEqual(Y.parseTimedTextXml(xml), [{ from: 0.48, to: 2.58, content: "hello there" }]);
});
test("srv3 属性顺序无关（d 在 t 前 / 缺 d / 含 XML 声明）", () => {
  const xml =
    '<?xml version="1.0" encoding="utf-8" ?><timedtext><body>' +
    '<p d="1500" t="0"><s>first</s></p>' +
    '<p t="1500"><s>second</s></p>' +
    '</body></timedtext>';
  assert.deepStrictEqual(Y.parseTimedTextXml(xml), [
    { from: 0, to: 1.5, content: "first" },
    { from: 1.5, to: 1.5, content: "second" }
  ]);
});
test("空串 / 非 XML 返回空数组", () => {
  assert.deepStrictEqual(Y.parseTimedTextXml(""), []);
  assert.deepStrictEqual(Y.parseTimedTextXml("consent page"), []);
});

console.log("decodeXmlEntities");
test("常见实体解码", () => {
  assert.strictEqual(Y.decodeXmlEntities("a&amp;b&lt;c&gt;d&quot;e&#39;f"), "a&b<c>d\"e'f");
  assert.strictEqual(Y.decodeXmlEntities("&#20013;&#25991;"), "中文");
});
test("YouTube 双重转义（&amp;#39; → '）与解码顺序", () => {
  assert.strictEqual(Y.decodeXmlEntities("that&amp;#39;s"), "that's");
  // 单链解码只剥一层：&amp;amp; → &amp;（与 defuddle 行为一致）
  assert.strictEqual(Y.decodeXmlEntities("&amp;amp;"), "&amp;");
  assert.strictEqual(Y.decodeXmlEntities("&#x4e2d;&#25991;"), "中文");
});

console.log("extractInnertubeClientVersion / extractTranscriptParams");
test("从 ytcfg 提取 clientVersion", () => {
  const html = 'ytcfg.set({"INNERTUBE_CONTEXT_CLIENT_VERSION":"2.20240827.01.00","OTHER":"x"});';
  assert.strictEqual(Y.extractInnertubeClientVersion(html), "2.20240827.01.00");
  assert.strictEqual(Y.extractInnertubeClientVersion("<html></html>"), "");
});
test("提取 getTranscriptEndpoint.params（含 \\u0026 转义）", () => {
  const html = '"getTranscriptEndpoint":{"params":"CgtsZWdhY3k&dHJhbnNjcmlwdA%3D%3D"}';
  assert.strictEqual(Y.extractTranscriptParams(html), "CgtsZWdhY3k&dHJhbnNjcmlwdA%3D%3D");
  assert.strictEqual(Y.extractTranscriptParams("<html></html>"), "");
});

console.log("parseGetTranscriptResponse");
test("递归解析 cueGroups（startMs + snippet.runs）", () => {
  const json = {
    actions: [
      {
        updateEngagementPanelAction: {
          content: {
            transcriptRenderer: {
              body: {
                transcriptBodyRenderer: {
                  cueGroups: [
                    {
                      transcriptCueGroupRenderer: {
                        cues: [
                          {
                            transcriptCueRenderer: {
                              cue: "never gonna give you up",
                              startMs: "1530",
                              durationMs: "4770",
                              startTimeText: { simpleText: "0:01" },
                              snippet: { runs: [{ text: "never gonna give you up" }] }
                            }
                          }
                        ]
                      }
                    },
                    {
                      transcriptCueGroupRenderer: {
                        cues: [
                          {
                            transcriptCueRenderer: {
                              startMs: "6300",
                              durationMs: "2000",
                              startTimeText: { simpleText: "0:06" },
                              snippet: { runs: [{ text: "never gonna " }, { text: "let you down" }] }
                            }
                          }
                        ]
                      }
                    }
                  ]
                }
              }
            }
          }
        }
      }
    ]
  };
  assert.deepStrictEqual(Y.parseGetTranscriptResponse(json), [
    { from: 1.53, to: 6.3, content: "never gonna give you up" },
    { from: 6.3, to: 8.3, content: "never gonna let you down" }
  ]);
});
test("startTimeText 兜底 + 相邻重复去重", () => {
  const json = {
    segments: [
      { transcriptSegmentRenderer: { startTimeText: { simpleText: "1:02" }, snippet: { runs: [{ text: "hello" }] } } },
      { transcriptSegmentRenderer: { startTimeText: { simpleText: "1:02" }, snippet: { runs: [{ text: "hello" }] } } },
      { transcriptSegmentRenderer: { startTimeText: { simpleText: "1:05" }, snippet: { simpleText: "world" } } }
    ]
  };
  assert.deepStrictEqual(Y.parseGetTranscriptResponse(json), [
    { from: 62, to: 62, content: "hello" },
    { from: 65, to: 65, content: "world" }
  ]);
});
test("空响应返回空数组", () => {
  assert.deepStrictEqual(Y.parseGetTranscriptResponse({}), []);
  assert.deepStrictEqual(Y.parseGetTranscriptResponse(null), []);
});

console.log("parseInnertubeChapters");
test("进度条 markersMap 章节解析", () => {
  const next = {
    playerOverlays: {
      playerOverlayRenderer: {
        decoratedPlayerBarRenderer: {
          decoratedPlayerBarRenderer: {
            playerBar: {
              multiMarkersPlayerBarRenderer: {
                markersMap: [
                  {
                    key: "DESCRIPTION_CHAPTERS",
                    value: {
                      chapters: [
                        { chapterRenderer: { title: { simpleText: "Intro" }, timeRangeStartMillis: 0 } },
                        { chapterRenderer: { title: { simpleText: "Main" }, timeRangeStartMillis: 62000 } },
                        { chapterRenderer: { title: { runs: [{ text: "Outro" }] }, timeRangeStartMillis: 502500 } }
                      ]
                    }
                  }
                ]
              }
            }
          }
        }
      }
    }
  };
  assert.deepStrictEqual(Y.parseInnertubeChapters(next), [
    { title: "Intro", from: 0, to: 62, source: "player-overlays" },
    { title: "Main", from: 62, to: 502.5, source: "player-overlays" },
    { title: "Outro", from: 502.5, to: 0, source: "player-overlays" }
  ]);
});
test("engagement panels 兜底（无进度条章节时）", () => {
  const next = {
    engagementPanels: [
      {
        engagementPanelSectionListRenderer: {
          content: {
            macroMarkersListRenderer: {
              contents: [
                {
                  macroMarkersListItemRenderer: {
                    title: { simpleText: "Part 1" },
                    timeDescription: { simpleText: "0:00" }
                  }
                },
                {
                  macroMarkersListItemRenderer: {
                    title: { simpleText: "Part 2" },
                    timeDescription: { simpleText: "1:30" }
                  }
                }
              ]
            }
          }
        }
      }
    ]
  };
  assert.deepStrictEqual(Y.parseInnertubeChapters(next), [
    { title: "Part 1", from: 0, to: 90, source: "engagement-panels" },
    { title: "Part 2", from: 90, to: 0, source: "engagement-panels" }
  ]);
});
test("无章节 / 少于 2 条返回空数组", () => {
  assert.deepStrictEqual(Y.parseInnertubeChapters({}), []);
  assert.deepStrictEqual(Y.parseInnertubeChapters(null), []);
  const single = {
    playerOverlays: {
      playerOverlayRenderer: {
        decoratedPlayerBarRenderer: {
          decoratedPlayerBarRenderer: {
            playerBar: {
              multiMarkersPlayerBarRenderer: {
                markersMap: [
                  {
                    value: {
                      chapters: [
                        { chapterRenderer: { title: { simpleText: "Only" }, timeRangeStartMillis: 0 } }
                      ]
                    }
                  }
                ]
              }
            }
          }
        }
      }
    }
  };
  assert.deepStrictEqual(Y.parseInnertubeChapters(single), []);
});

console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed > 0 ? 1 : 0);
