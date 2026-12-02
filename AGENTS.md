# 项目说明书：流水账（TransLedger / Ledger）

## 项目是什么

- 一句话：**月度收入 → 分配到 5 个资金账户 → 从对应账户支出 → 月底图表复盘与核对** 的个人记账 App
- 目标用户：本人（非技术人员，追求简单好用）
- 形态：纯静态 PWA（多文件：index.html + js/ + css/ + manifest + sw + icons）
- 是否多设备：是（手机 + 电脑，同一网址）
- 是否数据同步：是（GitHub 私有数据仓库，代码公开仓库跑网页）

## 核心事实（先读这里）

- 线上网址：`https://xion-darren.github.io/ledger/`（永远不变）
- 代码仓库：`XION-Darren/ledger`（公开，GitHub Pages 托管）
- 数据仓库：`XION-Darren/ledger-data`（私有，我的账本）+ `XION-Darren/Hledger-data`（私有，家人账本）
- 数据文件：数据仓库内 `data/ledger.json`
- 数据存储：各设备浏览器 `localStorage`（主存储，离线可记）+ 云端私有仓库（跨设备同步）
- 数据版本：**schema v2**（v1 数据在启动时由 `models.migrateLedger()` 自动迁移）
- 历史版本：本机 `versions\` 目录 + 代码仓库 `versions/`，按 `vX.Y` 命名

## 用户需求与行为准则

- 用户是非技术人员，UI 要简洁、美观、易用（Apple 设计语言：浅紫渐变、白卡片、圆角、系统字体）
- **只改被要求改的地方，没让动的绝不动**
- 改动先给用户预览，用户确认后再保存版本
- 版本保存错误不可再犯（零容忍）
- 回复要简洁直接

## 核心业务逻辑（v2 起，最重要）

一个闭环，四个环节：

```
收入到账 → 分配到各账户 → 从对应账户支出 → 月底统计 + 核对
```

两条硬约束：

- **收入总额 = 各账户分配总额**（没分配完的钱是「待分配」，首页会持续提醒）
- **期初余额 + 本月分配 − 本月支出 = 期末余额**（每个账户独立结转，上月期末自动成为下月期初）

## 账户体系（资金容器，不是消费分类）

| key | 名称 | 卡/渠道 | 月预算 | 图标 | 色值 |
|---|---|---|---|---|---|
| life | 生活账户 | 浙商银行 | 1500 | 🍜 | #34C759 |
| travel | 差旅账户 | 南京银行 | 3000 | 🚄 | #007AFF |
| fixed | 固支账户 | 邮储银行 | 1500 | 🏠 | #FF9500 |
| wish | 愿望账户 | 微信零钱通·大号 | 500 | 🎁 | #AF52DE |
| invest | 理财账户 | 微信零钱通·小号 | 0（剩余池） | 📈 | #0A84FF |

- 支出类别与账户**一一对应**：生活开支→生活、出差开支→差旅、月固开支→固支、愿望开支→愿望、理财相关→理财
- 账户可在「设置 → 账户管理」改名、改卡、改预算、改期初余额；不可增删（避免数据孤儿）

收入分类（可增删改名）：工资收入 💼 / 兼职收入 🛠️ / 其他收入 💰

## 数据模型（schema v2）

```js
data = {
  version: 2,
  accounts: [{ id, name, bank, icon, color, budget, openingBalance, priority, desc, tags }],
  incomeSources: [{ id, name, icon, color }],
  payMethods: ['微信', '支付宝', ...],
  transactions: [
    // 收入：必须带 allocations（可为空 = 待分配）
    { id, type:'income', date:'YYYY-MM-DD', amount, source, note, allocations:[{accountId, amount}] },
    // 支出：必须带 accountId（从哪个账户扣）
    { id, type:'expense', date, amount, accountId, note, payMethod },
    // 注资：只进账户不进收入（旧版愿望存入迁移、利息/现金补录）
    { id, type:'funding', date, amount, note, allocations:[{accountId, amount}] },
    // 余额校准：amount 带符号，只调该账户余额，不进收支统计
    { id, type:'adjust', date, amount, accountId, note },
  ],
  balances: { '2026-12': { life: 1234.5 } },  // 月底实填实际余额，做账实核对
  goals: [],                                   // 旧版愿望目标，保留不展示（防数据丢失）
  settings: { tagSeed: 'v2.1' },               // tagSeed：默认快捷标签补一次就记下，之后不覆盖用户改动
  meta: { createdAt, updatedAt, nextId }
}
```

分配规则（`models.planAllocation`）：

- 工资收入 → 按各账户预算填满（1500/3000/1500/500），剩余全给理财账户
- 兼职/其他收入 → 整笔进理财账户
- 用户可以逐账户手改，改过之后不再自动覆盖

## 功能模块

1. **首页**：左上角月份按钮可点开月份选择器（最近 24 个月 + 有记录的月份），切换后结余/账户余额/记录全部跟着变；本月结余 / 收入 / 支出 / 结余率 + 收入分配进度条 + 待分配提醒（可点开直接分配）+ 各账户余额 + 当月记录
2. **账户**（`#/accounts`）：月份导航、总资产、5 个账户卡（余额 / 预算进度 / 当月进出）；点进 `#/account/:id` 看明细（当月/全部）、**点顶部余额可核对校准**、从本账户支出、补记流入
3. **记一笔**（`#/entry`）：支出/收入切换；支出选账户 + 金额键盘 + 常用备注词（差旅含自驾/油费/过路费）+ 支付方式 + 日期；收入选来源 + 金额 + 分配编辑器（按预算填充 / 剩余→理财）
4. **统计**（`#/reports`）：月份导航（与首页共用同一状态）、月度总览、收入构成环形、支出构成环形、各账户汇总（期初/进/出/期末/校准）、近 6 月趋势（**带 Y 轴金额刻度**）、消费小结、CSV 导出
5. **月底核对**（统计页下半部分）：
   - ① 收入总额 = 各账户分配总额（有未分配会亮灯）
   - ② 期初 + 本月分配 + 校准 − 本月支出 = 期末（逐账户校验）
   - ③ 支出分类汇总 = 各账户扣减
   - ④ 总收入 − 总支出 = 本月结余
   - ⑤ 账实核对：填银行/零钱通实际余额，自动算差额
