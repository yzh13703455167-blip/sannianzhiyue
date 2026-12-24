import { defineConfig } from 'vitest/config';

/**
 * 测试只覆盖纯逻辑（经验计算、境界推导、煞罡推进、存档校验、迁移、抢救），
 * 因此不加载 React 插件，也不需要 DOM 环境。
 *
 * ⚠️ 必须显式把变体固定为 main：
 * Vitest 的默认 mode 是 "test"，会自动加载仓库里的 .env.test，
 * 那会把应用切到「测试版」分支（不同的 STORAGE_KEY / SAVE_APP_ID）。
 * 但用户实际部署运行的是正式版，测试必须对着正式版配置跑。
 */
export default defineConfig({
  define: {
    'import.meta.env.VITE_APP_VARIANT': JSON.stringify('main'),
    __BUILD_ID__: JSON.stringify('test-build'),
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    env: {
      VITE_APP_VARIANT: 'main',
    },
    reporters: 'default',
  },
});
