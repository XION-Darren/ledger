# 流水账 · Ledger

管理每月收入、按账户分配资金、记录对应支出、月底图表复盘核对的轻量记账应用。

- **形态**：纯静态 PWA（零构建、零外部依赖），手机浏览器打开后「添加到主屏幕」即成 App
- **界面**：Apple 设计语言（简约、圆角卡片、毛玻璃、系统字体）
- **数据**：**双仓库架构**——代码仓库 `ledger`（公开，托管网页）+ 数据仓库 `ledger-data`（私有，存 `data/ledger.json`），手机与电脑访问同一网址即自动同步，**消费明细仅你可见**

---

## 一、账户体系（资金容器）

每个账户对应一张真实的卡/零钱通，钱在里面，支出从里面扣。

| 账户 | 卡/渠道 | 每月预算 | 用途 |
| --- | --- | --- | --- |
| 🍜 生活账户 | 浙商银行 | 1500 | 周末吃饭 + 日常基本购物 |
| 🚄 差旅账户 | 南京银行 | 3000 | 每月出差的吃喝住行 |
| 🏠 固支账户 | 邮储银行 | 1500 | 房贷 + 租电 + 水电燃气 + 话费 |
| 🎁 愿望账户 | 微信零钱通·大号 | 500 | 衣服、礼品、人情份子 |
| 📈 理财账户 | 微信零钱通·小号 | 剩余全放这里 | 理财、还债、应急 |

- **支出类别与账户一一对应**：生活开支→生活账户、出差开支→差旅账户、月固开支→固支账户、愿望开支→愿望账户、理财相关→理财账户
- 收入分类：工资收入 / 兼职收入 / 其他收入
- 支付方式标签：微信 / 支付宝 / 银行卡 / 云闪付 / 现金（仅作为记录来源标签，不接入任何支付平台，保护隐私）

> 打通微信/支付宝等消费记录：涉及开放平台权限与大量隐私，默认不做。当前以「支付方式标签 + 手动录入」替代，够用且安全。

## 二、功能

1. **收入分配**：记收入时直接分配到各账户。工资按预算自动填充（1500/3000/1500/500，剩余进理财），兼职/其他收入默认整笔进理财，也可逐账户手改；没分配完的金额成为「待分配」，首页持续提醒
2. **分账户支出**：记支出只选账户 + 金额 + 备注 + 支付方式，账户余额自动扣减；每账户有月度预算与超支提醒
3. **首页**：左上角月份可点开选择器，切到任意月份看当时的结余、账户余额与记录；本月结余、收入、支出、结余率、分配进度、待分配提醒、各账户余额、当月记录
4. **账户页**：月份导航、总资产、5 个账户的余额/预算进度/当月进出；点进单个账户看明细、**点顶部余额填实际金额做校准**、从该账户支出、补记流入
5. **余额校准**：每月 1 号拿银行 App 的实际余额对一次，系统按差额补一条调整记录（可正可负，可删除回滚），账面与实卡一致，下月期初就不用再操心
6. **统计**：月份导航、收入构成环形图、支出构成环形图、各账户汇总（期初/进/出/期末/校准）、近 6 月趋势（带纵轴金额刻度）、消费小结、CSV 导出（带 BOM，Excel 直接打开）
7. **月底核对**：收入=分配总额 / 期初+分配+校准−支出=期末 / 支出汇总=账户扣减 / 收入−支出=结余，四项自动核验；再填上银行实际余额做账实对照，差额一目了然
8. **GitHub 同步**：设置页填入 owner/repo/token 后，数据自动读写远端 `data/ledger.json`，多设备共享
9. **清空数据**：设置 → 数据备份 → 清空所有记录（账户与预算保留，两次确认，会同步覆盖云端）
10. **PWA**：自定义 Logo，可安装到手机桌面

## 三、部署（GitHub Pages）

### 前置
- 一个 GitHub 账号
- 一个 Personal Access Token（GitHub → Settings → Developer settings → Personal access tokens → Generate new token，勾选 `repo` 权限）

### 方式 A：应用内连接（推荐，最简）
1. 在 GitHub 手动新建一个空仓库（如 `ledger`），勾选「Add a README」或不勾选均可
2. 仓库 Settings → Pages → Build and deployment → Source 选 `Deploy from a branch` → 分支 `main` / `/(root)` → Save
3. 把本项目文件上传到仓库 `main` 分支（可用 GitHub 网页上传，或本仓库 `tools/deploy.ps1` 自动上传）
4. 浏览器打开 `https://你的用户名.github.io/ledger/`
5. 打开应用「设置」页，填入仓库所有者、仓库名、token，点「测试连接并保存」→ 数据即开始同步

### 方式 B：命令行自动部署（需在配置了 Git 的电脑上）
```bash
git init && git add . && git commit -m "init"
git remote add origin https://github.com/你的用户名/ledger.git
git push -u origin main
# 然后在仓库 Settings → Pages 中启用 main 分支部署
```

### 方式 C：一键自动部署（推荐，无需本地 Git）
```powershell
# 1. 创建 token（见下方「创建 Token 步骤」）
# 2. 运行部署脚本（自动建仓库 + 上传全部文件 + 启用 Pages）
powershell -ExecutionPolicy Bypass -File tools/deploy.ps1 -Token ghp_你的token
# 可选：-RepoName ledger（默认）-Owner 你的用户名 -Private（私有仓库）
```
脚本通过 GitHub REST API 完成全部步骤，输出线上地址 `https://你的用户名.github.io/ledger/`。

