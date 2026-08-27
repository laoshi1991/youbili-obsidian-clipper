const el = {
  status: document.getElementById("status"),
  message: document.getElementById("message"),
  propTitle: document.getElementById("propTitle"),
  propUrl: document.getElementById("propUrl"),
  propCreated: document.getElementById("propCreated"),
  propTags: document.getElementById("propTags"),
  subtitleSelect: document.getElementById("subtitleSelect"),
  previewTabs: document.querySelectorAll("#previewTabs .tab"),
  preview: document.getElementById("preview"),
  refreshBtn: document.getElementById("refreshBtn"),
  copyBtn: document.getElementById("copyBtn"),
  downloadBtn: document.getElementById("downloadBtn"),
  sendBtn: document.getElementById("sendBtn"),
  settingsBtn: document.getElementById("settingsBtn"),
  versionBadge: document.getElementById("versionBadge")
};

let latestPayload = null;
const DEFAULT_SETTINGS = {
  downloadFormat: "srt",
  saveMethod: "protocol"
};

init().catch((error) => {
  setStatus(`初始化失败：${error.message}`);
});

async function init() {
  if (el.versionBadge) {
    el.versionBadge.textContent = `v${chrome.runtime.getManifest().version}`;
  }
  bindEvents();
  await refreshFromTab();
}

function bindEvents() {
  el.refreshBtn.addEventListener("click", async () => {
    await refreshFromTab();
  });

  el.copyBtn.addEventListener("click", async () => {
    const payload = await ensurePayload();
    if (!payload?.markdown) {
      setMessage("没有可复制内容，请先刷新。");
      return;
    }
    try {
      await navigator.clipboard.writeText(payload.markdown);
      setMessage("已复制完整 Markdown。");
    } catch (error) {
      setMessage(`复制失败：${error?.message || "无法访问剪贴板"}`);
    }
  });

  el.downloadBtn.addEventListener("click", async () => {
    const payload = await ensurePayload();
    const settings = await getSettingsFromRuntime();
    const format = normalizeDownloadFormat(settings?.downloadFormat || payload?.downloadFormat);
    const content =
      format === "txt" ? payload?.txt || payload?.subtitlePreview || "" : payload?.srt || "";
    if (!content) {
      setMessage("没有可下载字幕。");
      return;
    }
    const safeTitle = sanitizeFileName(payload.title || "video-subtitle");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeTitle}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setMessage(`已下载 ${format.toUpperCase()}。`);
  });

  el.sendBtn.addEventListener("click", async () => {
    setStatus("正在发送到 Obsidian...");
    const settings = await getSettingsFromRuntime();
    if (settings.saveMethod === "protocol") {
      await sendViaProtocol();
      return;
    }
    const resp = await sendToContent({ type: "popup-send-obsidian" });
    if (!resp?.ok) {
      setMessage(`发送失败：${resp?.error || "未知错误"}`);
    }
    render(resp?.payload || latestPayload);
  });

  el.subtitleSelect.addEventListener("change", async (event) => {
    const option = event.target.options[event.target.selectedIndex];
    const url = String(option?.value || "");
    if (!url) {
      return;
    }
    setStatus("正在切换字幕...");
    const resp = await sendToContent({
      type: "popup-select-subtitle",
      url,
      lang: String(option.dataset.lang || "unknown"),
      subtitleId: String(option.dataset.id || "")
    });
    if (!resp?.ok) {
      setMessage(`切换失败：${resp?.error || "未知错误"}`);
    }
    render(resp?.payload || latestPayload);
  });

  el.settingsBtn.addEventListener("click", async () => {
    await sendToRuntime({ type: "open-options" });
  });

  if (el.previewTabs) {
    el.previewTabs.forEach((tab) => {
      tab.addEventListener("click", async (e) => {
        const format = e.target.dataset.format || "list";
        el.previewTabs.forEach((t) => t.classList.remove("active"));
        e.target.classList.add("active");
        
        setStatus("正在切换格式...");
        const resp = await sendToContent({ type: "popup-change-format", format });
        if (!resp?.ok) {
          setMessage(`切换失败：${resp?.error || "未知错误"}`);
        }
        render(resp?.payload || latestPayload);
      });
    });
  }
}

async function refreshFromTab() {
  setStatus("正在抓取...");
  const resp = await sendToContent({ type: "popup-refresh" });
  if (!resp?.ok) {
    const errorText = formatContentError(resp?.error) || "请在 B 站或 YouTube 视频页使用。";
    setStatus(`抓取失败：${errorText}`);
  }
  render(resp?.payload || latestPayload);
}

// obsidian:// 协议保存：剪贴板写入放在 popup（有焦点 + 用户手势，权限最稳），
// URI 打开放在页面上下文（content script），与官方 Obsidian Web Clipper 同思路。
async function sendViaProtocol() {
  const payload = await ensurePayload();
  if (!payload?.markdown) {
    setMessage("没有可保存内容，请先刷新。");
    return;
  }

  let clipboardOk = false;
  try {
    await navigator.clipboard.writeText(payload.markdown);
    clipboardOk = true;
  } catch {
    clipboardOk = false;
  }

  const resp = await sendToContent({
    type: "popup-open-obsidian-protocol",
    clipboardOk,
    content: clipboardOk ? "" : payload.markdown
  });
  if (!resp?.ok) {
    setMessage(`发送失败：${resp?.error || "未知错误"}`);
  }
  render(resp?.payload || latestPayload);
}