6. **设置**：账户管理、收入分类、支付方式、GitHub 同步（双数据仓库）、JSON 备份导入导出、**清空所有记录**（危险区，两次确认）

### 余额校准（adjust）
每月 1 号拿银行 App 的实际余额来对一次：账户明细页点顶部余额 → 填实际金额 → 系统按差额补一条 `adjust` 记录（可正可负），账面即与实际一致，下月期初自然正确。
- 只影响该账户余额，不计入收入/支出统计
- 记录可删除，删掉即回滚到校准前
- 同一次操作会把实际值写进 `balances[月]`，报表的账实核对差额直接归零

## 双数据仓库（给两个人用）

- `ledger-data`（我的账本）：仅本人可见
- `Hledger-data`（家人账本）：可邀请家人为仓库协作者，家人用自己的 token 访问
- 设置页填数据所有者/数据仓库名即可切换
- 各设备 token 存各自浏览器 localStorage，互相隔离

## 版本维护与发布流程

用户说「保存为 vX.Y」= 归档当前代码为新版本；「用 vX.Y 重新改」= 用旧版本覆盖开发文件。

### 一键发布（推荐用脚本）
```powershell
powershell -ExecutionPolicy Bypass -File "publish.ps1" -Version v2.0 -Message "说明"
```
脚本自动：上传全部代码到 GitHub → 本地+仓库归档版本 versions/vX.Y/。

### 版本号规则
- 核心功能/重构：升大版本，如 v1.x → v2.x
- 修复/小改动：升小版本，如 v2.0 → v2.1
- 版本目录：`versions/vX.Y/`，内含代码快照 + `版本说明.txt`（格式 `# vX.Y` + 功能/修复列表）

## 多设备 / 换电脑开发

