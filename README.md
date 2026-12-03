# 田间巡检记录助手

农技员在田间进行作物长势巡检、病虫害调查和农事记录，支持离线拍摄、GPS定位标记和恢复草稿，返回工作站后同步上传巡检成果。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 地块档案 | `plot` | 地块 | 地块编号、种植作物、播种日期 |
| 田间巡检 | `inspection` | 巡检记录 | 巡检日期、作物阶段、长势评分 |
| 病虫害记录 | `pest` | 虫害记录 | 发现日期、病虫种类、发生程度 |
| 植保措施 | `treatment` | 防治记录 | 药剂名称、施药用量、施用日期 |
| 施肥管理 | `fertilizer` | 施肥记录 | 肥料名称、施肥方式、用量公斤 |
| 灌溉记录 | `irrigation` | 浇灌记录 | 灌溉方式、水量立方、灌溉日期 |
| 生长监测 | `growth` | 监测数据 | 株高厘米、叶片数量、果穗状态 |
| 播种记录 | `sowing` | 播种档案 | 种子品种、播种方式、播种密度 |
| 土壤检测 | `soil` | 检测报告 | 取样地点、pH值、有机质 |
| 土样补采办理 | `soil_resample` | 补采通知/派发单/化验单 | 计划缺项、结果分类、补采通知、迟到证据核对、确认人、归属追溯 |
| 收割测产 | `harvest` | 测产记录 | 地块编号、理论亩产、实际亩产 |
| 离线草稿 | `draft` | 草稿箱 | 草稿类型、创建时间、最后编辑 |
| 同步队列 | `sync_queue` | 待同步 | 记录类型、数据大小、创建时间 |
| 设备管理 | `equipment` | 设备档案 | 设备名称、设备型号、购置日期 |
| 任务派发 | `task_assign` | 巡检任务 | 任务内容、执行人员、截止日期 |
| GPS标点 | `marker` | 坐标标记 | 经度坐标、纬度坐标、标记描述 |
| 影像相册 | `photo_album` | 照片记录 | 拍摄时间、拍摄地点、影像描述 |
| 总结报告 | `report` | 巡检报告 | 报告周期、覆盖地块、问题汇总 |
| 离线缓存 | `offline_cache` | 缓存数据 | 数据模块、缓存时间、数据大小 |

## 土样补采办理（土壤检测手机端续办）

入口：侧边导航「土样补采」，或手机移动入口 `/desk/index.html` 顶部的「进入土样补采办理」卡片；路由 `/soil_resample`（`/soil-resample` 会重定向过来）。页面为移动优先的单页办理台，业务规则集中在
`frontend/src/domain/soil-resample.ts` 与 `frontend/src/api/soil-resample-service.ts`，界面在
`frontend/src/views/SoilResampleView.vue`，数据持久化在独立键 `field-patrol:soil-resample:v1`；
派发单会同步镜像一条 `task_assign`（任务派发）记录，带「关联补采通知」「缺样原因」字段。

办理规则与题目验收要点一一对应：

1. **三类特殊结果分别记录**：手机录入时「零值」规范值恒为 `0`（展示 `0`，填非零会被拒）；
   「低于检出限」保留检出限、规范值为 `null`、展示 `<检出限>`，绝不写成 0；
   「没有结果」即未回回单的缺项（展示 `未回`）。
2. **一项缺样一张通知、并发只派一次**：只有明确录入「没有结果」的计划项才能发起
   `BC-2026-xxxx` 补采通知，通知严格绑定单个计划项；同一计划项存在进行中通知时，
   无论几位负责人先后或同时提交，第二次都会被防重拦截并回指已有通知号；相同 `requestId`
   的重复请求幂等返回原通知。
3. **派发说明空项原因、采样员接着办**：`PF-2026-xxxx` 派发单关联通知，带原因目录
   （实验室未回化验单 / 回单遗失 / 样本破损污染 / 样本未送达）与完整原因说明，
   并写入既有「任务派发」模块；采样员「领走补采」后任务进入进行中，可继续后续办理。
4. **迟到原单与证据核对、确认人追溯**：领走后迟到的原化验单可补录（编号唯一、到达时间、
   凭证、归属负责人）；补采员「开始工作」后必须核对证据，提交核对时必填核对人与**确认人**，
   证据一致且结论为「接受迟到原单」才会把确认人写回化验单；办结卡片与计划项追溯区始终能
   查到确认结果（如 `92`）、确认人（如 `李四`）与归属负责人。
5. **无效化验单只可回查**：种子数据含一张无效化验单 `LAB-20261130-11`（样本编号与计划项
   不符）；回查弹窗/列表可查原因与回查记录，但用它确认迟到证据或据此办结都会被服务拒绝，
   办结闸门在 `completeResampleNotice` 再校验一次。
6. **另一条续办路径**：核对结论为「仍需补采」时，需录入本次补采样本结果（零值 / 低于检出限 /
   正常数值均可，不能是没有结果），办结方式记为 `RESAMPLE_DONE`；接受迟到原单则记为
   `LATE_ORIGINAL_CONFIRMED`，原确认结果与归属保留、免重复补采。

页面上的「验收脚本一键走查」按钮会用固定时间数据完整跑一遍题目场景
（三份手机录入 → 双人提交防重 → 派发 → 陈磊领取 → 补录迟到单 `LAB-20261203-03`（92.0）
→ 陈磊核对、李四确认 → 办结 → 追溯）；对应可执行规格见
`frontend/src/__tests__/soil-resample.test.ts`（服务/规则）、
`soil-resample-view.test.ts`（真实挂载页面按控件走查）与
`app-soil-resample-route.test.ts`（路由与导航接入）。

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `field-patrol:entries` 这一项，或调用 `resetModule(模块)`。

## 工作台使用

移动入口 /desk/index.html。使用 HTTPS 或 localhost 首次在线打开。草稿存于 localStorage，确认的日志存于 IndexedDB。支持定位、离线重开及 JSON 导出，数据按设备及站点保留。