async function ensurePayload() {
  if (latestPayload) {
    return latestPayload;
  }
  const resp = await sendToContent({ type: "popup-get-state" });
  if (resp?.ok && resp.payload) {
    latestPayload = resp.payload;
  }
  return latestPayload;
}

function render(payload) {
  if (!payload) {
    return;
  }
  latestPayload = payload;

  setStatus(payload.status || "准备就绪");
  setMessage(payload.message || "");

  setText(el.propTitle, payload.title || "-");
  setText(el.propUrl, payload.url || "-");
  setText(el.propCreated, new Date().toISOString().slice(0, 10));
  setText(el.propTags, payload.tags || "clippings");
  el.propTitle.title = payload.title || "";
  el.propUrl.title = payload.url || "";

  const options = payload.subtitleOptions || [];
  if (options.length === 0) {
    el.subtitleSelect.innerHTML = '<option value="">暂无字幕</option>';
    el.subtitleSelect.disabled = true;
  } else {
    el.subtitleSelect.innerHTML = options
      .map((item) => {
        const selected = item.selected ? "selected" : "";
        const aiTag = item.isAi
          ? (payload.site === "youtube" ? " [自动生成]" : " [AI]")
          : "";
        return `<option value="${escapeHtml(item.url)}" data-id="${escapeHtml(
          item.id || ""
        )}" data-lang="${escapeHtml(item.lang || "")}" ${selected}>${escapeHtml(
          `${item.lang || "unknown"}${aiTag}`
        )}</option>`;
      })
      .join("");
    el.subtitleSelect.disabled = false;
  }

  if (el.previewTabs && payload.subtitleFormat) {
    el.previewTabs.forEach((tab) => {
      if (tab.dataset.format === payload.subtitleFormat) {
        tab.classList.add("active");
      } else {
        tab.classList.remove("active");
      }
    });
  }

  el.preview.value = payload.subtitlePreview || "";
}

function setText(node, text) {
  node.textContent = String(text || "");
}

function setStatus(text) {
  el.status.textContent = String(text || "");
}

function setMessage(text) {
  el.message.textContent = String(text || "");
}

// content script 未注入（扩展刚装/刚更新，或页面早于扩展加载）时给出可操作提示
function formatContentError(message) {
  const text = String(message || "");
  if (text.includes("Receiving end does not exist")) {
    return "页面里没有插件脚本，请刷新页面（F5 / Cmd+R）后重试。";
  }
  return text;
}

function sanitizeFileName(value) {
  return String(value || "subtitle")
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function normalizeDownloadFormat(value) {
  return value === "txt" ? "txt" : "srt";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function getActiveTabId() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs?.[0]?.id || null;
}

async function sendToContent(message) {
  const tabId = await getActiveTabId();
  if (!tabId) {
    throw new Error("找不到当前标签页");
  }

  try {
    return await tabsSendMessage(tabId, message);
  } catch (error) {
    // content script 不在页面里（扩展刚重载、页面比扩展旧等）时，
    // 自动用 chrome.scripting 注入当前页对应脚本后重试一次，免去手动刷新。
    if (String(error.message || "").includes("Receiving end does not exist")) {
      setStatus("正在注入插件脚本...");
      const injected = await injectContentScripts(tabId);
      if (injected) {
        try {
          return await tabsSendMessage(tabId, message);
        } catch (retryError) {
          return contentSendFailed(retryError);
        }
      }
    }
    return contentSendFailed(error);
  }
}

function contentSendFailed(error) {
  setStatus("请在 B 站或 YouTube 视频页使用插件。");
  setMessage(formatContentError(error?.message));
  return { ok: false, error: error?.message, payload: latestPayload };
}

function tabsSendMessage(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (resp) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(resp);
    });
  });
}

// 按当前页站点注入对应的 content script 文件（与 manifest 声明一致）。
// 非支持站点返回 false（保持原有提示）。
async function injectContentScripts(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    const url = String(tab.url || "");
    let files = null;
    if (/^https:\/\/www\.youtube\.com\//.test(url)) {
      files = ["youtube.js", "content.js"];
    } else if (/^https:\/\/www\.bilibili\.com\/video\//.test(url)) {
      files = ["content.js"];
    }
    if (!files) {
      return false;
    }
    await chrome.scripting.executeScript({ target: { tabId }, files });
    await chrome.scripting
      .insertCSS({ target: { tabId }, files: ["content.css"] })
      .catch(() => {});
    return true;
  } catch (error) {
    console.warn("[BOC] inject content scripts failed:", error);
    return false;
  }
}

async function sendToRuntime(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (resp) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(resp);
    });
  });
}

async function getSettingsFromRuntime() {
  try {
    const resp = await sendToRuntime({ type: "get-settings" });
    if (!resp?.ok) {
      return { ...DEFAULT_SETTINGS };
    }
    return { ...DEFAULT_SETTINGS, ...(resp.settings || {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
