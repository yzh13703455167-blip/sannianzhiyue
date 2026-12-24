# 三年之约 · 专注计时

把每一段学习时间换成经验值。选择学习分类，开启专注计时，结束后回看投入的时间、当前等级和下一阶段目标。

[访问线上站点](https://sannianzhiyue.netlify.app/) · 本仓库使用独立的示例内容和几何图标，未打包线上角色图、故事配图、对白或用户存档。

## 本机运行

建议使用 Node.js 24。安装依赖后启动 Vite，默认地址为 [127.0.0.1:5183](http://127.0.0.1:5183/)。

```sh
npm ci
npm run dev
```

本地计时和进度记录不需要线上密钥。需要本地账号接口时，可另开一个终端运行 `npm run dev:accounts`，由 PGlite 在 `.local-data/` 保存开发数据。它不连接线上账号。清除浏览器数据前请先备份存档。

## 功能与结构

- [等级与经验](src/data/realms.ts) 定义 103 阶成长曲线，按累计经验确定当前阶段。
- [专注统计](src/domain/focusStats.ts) 汇总学习分类与时长。
- [阶段记录](src/data/realmStories.ts) 根据进度生成本地示例卡片，可替换为自己编写的内容。
- [存档模块](src/domain/cloud) 提供可选的云存档逻辑。云端服务、公告和自定义内容需要自行部署，示例设置见 [.env.example](.env.example)。请勿把服务端密钥写入 VITE_ 开头的变量。

## 检查与构建

| 命令 | 用途 |
| --- | --- |
| `npm test` | 检查等级、计时、数据迁移、存档及示例卡片 |
| `npm run test:accounts` | 在本地临时数据库中验证账号和会话 |
| `npm run test:sql` | 验证排行榜和好友相关的数据库逻辑 |
| `npm run build` | 运行类型检查并输出静态文件到 dist |
| `npm run preview` | 在本机预览构建结果 |
