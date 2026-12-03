(() => {
  const $ = (id) => document.getElementById(id);
  const session = document.querySelector('meta[name="gptfree-session"]')?.content || "";
  const formatName = { standard: "账号资料", mail_link: "含邮箱地址", access_token: "含访问令牌" };
  const progressName = {
    authorizing: "正在核验",
    added: "已导入",
    token_reused: "令牌已接入",
    token_expired: "令牌过期",
    token_needs_oauth: "需要重新授权",
    token_unverified: "需要验证",
    mail_link_ignored: "邮箱地址已记录",
    chatgpt_added: "已加入 ChatGPT 供应商",
    chatgpt_failed: "未同步到 ChatGPT",
    chatgpt_skipped: "缺少 ChatGPT 所需令牌",
    failed: "未完成",
  };
  let preview = null;
  let previewSource = "";
  let busy = false;
  let timer = null;
  let lastSeq = 0;
  const rowState = new Map();

  function message(text, error = false) {
    const node = $("notice");
    node.textContent = text;
    node.className = "notice" + (error ? " error" : "");
    node.classList.remove("hidden");
  }
  function hide(node, value) { $(node).classList.toggle("hidden", value); }
  function activeLineCount(text) {
    return String(text || "").split(/\r?\n/).filter((line) => {
      const value = line.trim();
      return value && !value.startsWith("#") && !value.startsWith("//");
    }).length;
  }
  function updateCount() {
    $("lineCount").textContent = activeLineCount($("pasteAccounts").value) + " 行";
    $("startButton").disabled = busy || !$("consent").checked || !$("pasteAccounts").value.trim();
  }
  async function api(route, data) {
    const options = {
      method: data === undefined ? "GET" : "POST",
      headers: { "X-GPTFree-Session": session },
      cache: "no-store",
      credentials: "omit",
    };
    if (data !== undefined) {
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(data);
    }
    let response;
    try { response = await fetch("api/" + route, options); }
    catch { throw new Error("本机服务暂时不可用，请重新打开导入页面。"); }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "请求未完成。");
    return result;
  }
  function setBusy(value) {
    busy = value;
    $("pasteAccounts").disabled = value;
    $("fileInput").disabled = value;
    $("selectFile").disabled = value;
    $("checkPaste").disabled = value;
    $("clearPaste").disabled = value;
    $("skipInvalid").disabled = value;
    $("consent").disabled = value;
    $("proxyInput").disabled = value;
    $("dropzone").classList.toggle("disabled", value);
    updateCount();
  }
  function cell(text) {
    const td = document.createElement("td");
    td.textContent = text == null ? "" : String(text);
    return td;
  }
  function renderRows(rows) {
    const body = $("previewRows");
    body.replaceChildren(...rows.map((row) => {
      const tr = document.createElement("tr");
      tr.append(cell(row.line), cell(row.email), cell(formatName[row.format] || row.format), cell(rowState.get(row.line) || "待处理"));
      return tr;
    }));
  }
  function renderPreview(data) {
    preview = data;
    $("counts").textContent = `${data.count} 条可导入 · ${data.duplicates} 条重复 · ${data.errors.length} 条待修正`;
    renderRows(data.rows || []);
    const validation = $("validation");
    validation.replaceChildren();
    if (data.errors.length) {
      const heading = document.createElement("strong");
      heading.textContent = "请修正这些行，或选择忽略错误行：";
      const list = document.createElement("ul");
      for (const error of data.errors.slice(0, 30)) {
        const item = document.createElement("li");
        item.textContent = `第 ${error.line} 行：${error.reason}`;
        list.append(item);
      }
      validation.append(heading, list);
    }
    hide("validation", data.errors.length === 0);
    hide("previewBox", false);
  }
  async function inspect() {
    const text = $("pasteAccounts").value;
    if (!text.trim()) { message("先粘贴账号文本，或选择一个 TXT 文件。", true); return false; }
    if (new TextEncoder().encode(text).length > 1024 * 1024) {
      message("这份清单超过 1 MiB，请拆成几批导入。", true); return false;
    }
    const wasBusy = busy;
    setBusy(true);
    try {
      const data = await api("preview", { text });
      previewSource = text;
      renderPreview(data);
      if (!data.count) message("没有识别到可导入的账号，请检查每行内容。", true);
      else if (data.errors.length) message("检查完成：有几行需要调整。", true);
      else message(`检查完成，共 ${data.count} 条可导入。`);
      return true;
    } catch (error) {
      message(error.message, true);
      return false;
    } finally { setBusy(wasBusy); }
  }
  function showEvent(entry) {
    const row = document.createElement("div");
    row.className = "event" + (entry.state === "failed" ? " failed" : "");
    const account = document.createElement("span");
    account.className = "event-account";
    account.textContent = `第 ${entry.line} 行 · ${entry.email || "账号"}`;
    const state = document.createElement("span");
    state.className = "event-state";
    state.textContent = progressName[entry.state] || entry.state;
    row.append(account, state);
    if (entry.reason) {
      const reason = document.createElement("span");
      reason.className = "event-reason";
      reason.textContent = entry.reason;
      row.append(reason);
    }
    $("events").prepend(row);
    if ($("events").children.length > 80) $("events").lastElementChild.remove();
    if (entry.line) rowState.set(entry.line, state.textContent);
  }
  function stopPolling() {
    if (timer) clearTimeout(timer);
    timer = null;
  }
  async function refreshStatus() {
    stopPolling();
    try {
      const info = await api("status");
      if (info.state === "idle") return;
      if (info.events?.length && info.events.at(-1).seq < lastSeq) {
        $("events").replaceChildren();
        lastSeq = 0;
      }
      for (const entry of info.events || []) {
        if (entry.seq > lastSeq) showEvent(entry);
      }
      if (info.events?.length) lastSeq = info.events.at(-1).seq;
      hide("progressBox", false);
      const total = Math.max(1, info.total || 0);
      const done = info.done || 0;
      const percent = Math.min(100, Math.round(done / total * 100));
      $("progressFill").style.width = percent + "%";
      $("progressTrack").setAttribute("aria-valuenow", String(percent));
      $("progressPercent").textContent = percent + "%";
      $("doneCount").textContent = String(done);
      $("addedCount").textContent = String(info.result?.added ?? info.added ?? 0);
      $("failedCount").textContent = String(info.result?.failed ?? info.failed ?? 0);
      $("progressCaption").textContent = ({
        running: "正在处理账号",
        completed: "这一批已处理完",
        canceled: "任务已停止",
        error: "任务没有完成",
      })[info.state] || "导入进度";
      if (info.state === "running") {
        setBusy(true);
        timer = setTimeout(refreshStatus, 900);
        return;
      }
      setBusy(false);
      $("cancelButton").classList.add("hidden");
      previewSource = "";
      if (info.state === "completed") {
        const count = info.result?.added ?? info.added ?? 0;
        const nativeCount = info.result?.chatgptAdded ?? 0;
        const nativeFailed = info.result?.chatgptFailed ?? 0;
        const nativeSkipped = info.result?.chatgptSkipped ?? 0;
        const syncNote = info.providerConnected === false ? " 本机服务尚未完成同步。" : "";
        const nativeNote = nativeFailed || nativeSkipped
          ? ` ChatGPT 供应商：加入 ${nativeCount}，失败 ${nativeFailed}，凭证不足跳过 ${nativeSkipped}。`
          : ` ${nativeCount} 个也已加入 Magpie 的 ChatGPT 供应商。`;
        message(`处理完成：${count} 个账号已导入。${nativeNote}${syncNote}`);
      } else {
        message(info.message || "任务已结束；可调整清单后再试。", info.state !== "canceled");
      }
      if (preview?.rows) renderRows(preview.rows);
    } catch (error) {
      message(error.message, true);
      if (/session expired|会话已过期/i.test(error.message)) setTimeout(() => location.reload(), 300);
    }
  }
  async function beginImport() {
    if (busy) return;
    if (!$("consent").checked) { message("确认账号管理权限后才能开始。", true); return; }
    const text = $("pasteAccounts").value;
    if (text !== previewSource || !preview) {
      if (!await inspect()) return;
    }
    if (!preview?.count) { message("没有可导入的账号。", true); return; }
    if (preview.errors.length && !$("skipInvalid").checked) {
      message("清单中还有格式错误，请修正或勾选忽略错误行。", true);
      $("validation").scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setBusy(true);
    lastSeq = 0;
    rowState.clear();
    $("events").replaceChildren();
    $("cancelButton").classList.remove("hidden");
    $("progressFill").style.width = "0%";
    $("progressPercent").textContent = "0%";
    hide("progressBox", false);
    try {
      await api("start", {
        mode: "pool",
        consent: true,
        skipInvalid: $("skipInvalid").checked,
        proxy: $("proxyInput").value.trim(),
      });
      message("任务已开始；可以在下方查看每条账号的处理结果。");
      await refreshStatus();
    } catch (error) {
      setBusy(false);
      $("cancelButton").classList.add("hidden");
      message(error.message, true);
    }
  }
  async function cancelImport() {
    $("cancelButton").disabled = true;
    try {
      await api("cancel", {});
      message("已请求停止，当前步骤结束后会停下。");
    } catch (error) {
      message(error.message, true);
      $("cancelButton").disabled = false;
    }
  }
  async function readFile(file) {
    if (!file || busy) return;
    if (file.size > 1024 * 1024) { message("文件超过 1 MiB，请拆分后导入。", true); return; }
    if (!/\.txt$/i.test(file.name) && file.type !== "text/plain") { message("请选择 TXT 文本文件。", true); return; }
    const text = await file.text();
    $("pasteAccounts").value = text;
    $("fileName").textContent = `${file.name} · ${activeLineCount(text)} 行已载入`;
    updateCount();
    await inspect();
  }
  function bindEvents() {
    $("pasteAccounts").addEventListener("input", () => {
      updateCount();
      if (previewSource && previewSource !== $("pasteAccounts").value) hide("previewBox", true);
    });
    $("selectFile").addEventListener("click", (event) => { event.stopPropagation(); $("fileInput").click(); });
    $("dropzone").addEventListener("click", (event) => {
      if (!busy && event.target !== $("selectFile")) $("fileInput").click();
    });
    $("dropzone").addEventListener("keydown", (event) => {
      if (["Enter", " "].includes(event.key) && !busy) { event.preventDefault(); $("fileInput").click(); }
    });
    $("fileInput").addEventListener("change", (event) => {
      readFile(event.target.files?.[0]);
      event.target.value = "";
    });
    $("dropzone").addEventListener("dragover", (event) => { event.preventDefault(); $("dropzone").classList.add("dragging"); });
    $("dropzone").addEventListener("dragleave", () => $("dropzone").classList.remove("dragging"));
    $("dropzone").addEventListener("drop", (event) => {
      event.preventDefault();
      $("dropzone").classList.remove("dragging");
      readFile(event.dataTransfer.files?.[0]);
    });
    $("checkPaste").addEventListener("click", inspect);
    $("clearPaste").addEventListener("click", () => {
      $("pasteAccounts").value = "";
      $("fileName").textContent = "也可以直接把内容粘贴到下面";
      preview = null;
      previewSource = "";
      hide("previewBox", true);
      updateCount();
      message("输入内容已清除。");
    });
    $("consent").addEventListener("change", updateCount);
    $("skipInvalid").addEventListener("change", () => updateCount());
    $("startButton").addEventListener("click", beginImport);
    $("cancelButton").addEventListener("click", cancelImport);
  }
  async function init() {
    bindEvents();
    updateCount();
    try {
      const draft = await api("draft");
      if (draft.hasDraft) {
        $("pasteAccounts").value = draft.text || "";
        $("fileName").textContent = `${draft.filename || "已选文本文件"} · ${draft.validCount} 条可用`;
        updateCount();
        await inspect();
      }
      await refreshStatus();
    } catch (error) { message(error.message, true); }
  }
  init();
})();
