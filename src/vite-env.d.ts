/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 应用变体：未设置 = 正式版，'test' = 测试版 */
  readonly VITE_APP_VARIANT?: 'main' | 'test';
  /** 云端存档：Supabase 项目地址（可选，留空则在应用里手动填写） */
  readonly VITE_SUPABASE_URL?: string;
  /** 云端存档：Supabase anon public key（公开密钥，可安全打包进前端） */
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** 构建时由 Vite 注入的时间戳（ISO 字符串） */
declare const __BUILD_ID__: string;
