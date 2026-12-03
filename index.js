import { startHelperServer } from "./src/server.mjs";

const DEFAULT_PORT = 3489;
let activeServer = null;

/**
 * Magpie plugin entrypoint.
 * Starts the local loopback HTTP service used by `magpie.page.service`.
 * Respects `options.port` so non-page CLI hosts (e.g. `magpie plugin add/update`)
 * bind their own ephemeral port without colliding with the desktop app.
 */
export const GPTAccountHelper = async (_input, options = {}) => {
  const port =
    Number(options?.port) > 0 && Number(options?.port) <= 65535
      ? Number(options.port)
      : DEFAULT_PORT;

  if (activeServer) {
    try {
      activeServer.close();
    } catch {
      // ignore
    }
    activeServer = null;
  }

  // Try requested port; if transiently busy (e.g. host restart), retry briefly then fall back to ephemeral.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const started = await startHelperServer(port, {
        gatewayUrl: options?.gatewayUrl || "",
        magpieBin: options?.magpieBin || "",
      });
      activeServer = started.server;
      break;
    } catch (err) {
      if (err && err.code === "EADDRINUSE" && attempt < 4) {
        await new Promise((r) => setTimeout(r, 200));
        continue;
      }
      if (err && err.code === "EADDRINUSE") {
        const fallback = await startHelperServer(0, {
          gatewayUrl: options?.gatewayUrl || "",
          magpieBin: options?.magpieBin || "",
        });
        activeServer = fallback.server;
        break;
      }
      throw err;
    }
  }

  return {};
};

GPTAccountHelper.stop = () => {
  if (!activeServer) return Promise.resolve();
  const srv = activeServer;
  activeServer = null;
  return new Promise((resolve) => srv.close(() => resolve()));
};

export default GPTAccountHelper;
