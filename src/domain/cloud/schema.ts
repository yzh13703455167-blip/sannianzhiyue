/**
 * 建表脚本的唯一来源是 supabase/schema.sql。
 * 这里用 Vite 的 ?raw 把它原样打进前端，供「复制建表 SQL」按钮使用，
 * 避免文档里的 SQL 和 App 里显示的 SQL 出现两份、逐渐不一致。
 */
import sql from '../../../supabase/schema.sql?raw';

export const SETUP_SQL: string = sql;
