# 会议签到系统（云端版）

一个支持扫码签到的会议管理系统，数据存储在云端，支持多人异地同时签到。

## 功能

- 管理员创建会议活动，上传参会名单
- 系统生成签到二维码，参会者扫码签到
- 实时显示签到进度（应到/已签/未签）
- 支持代签、签到记录导出 Excel

## 部署

部署到 Railway 平台：
https://railway.app

1. Fork 或上传代码到 GitHub
2. 在 Railway 中关联 GitHub 仓库
3. Railway 自动检测 Node.js 项目并部署
4. 部署完成后访问 `https://xxx.railway.app`

## 技术栈

- 前端：HTML5 + Vanilla JS
- 后端：Node.js + Express
- 数据库：SQLite（由 Railway 持久化存储）