- 日常使用：任何设备打开网址 + 首次在设置页填 token 并选数据仓库即可，无需复制文件
- 换电脑开发：复制整个 `TransLedger` 文件夹（含代码、versions、publish.ps1、publish-config.json、AGENTS.md）到新电脑，首次打开填 token 即可继续

## 安全底线（绝不能违反）

- `publish-config.json`、`TOKENS` 文件：内含 Token，**绝不上传 GitHub / 不发人**
- 向 GitHub 上传文件前，先检查内容是否含 `ghp_` / `github_pat_` 开头字符串
- 网页内 Token 只存浏览器 localStorage，不写进代码文件
- 数据仓库均为私有；token 只勾 `repo` 权限，建议有效期 90 天以上

## 技术要点

- 纯静态多文件 PWA：index.html + js/(ES Modules) + css + manifest + sw.js，零构建、零依赖
- `js/models.js` 纯逻辑（可单测）：账户/分配/月度核算/核对/迁移/CSV
- `js/storage.js` GitHub 同步层；`js/views/` 视图层；`js/views/txlist.js` 交易行共用渲染；`js/views/allocate.js` 分配弹窗
- 路由：`#/home` `#/accounts` `#/account/:id` `#/entry` `#/reports` `#/settings`
- 查看月份是全局状态 `app.month`（首页 / 账户 / 统计三处共用，`setMonth()` 切换），不是各视图私有 state
- 数据文件读写走 GitHub contents API（UTF-8 解码），409/422 冲突自动重试
- 本地预览：`node tools/serve.mjs . 8080`；测试：`node tests/run-tests.js`（48 条）
- 图标：`assets/icon.svg` 源文件，`tools/make-icons.ps1` 生成 PNG

### 加载速度与缓存策略（v2.2 起，改发布流程前必读）

两条铁律，破坏任何一条都会让手机打开变慢：

1. **sw.js 必须是「缓存优先」**，静态资源命中缓存直接返回。曾经用过 network-first（每次打开都先等 GitHub Pages 响应），实测弱网下首屏 2 秒起步，已废弃。
2. **boot() 不能 await 远端**。首屏一律用 `localStorage` 缓存立即渲染，GitHub 同步放后台（`syncInBackground`）。`api.github.com` 在国内经常卡 3~5 秒甚至超时，一旦阻塞首屏就是白屏干等。

配套约束：

- **每次发布都要改 `sw.js` 里的 `CACHE` 名字**（`ledger-cache-vN` → `vN+1`）。缓存优先靠版本号换新，名字不变则老用户永远拿旧文件。
- `install` 预缓存用 `new Request(url, { cache: 'reload' })` 绕过 HTTP 缓存；逐个 `add` 容错，别用 `addAll`（一个 404 会让整个 SW 装不上）。
- 注册 SW 时带 `{ updateViaCache: 'none' }`，保证每次启动都向服务器核对 sw.js。
- 更新生效节奏：发布后**第一次打开仍用旧缓存**（新 SW 在后台装），**第二次打开起才是新版**。这是缓存优先的代价，换来的是每次打开都是毫秒级。

## 当前版本状态

- 最新已归档：v2.3（修复差旅标签「自驾」不显示：补齐标记与数据不一致）
- 上一版本：v2.2（启动加速：SW 改缓存优先、首屏不等远端、请求加超时）
- 历史：v2.1（月份切换 / 余额校准 / 趋势图纵轴 / 清空数据 / 修复收入行无法删除）、v2.0（账户=资金容器 + 收入分配 + 月底核对）、v1.0（消费分类旧结构）

### 默认标签补齐机制（改这里要小心）

`js/models.js` 的 `TAG_SEED` 与账本 `settings.tagSeed` 配对使用：不相等才补齐 `DEFAULT_ACCOUNTS` 里缺失的标签，补齐后写回 seed。**新增默认标签必须同时升 `TAG_SEED`**，否则老账本永远补不上（v2.3 就是踩了这个坑：清库脚本提前写了 seed，标签却没补）。补齐结果会在 boot 时写回本地缓存，保证只补一次、之后尊重用户手动增删。
