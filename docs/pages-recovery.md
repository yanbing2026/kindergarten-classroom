# 站点部署与恢复手册（`docs/pages-recovery.md`）

面向：任何改动这个仓库的 CI / 发布流程的人。**这份是操作手册；`AGENTS.md` 只保留结论和指向这里的链接。**

- 现状线上：**https://blockquest-classroom.pages.dev/**（Cloudflare Pages 项目 `blockquest-classroom`，直传型）。
- 历史：2026-10-17 之前托管在 GitHub Pages（`https://yanbing2026.github.io/kindergarten-classroom/`）。
  该站点仍可能在线，但**已不是发布目标**，`pages.yml` 已移除。

## 发布机制（当前）

`.github/workflows/deploy-pages.yml` 在 push 到 `main` 时自动直传 Cloudflare Pages：
`git archive` 出跟踪文件树 → 部署到 Pages 项目 `blockquest-classroom`，凭据来自仓库 secrets
`CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`（任一缺失，job 在第一步显式失败；非 `main` 触发会被拒绝）。
部署前会跑与 `validate.yml` 内容一致的阻断门（JS 语法、内联脚本、全部 `scripts/test_*.js`、内容校验）。

**合并进 `main` 只部署静态站；API Worker 不会跟着上线**（见 `docs/release-runbook.md`）。

## 为什么当年是"手动部署"（2026-10-17 起）

Cloudflare 侧的 Git 集成本仓库接不上（错误码 `8000011`：Cloudflare Pages Git installation 内部问题）。
**只在 GitHub 装 App 不够**；真正的修复是在 Cloudflare 后台 **Workers & Pages → 连接 Git** 重连一次账户级连接。
接通后 push 到 `main` 即自动部署；本节以下的步骤退化为"只在需要手工重推时使用"。

## 手动兜底（owner-only）

若自动 workflow 不可用或需要从其他 ref 重推，由 **owner 通过仓库外的受控运维渠道** 执行手动重推。
本公开仓库**不记录**该渠道的命令、脚本路径、凭据名称或调用细节；这些属于非公开运维资料。

无论走自动还是手动路径，重推完成后都必须按下方「验证」一节确认线上字节与 `origin/main` 一致，
且不得在公开 PR/issue 中粘贴凭据或 token 信息。

## 验证（三步都要过，缺一步都别宣布发布成功）

- **先单独比对 `index.html` 与 `sw.js`**（本次部分部署就是这两个漏了）：
  ```bash
  curl -sL https://blockquest-classroom.pages.dev/index.html | sha256sum
  curl -sL https://blockquest-classroom.pages.dev/sw.js | sha256sum
  git show origin/main:index.html | sha256sum
  git show origin/main:sw.js | sha256sum
  ```
  四个哈希必须两两相等。`sw.js` 不一致 = 已安装 PWA 仍在跑旧缓存。
- 全站逐路径比对：每个路径 HTTP 200 且与 `origin/main` 逐字节一致；与 `origin/main` 对树，
  "只在本地的文件 / 只在远端的文件 / 内容不同的文件"三者都必须为空。
- `/x/index.html` 会 **308** 跳到 `/x/`：`curl` 必须加 `-L`，否则会把好页面误判成"哈希不一致"。
- `curl -sI` 返回 200 **不算**验证：页面可以 200 而 JS 已死；哈希比对才是"线上 == 仓库"的证据。
- 部署后约 45 秒内边缘可能仍返回旧字节，复验一次。

## 已知故障与处理（均为实测）

| 现象 | 原因 | 处理 |
|---|---|---|
| Cloudflare 报 `8000011 …Git installation` | 账户级 Git 连接不可用 | 后台「连接 Git」重连；此前用直传 |
| 某一条路径 `HTTP 500`、其余全好 | manifest 里那条哈希抄错了 | 重新部署 |
| `gh api /user/installations` 返回 403 | 该端点需要 GitHub App 授权 | 不要用它判断 GitHub App 装没装；以 Cloudflare 报错为准 |

## 历史事故（GitHub Pages，2026-10-01 / 核实于 2026-10-04）与教训

- 症状：线上 404 / 白屏；`gh api repos/yanbing2026/kindergarten-classroom/pages` 返回 **404**；
  `Deploy to GitHub Pages` 工作流在 **Configure Pages** 步骤失败（`Get Pages site failed`），后续步骤全跳过。
- 根因：Pages 站点的 source 指向旧分支 `improvement/p1-learning-experience`，清理 origin 旧分支时把它删了 ——
  **删掉被 source 指向的分支，等于把整个站点一起删掉**。
- 当时旧版 `AGENTS.md` 曾断言那条 source 是"残留配置、不用去改"，**那句话是错的**，而且正是照着它清理才炸的。
  错的来源：核对时只比对了线上 `index.html` 与 `main` 的 sha256，**没有验证 source 到底在起什么作用** ——
  结论碰巧对（那次发布确实走 Actions），但推论是错的。
- 教训（对任何托管商都成立）：**只看输出结果、不看机制，就会在机制上翻车。** 迁移或清理前，先弄清
  "谁指向谁"；验证要覆盖机制本身，而不只是线上字节。

## 硬约束

- 发布改动若动了 `sw.js` 的 `APP_SHELL` 里的资源，必须同步 bump `APP_VERSION`（`index.html` 与 `sw.js` 两处一致），
  规则见 `AGENTS.md`。
- **换 origin 的代价**（本次迁移已发生）：已安装的 PWA 仍指向旧 origin，localStorage 进度不跨 origin。
  迁移时要提醒用户先在旧站导出进度，再在新地址重新"添加到主屏幕"。