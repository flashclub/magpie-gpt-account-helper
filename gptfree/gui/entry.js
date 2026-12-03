(async () => {
  const status = document.querySelector("#state");
  let pendingAction = "";
  try {
    if (typeof magpie.onAction === "function") {
      magpie.onAction((data) => {
        if (typeof data?.id === "string" && ["batch-import", "manage-pool"].includes(data.id))
          pendingAction = data.id;
      });
    }
    await magpie.ready;
    const options = await magpie.options.get();
    if (!pendingAction) await new Promise((resolve) => setTimeout(resolve, 40));
    const port = Number(options?.port) || 37987;
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535)
      throw new Error("服务端口设置无效");
    const base = magpie.service || ("http://127.0.0.1:" + port + "/");
    const target = new URL("ui", base);
    if (target.protocol !== "http:" && target.protocol !== "https:")
      throw new Error("本机服务地址无效");
    if (pendingAction) target.hash = "action=" + pendingAction;
    setTimeout(() => {
      const node = document.querySelector("#state");
      if (!node) return;
      node.textContent = "服务仍未响应。确认插件已启用后再试一次。";
      if (!document.querySelector("#retry")) {
        const retry = document.createElement("button");
        retry.id = "retry";
        retry.type = "button";
        retry.textContent = "重新连接";
        retry.addEventListener("click", () => location.reload());
        node.parentNode.append(retry);
      }
    }, 6000);
    location.replace(target.href);
  } catch (error) {
    status.textContent = error?.message || "无法连接本机服务。检查插件开关和端口设置。";
  }
})();
