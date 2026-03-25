# 法国申根签证申请助手

帮助中国公民完成法国入境申根签证（短期旅游）申请的全流程工具，覆盖材料准备、表格填写、预约抢号、流程管理。

## 功能特性

- 📋 **材料准备** — 根据身份类型生成个性化材料清单，追踪准备进度，检查时效
- 📝 **表格填写** — 逐字段指导填写申根签证申请表，自动检查常见错误
- 🎯 **预约抢号** — 自动监控 TLScontact 预约系统，发现可用时段即时通知
- 📊 **流程管理** — 从规划到出签的9阶段全流程跟踪
- 📧 **智能提醒** — 材料时效预警、预约状态通知、阶段进度提醒

## 申请流程

```
行程规划 → 材料准备 → 表格填写 → 预约抢号 → 等待递签
    → 递签采指纹 → 审理中 → 出签结果 → 出行准备
```

## 技术栈

### 后端
- Node.js + Express + TypeScript
- SQLite (better-sqlite3)
- Puppeteer (TLScontact 预约监控)
- node-cron (定时检查)
- nodemailer (邮件通知)
- zod (数据校验)

## 项目结构

```
visa/
├── SKILL.md                 # AI Skill 定义（核心文档）
├── schengen-config.yaml     # 用户个人配置（需自行填写）
├── shared/
│   └── types.ts             # 共享类型定义
├── backend/
│   ├── src/
│   │   ├── app.ts           # 应用入口
│   │   ├── database.ts      # 数据库连接和初始化
│   │   ├── models/          # 数据模型
│   │   │   ├── Applicant.ts
│   │   │   ├── Application.ts
│   │   │   └── Appointment.ts
│   │   ├── services/        # 业务逻辑
│   │   │   ├── DocumentChecker.ts   # 材料检查
│   │   │   ├── FormHelper.ts        # 表格填写辅助
│   │   │   └── AppointmentMonitor.ts # 预约监控
│   │   └── jobs/            # 定时任务
│   │       └── appointmentCheck.ts
│   └── package.json
└── README.md
```

## 快速开始

### 1. 配置个人信息

复制并编辑配置文件：

```bash
cp schengen-config.example.yaml schengen-config.yaml
```

根据个人情况填写申请人信息、行程计划、预约偏好。

### 2. 安装依赖

```bash
cd backend
npm install
```

### 3. 配置环境变量

```bash
cp .env.example .env
```

编辑 `.env` 填写邮件通知等配置。

### 4. 启动服务

```bash
cd backend
npm run dev
```

## 作为 AI Skill 使用

将 `SKILL.md` 放置到 Cursor 的 skills 目录：

```
.cursor/skills/schengen-visa/SKILL.md
```

然后在对话中使用自然语言触发：
- "我想办法国签证"
- "材料准备到哪了"
- "帮我抢北京的号"
- "申请表第21题怎么填"

详细使用说明参见 [SKILL.md](./SKILL.md)。

## 支持的 TLScontact 中心

北京、上海、广州、成都、沈阳、武汉、济南、重庆、深圳、长沙、杭州、昆明、西安、南京、福州（共15个）

## 注意事项

- `schengen-config.yaml` 包含个人敏感信息，已在 `.gitignore` 中排除
- 预约监控功能仅检查可用时段并通知，不代替用户操作预约
- 签证政策和材料要求可能变化，请以法国使馆官方信息为准

## License

MIT
