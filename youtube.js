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
          subtitleUrl: buildTrackUrl(track?.baseUrl),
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

  globalThis.YouBiliYouTube = {
    extractYouTubeVideoId,
    parseYouTubePlayerResponse,
    normalizePlayerResponse,
    parseJson3Transcript,
    parseYouTubeChapters,
    parseTimestampToSeconds,
    buildTrackUrl
  };
})();