### 双仓库隐私方案（推荐生产使用）
网页需要公开仓库（GitHub Pages 免费版不支持私有仓库发布），但**账本数据不想公开**——所以拆两个仓库：

1. 代码仓库 `ledger`（公开）：放网页代码，用上面任意方式部署
2. 数据仓库 `ledger-data`（私有）：存 `data/ledger.json`
   - GitHub 网页新建仓库 → 勾选 **Private** → 命名为 `ledger-data`
   - 应用「设置」页填：数据所有者 `你的用户名`、数据仓库名 `ledger-data`
   - 首次连接时应用会自动把空账本推送到私有仓库

设置页完整填写示例：

| 字段 | 值 | 说明 |
| --- | --- | --- |
| 仓库所有者 | `XION-Darren` | 代码仓库的 GitHub 用户名 |
| 仓库名 | `ledger` | 代码仓库名（公开，跑网页） |
| Access Token | `ghp_...` | repo 权限，一个就够 |
| 数据所有者 | `XION-Darren` | 数据仓库用户名（留空=同代码仓库） |
| 数据仓库名 | `ledger-data` | 数据仓库名（建议私有） |

### 创建 Token 步骤
> 先搞清楚两个用途，避免混淆：
> - **部署用**（一次性）：deploy.ps1 建仓库、传代码、开 Pages。用完即可撤销 → **有效期 7 天足够**。
> - **运行用**（长期）：应用「设置」页输入，日常同步 `data/ledger.json` → **有效期建议 90 天以上**（GitHub 最长可选 1 年或 No expiration）。
>
> 省事做法：**只创建一个长期 token**（有效期 90 天以上），部署和运行都用它；到期前到 GitHub 重建并到设置页更新即可。

1. 登录 GitHub，打开 https://github.com/settings/tokens
2. 点击 **Generate new token** → **Generate new token (classic)**
3. Note 填 `ledger`；Expiration 按上面用途选择（长期使用选 **90 days** 或更久）
4. 勾选权限 **repo**（含 repo:status / repo_deployment / public_repo）
5. 点击 **Generate token**，复制生成的 `ghp_...`（只显示一次，请立即保存）
6. 部署：`powershell -ExecutionPolicy Bypass -File tools/deploy.ps1 -Token ghp_...`；部署完成后**不要撤销**（若只用于部署，用完可 Revoke，另建长期 token 供应用同步）

> 注意：token 只在浏览器 localStorage 中保存（应用「设置」页输入一次），**不要**把 token 提交到仓库；若 token 泄露，到 GitHub 撤销重建即可。

## 四、本地开发与验证

```bash
# 单元测试（纯逻辑，无需浏览器）
node tests/run-tests.js

# 生成图标 PNG（Windows + Edge）
powershell -ExecutionPolicy Bypass -File tools/make-icons.ps1

# 本地预览（任意静态服务器，如 Python / VS Code Live Server）
python -m http.server 8080
# 浏览器打开 http://localhost:8080
```

## 五、目录结构

```
ledger-app/
├── index.html              # 单页入口（5 项底部导航，中间为「记一笔」）
├── manifest.webmanifest    # PWA 清单（桌面图标、独立窗口）
├── sw.js                   # Service Worker（离线缓存静态资源）
├── css/style.css           # 设计系统（Apple 风格 · 浅紫）
├── js/
│   ├── app.js              # 入口：hash 路由（含 :id 参数）、状态、持久化
│   ├── models.js           # 数据模型与纯逻辑：账户/分配/月度核算/核对/迁移/CSV
│   ├── storage.js          # GitHub API 存储层（token 管理、冲突重试）
│   ├── charts.js           # 零依赖 SVG 图表（环形/柱状/进度环）
│   └── views/              # home / accounts / entry / reports / settings
│       ├── txlist.js       # 交易行共用渲染
│       └── allocate.js     # 收入分配弹窗
├── assets/                 # Logo 与图标（icon.svg 为唯一源）
├── data/ledger.json        # 账本数据文件（生产环境存于私有数据仓库 ledger-data）
├── tests/run-tests.js      # 单元测试（41 条）
├── tools/make-icons.ps1    # 图标 PNG 生成脚本
└── DESIGN.md               # 设计规范（模板提炼的原始素材）
```

## 六、模板提炼（重要提醒）

**本项目做完后，请提醒我**：把「流水账」深度提炼成一个**标准项目模板**，供下次开发另一款程序时，按「大纲引擎」快速填充要素、更低成本部署。

本项目就是为这个目标设计的——无构建、纯静态、模块分层（模型/存储/视图分离）、配置驱动，`DESIGN.md` 已按模板思维记录设计要素。下次开发新程序时，只需：
1. 复制本仓库结构
2. 替换 `DESIGN.md` 中的数据模型与分类
3. 按大纲（数据模型 → 存储 → 视图 → 样式 → 部署）逐项填充

届时可将提炼后的通用骨架与「大纲引擎」清单沉淀为一个独立模板仓库（如 `app-template`），实现「一次沉淀、处处复用」。
