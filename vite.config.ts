import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { MEMOIR_BUCKET } from "./src/data/memoirContent";

/**
 * 同一套源码产出两份互不干扰的应用：
 *   vite / vite build                     → 正式版（dist，5183 / 4183）
 *   vite --mode test / vite build --mode test → 测试版（dist-test，5184 / 4184）
 *
 * .env.test 里的 VITE_APP_VARIANT=test 会让源码切换到测试版分支
 * （独立存档 key、独立存档标识、多出测试面板）。
 */
export default defineConfig(({ mode }) => {
  const isTest = mode === "test";
  const localEnv = loadEnv(mode, decodeURIComponent(new URL(".", import.meta.url).pathname), "REALM_");
  const accountTarget = localEnv.REALM_ACCOUNT_PROXY;
  const MEMOIR_PROJECT = localEnv.REALM_MEMOIR_PROJECT;

  return {
    plugins: [
      react(),
      {
        name: "realm-test-manifest",
        transformIndexHtml: {
          order: "pre",
          handler: (html) =>
            isTest
              ? html.replace('href="./manifest.webmanifest"', 'href="./manifest-test.webmanifest"')
              : html,
        },
      },
    ],
    // 构建时间戳：存档页会显示出来，方便确认手机有没有更新到最新版
    define: {
      __BUILD_ID__: JSON.stringify(new Date().toISOString()),
    },
    // 使用相对路径，便于部署到任意静态目录 / 从文件系统预览
    base: "./",
    server: {
      host: "127.0.0.1",
      port: isTest ? 5184 : 5183,
      proxy: {
        ...(!isTest && MEMOIR_PROJECT && {
          "^/memoir-content(?:\\?|$)": {
            target: MEMOIR_PROJECT,
            changeOrigin: true,
            rewrite: (path: string) => "/rest/v1/realm_memoirs" + path.slice("/memoir-content".length),
          },
          "^/announcement-content(?:\\?|$)": {
            target: MEMOIR_PROJECT,
            changeOrigin: true,
            rewrite: (path: string) => "/rest/v1/realm_announcements" + path.slice("/announcement-content".length),
          },
          "/memoir-images/": {
            target: MEMOIR_PROJECT,
            changeOrigin: true,
            rewrite: (path: string) => `/storage/v1/object/public/${MEMOIR_BUCKET}/${path.slice("/memoir-images/".length)}`,
          },
        }),
        "/api": accountTarget ? {
          target: accountTarget,
          changeOrigin: true,
          rewrite: path => `/functions/v1/realm-api${path.slice(4)}`,
        } : "http://127.0.0.1:5190",
      },
    },
    preview: {
      host: "127.0.0.1",
      port: isTest ? 4184 : 4183,
    },
    build: {
      target: "es2020",
      outDir: isTest ? "dist-test" : "dist",
      rollupOptions: {
        input: {
          main: decodeURIComponent(
            new URL("./index.html", import.meta.url).pathname,
          ),
          avatarPreview: decodeURIComponent(
            new URL("./avatar-preview.html", import.meta.url).pathname,
          ),
        },
      },
    },
  };
});
