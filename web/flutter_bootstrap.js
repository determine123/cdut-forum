// 成理校内论坛 · Flutter Web 引导（强制使用本地 CanvasKit，避免访问 Google CDN）
{{flutter_js}}
{{flutter_build_config}}

_flutter.loader.load({
  config: {
    canvasKitBaseUrl: "canvaskit/",
    // 禁用 Flutter 自带 Service Worker（改用我们自己的 web/sw.js 离线壳，避免启动超时卡住）
    serviceWorkerSettings: { serviceWorkerVersion: null },
  },
  onEntrypointLoaded: async function (engineInitializer) {
    const appRunner = await engineInitializer.initializeEngine();
    await appRunner.runApp();
    if (window.__cdutRemoveSplash) window.__cdutRemoveSplash();
  },
});
