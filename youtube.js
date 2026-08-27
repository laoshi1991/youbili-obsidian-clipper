// YouBili Obsidian Clipper - YouTube 字幕抓取纯函数模块。
// 不依赖 DOM / chrome API，方便用 Node 单测；通过 globalThis.YouBiliYouTube 暴露给 content.js。

(function () {
  "use strict";

  // 从 URL 提取 YouTube 视频 ID（watch?v= / shorts / youtu.be）。
  function extractYouTubeVideoId(url) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.replace(/^www\./, "").replace(/^m\./, "");
      if (host === "youtu.be") {
        const id = parsed.pathname.replace(/^\/+/, "").split("/")[0];
        return /^[\w-]{6,20}$/.test(id) ? id : "";
      }
      if (host !== "youtube.com") {
        return "";
      }
      const vParam = parsed.searchParams.get("v");
      if (vParam && /^[\w-]{6,20}$/.test(vParam)) {
        return vParam;
      }
      const shortsMatch = parsed.pathname.match(/^\/shorts\/([\w-]{6,20})/);
      if (shortsMatch) {
        return shortsMatch[1];
      }
      return "";
    } catch {
      return "";
    }
  }

  // 在 text[startIndex]（必须是 '{'）处做括号配对扫描，返回完整 JSON 字符串。
  // 需要处理字符串字面量与转义，避免 JSON 内部的 '}' 提前截断。
  function extractBalancedJson(text, startIndex) {
    if (startIndex < 0 || text[startIndex] !== "{") {
      return null;
    }
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = startIndex; i < text.length; i += 1) {
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          return text.slice(startIndex, i + 1);
        }
      }
    }
    return null;
  }

  // 从 watch 页 HTML 中提取 ytInitialPlayerResponse 并解析。
  // 解析失败或缺失时返回 null。
  function parseYouTubePlayerResponse(html) {
    const text = String(html || "");
    const marker = text.match(/ytInitialPlayerResponse\s*=\s*/);
    if (!marker || marker.index === undefined) {
      return null;
    }
    const braceStart = text.indexOf("{", marker.index + marker[0].length);
    const jsonText = extractBalancedJson(text, braceStart);
    if (!jsonText) {
      return null;
    }
    try {
      return JSON.parse(jsonText);
    } catch {
      return null;
    }
  }

  // captionTracks 轨道名：name.simpleText 或 name.runs[].text 拼接。
  function readTrackName(nameNode) {
    if (!nameNode || typeof nameNode !== "object") {
      return "";
    }
    if (typeof nameNode.simpleText === "string" && nameNode.simpleText.trim()) {
      return nameNode.simpleText.trim();
    }
    if (Array.isArray(nameNode.runs)) {
      return nameNode.runs
        .map((run) => String(run?.text || ""))
        .join("")
        .trim();
    }
    return "";
  }

  // timedtext baseUrl 追加 fmt=json3，返回结构化 JSON。
  function buildTrackUrl(baseUrl) {
    const url = String(baseUrl || "");
    if (!url) {
      return "";
    }
    return url + (url.includes("?") ? "&" : "?") + "fmt=json3";
  }

  // 把 ytInitialPlayerResponse 归一化成本插件统一的轨道/元信息结构。
  // 返回 { videoId, title, author, description, uploadDate, durationSeconds, tracks }。
  function normalizePlayerResponse(playerResponse) {
    if (!playerResponse || typeof playerResponse !== "object") {
      return null;
    }
    const details = playerResponse.videoDetails || {};
    const microformat = playerResponse.microformat?.playerMicroformatRenderer || {};
    const captionTracks =
      playerResponse.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];

    const tracks = (Array.isArray(captionTracks) ? captionTracks : [])
      .map((track) => {
        const languageCode = String(track?.languageCode || "").trim();
        const isAsr = track?.kind === "asr";
        const displayName = readTrackName(track?.name) || languageCode || "unknown";
        const vssId = String(track?.vssId || "").replace(/^\./, "");
        return {
          id: vssId || `${languageCode}${isAsr ? "-asr" : ""}`,
          lan: languageCode,
          lanDoc: displayName,
          // 保留 baseUrl 原样（不带 fmt 参数）：
          // innertube IOS/ANDROID 客户端的轨道 URL 直接 GET 返回 srv3 XML（defuddle 同款）。
          subtitleUrl: String(track?.baseUrl || ""),
          source: "youtube-timedtext",
          kind: isAsr ? "asr" : ""
        };
      })
      .filter((track) => track.subtitleUrl);

    return {
      videoId: String(details.videoId || ""),
      title: String(details.title || ""),
      author: String(details.author || ""),
      description: String(details.shortDescription || ""),
      uploadDate: String(microformat.publishDate || microformat.uploadDate || "").slice(0, 10),
      durationSeconds: Number(details.lengthSeconds || 0) || 0,
      tracks
    };
  }

  // 解析 timedtext fmt=json3 响应为 [{from, to, content}]（秒）。
  function parseJson3Transcript(json) {
    const events = Array.isArray(json?.events) ? json.events : [];
    const body = [];
    for (const event of events) {
      if (!Array.isArray(event?.segs)) {
        continue;
      }
      const text = event.segs
        .map((seg) => String(seg?.utf8 || ""))
        .join("")
        .replace(/\r?\n/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (!text) {
        continue;
      }
      const from = (Number(event.tStartMs) || 0) / 1000;
      const duration = (Number(event.dDurMs) || 0) / 1000;
      body.push({
        from,
        to: from + duration,
        content: text
      });
    }
    return body;
  }

  // "m:ss" / "h:mm:ss" / "mm:ss" → 秒；解析失败返回 -1。
  function parseTimestampToSeconds(value) {
    const parts = String(value || "").trim().split(":").map((part) => Number(part));
    if (parts.length < 2 || parts.length > 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
      return -1;
    }
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    return parts[0] * 60 + parts[1];
  }

  // 从视频简介里解析章节时间轴（YouTube 常见 "0:00 标题" 格式）。
  // 至少 2 条、时间单调递增且落在视频时长内才视为章节，避免误判。
  function parseYouTubeChapters(description, videoDurationSeconds) {
    const lines = String(description || "").split(/\r?\n/);
    const raw = [];
    const linePattern = /^\s*(?:[-*•]\s*)?((?:\d{1,2}:)?\d{1,3}:\d{2})\s*(?:[-–—>:)\]\.]|\s)+\s*(\S.*)$/;
    for (const line of lines) {
      const match = line.match(linePattern);
      if (!match) {
        continue;
      }
      const from = parseTimestampToSeconds(match[1]);
      const title = match[2].replace(/\s*[-–—:]\s*$/, "").trim();
      if (from < 0 || !title) {
        continue;
      }
      raw.push({ title, from });
    }

    if (raw.length < 2) {
      return [];
    }

    const duration = Number(videoDurationSeconds || 0);
    const limit = duration > 0 ? duration + 90 : Number.POSITIVE_INFINITY;
    const chapters = [];
    let lastFrom = -1;
    for (const item of raw) {
      if (item.from <= lastFrom || item.from >= limit) {
        break;
      }
      chapters.push({
        title: item.title,
        from: item.from,
        to: 0,
        source: "description"
      });
      lastFrom = item.from;
    }

    if (chapters.length < 2) {
      return [];
    }
    for (let i = 0; i < chapters.length; i += 1) {
      chapters[i].to = i + 1 < chapters.length ? chapters[i + 1].from : 0;
    }
    return chapters;
  }

  // —— timedtext XML 兜底解析（不依赖 DOMParser，纯字符串处理，可在 Node 测试） ——

  function decodeXmlEntities(text) {
    // 与 defuddle 同序：先 &amp; 再其余命名/数字实体，
    // 这样 YouTube 双重转义（如 &amp;#39;）会在一条链里解成 '。
    const safeFromCodePoint = (value, radix) => {
      const code = parseInt(value, radix);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    };
    return String(text || "")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&apos;/g, "'")
      .replace(/&#x([0-9a-fA-F]+);/g, (m, hex) => safeFromCodePoint(hex, 16))
      .replace(/&#(\d+);/g, (m, dec) => safeFromCodePoint(dec, 10));
  }

  // 解析 timedtext 无 fmt 参数时返回的 XML：
  // 旧版 srv1：<transcript><text start="0.48" dur="2.1">hello</text></transcript>
  // 新版 srv3：<timedtext><body><p t="480" d="2100"><s>hello</s></p></body></timedtext>
  // 属性顺序无关（t/d 位置可变），与 defuddle parseTranscriptXml 同思路。
  function parseTimedTextXml(text) {
    const xml = String(text || "").trim();
    if (!xml || !xml.startsWith("<")) {
      return [];
    }

    const body = [];

    const pPattern = /<p\s([^>]*)>([\s\S]*?)<\/p>/g;
    let match;
    while ((match = pPattern.exec(xml)) !== null) {
      const attrs = match[1];
      const tMatch = attrs.match(/(?:^|\s)t="(\d+)"/);
      if (!tMatch) {
        continue;
      }
      const from = Number(tMatch[1]) / 1000;
      const dMatch = attrs.match(/(?:^|\s)d="(\d+)"/);
      const duration = dMatch ? Number(dMatch[1]) / 1000 : 0;

      // 优先取 <s> 子元素文本，没有则剥掉全部标签
      let raw = "";
      const sPattern = /<s[^>]*>([^<]*)<\/s>/g;
      let sMatch;
      while ((sMatch = sPattern.exec(match[2])) !== null) {
        raw += sMatch[1];
      }
      if (!raw) {
        raw = match[2].replace(/<[^>]+>/g, "");
      }

      const content = decodeXmlEntities(raw).replace(/\s+/g, " ").trim();
      if (content) {
        body.push({ from, to: from + duration, content });
      }
    }
    if (body.length > 0) {
      return body;
    }

    const textPattern = /<text\s([^>]*)>([\s\S]*?)<\/text>/g;
    while ((match = textPattern.exec(xml)) !== null) {
      const startMatch = match[1].match(/(?:^|\s)start="([\d.]+)"/);
      if (!startMatch) {
        continue;
      }
      const from = Number(startMatch[1]) || 0;
      const durMatch = match[1].match(/(?:^|\s)dur="([\d.]+)"/);
      const content = decodeXmlEntities(match[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
      if (content) {
        body.push({ from, to: from + (durMatch ? Number(durMatch[1]) || 0 : 0), content });
      }
    }
    return body;
  }

  // —— innertube get_transcript 兜底（YouTube「显示转录」面板同款接口） ——

  // 从 watch 页 HTML 提取 INNERTUBE_CONTEXT_CLIENT_VERSION（ytcfg）。
  function extractInnertubeClientVersion(html) {
    const match = String(html || "").match(/INNERTUBE_CONTEXT_CLIENT_VERSION":"([\d.]+)"/);
    return match ? match[1] : "";
  }

  // 从 watch 页 HTML 提取现成的 getTranscriptEndpoint.params（含 & 等转义）。
  function extractTranscriptParams(html) {
    const match = String(html || "").match(/"getTranscriptEndpoint":\s*\{\s*"params":\s*"((?:[^"\\]|\\.)*)"/);
    if (!match) {
      return "";
    }
    try {
      return JSON.parse(`"${match[1]}"`);
    } catch {
      return "";
    }
  }

  // 读取单个 cue（transcriptCueRenderer / transcriptSegmentRenderer 两种形态）。
  function readTranscriptCue(renderer) {
    if (!renderer || typeof renderer !== "object") {
      return null;
    }
    let from = -1;
    const startMs = Number(renderer.startMs);
    if (Number.isFinite(startMs) && startMs >= 0) {
      from = startMs / 1000;
    } else if (renderer.startTimeText?.simpleText) {
      from = parseTimestampToSeconds(renderer.startTimeText.simpleText);
    }
    if (from < 0) {
      return null;
    }

    let content = "";
    if (Array.isArray(renderer.snippet?.runs)) {
      content = renderer.snippet.runs.map((run) => String(run?.text || "")).join("");
    } else if (typeof renderer.snippet?.simpleText === "string") {
      content = renderer.snippet.simpleText;
    } else if (typeof renderer.cue === "string") {
      content = renderer.cue;
    }
    content = content.replace(/\s+/g, " ").trim();
    if (!content) {
      return null;
    }

    const durationMs = Number(renderer.durationMs);
    return {
      from,
      to: from + (Number.isFinite(durationMs) && durationMs > 0 ? durationMs / 1000 : 0),
      content
    };
  }

  // 递归遍历 get_transcript 响应，收集所有 cue（对响应结构变化有韧性）。
  function parseGetTranscriptResponse(json) {
    const cues = [];

    const walk = (node) => {
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (!node || typeof node !== "object") {
        return;
      }
      const cue =
        readTranscriptCue(node.transcriptCueRenderer) ||
        readTranscriptCue(node.transcriptSegmentRenderer);
      if (cue) {
        cues.push(cue);
        return;
      }
      Object.values(node).forEach(walk);
    };

    walk(json);
    cues.sort((a, b) => a.from - b.from);

    // 去掉相邻重复（不同 panel 结构可能重复出现同一段）
    const unique = [];
    for (const cue of cues) {
      const last = unique[unique.length - 1];
      if (last && last.from === cue.from && last.content === cue.content) {
        continue;
      }
      unique.push(cue);
    }
    return unique;
  }

  // —— innertube /next 章节解析（defuddle 同款来源，比从简介猜时间戳可靠） ——

  // 章节起点排序、去重，to 取下一章的 from（最后一章 to 为 0，与简介章节一致）。
  function finalizeChapters(items) {
    items.sort((a, b) => a.from - b.from);
    const chapters = [];
    for (const item of items) {
      const last = chapters[chapters.length - 1];
      if (last && last.from === item.from) {
        continue;
      }
      chapters.push(item);
    }
    if (chapters.length < 2) {
      return [];
    }
    for (let i = 0; i < chapters.length; i += 1) {
      chapters[i].to = i + 1 < chapters.length ? chapters[i + 1].from : 0;
    }
    return chapters;
  }

  // 从 /next 响应解析章节：优先进度条 multiMarkersPlayerBarRenderer，
  // 其次「显示转录」engagement panels 的 macroMarkersListItemRenderer。
  function parseInnertubeChapters(data) {
    if (!data || typeof data !== "object") {
      return [];
    }

    const found = [];

    const markersMap =
      data.playerOverlays?.playerOverlayRenderer?.decoratedPlayerBarRenderer?.decoratedPlayerBarRenderer
        ?.playerBar?.multiMarkersPlayerBarRenderer?.markersMap;
    if (Array.isArray(markersMap)) {
      for (const entry of markersMap) {
        const chapters = entry?.value?.chapters;
        if (!Array.isArray(chapters)) {
          continue;
        }
        for (const chapter of chapters) {
          const renderer = chapter?.chapterRenderer;
          const title = String(renderer?.title?.simpleText || renderer?.title?.runs?.[0]?.text || "").trim();
          const startMs = Number(renderer?.timeRangeStartMillis);
          if (title && Number.isFinite(startMs) && startMs >= 0) {
            found.push({ title, from: startMs / 1000, to: 0, source: "player-overlays" });
          }
        }
      }
    }
    if (found.length > 0) {
      return finalizeChapters(found);
    }

    const panels = data.engagementPanels;
    if (Array.isArray(panels)) {
      for (const panel of panels) {
        const contents =
          panel?.engagementPanelSectionListRenderer?.content?.macroMarkersListRenderer?.contents;
        if (!Array.isArray(contents)) {
          continue;
        }
        for (const item of contents) {
          const renderer = item?.macroMarkersListItemRenderer;
          const title = String(renderer?.title?.simpleText || "").trim();
          const timeText = String(renderer?.timeDescription?.simpleText || "");
          if (!title || !timeText) {
            continue;
          }
          const from = parseTimestampToSeconds(timeText);
          if (from >= 0) {
            found.push({ title, from, to: 0, source: "engagement-panels" });
          }
        }
      }
    }
    return finalizeChapters(found);
  }

  globalThis.YouBiliYouTube = {
    extractYouTubeVideoId,
    parseYouTubePlayerResponse,
    normalizePlayerResponse,
    parseJson3Transcript,
    parseYouTubeChapters,
    parseTimestampToSeconds,
    buildTrackUrl,
    parseTimedTextXml,
    decodeXmlEntities,
    extractInnertubeClientVersion,
    extractTranscriptParams,
    parseGetTranscriptResponse,
    parseInnertubeChapters
  };
})();
