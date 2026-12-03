(() => {
  const DEFAULT_PORT = 3489;

  async function boot() {
    const statusEl = document.getElementById("status");
    const errEl = document.getElementById("err");
    try {
      const theme = await window.magpie.ready;
      let port = DEFAULT_PORT;
      try {
        const opts = await window.magpie.options.get();
        const p = Number(opts?.port);
        if (Number.isInteger(p) && p >= 1 && p <= 65535) {
          port = p;
        }
      } catch {
        // use default port
      }

      const qs = new URLSearchParams();
      if (theme && typeof theme.dark === "boolean") {
        qs.set("dark", theme.dark ? "1" : "0");
      }
      if (theme && theme.lang) {
        qs.set("lang", String(theme.lang));
      }

      const base = window.magpie.service
        ? window.magpie.service.replace(/\/?$/, "/")
        : `http://127.0.0.1:${port}/`;

      const target = `${base}?${qs.toString()}`;
      if (statusEl) statusEl.textContent = "正在加载 GPT 账号导入助手…";
      window.location.replace(target);
    } catch (err) {
      if (errEl) {
        errEl.style.display = "block";
        errEl.textContent = `加载失败：${err?.message || err}`;
      }
    }
  }

  boot();
})();
