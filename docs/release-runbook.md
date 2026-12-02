# 发布手册：Pages 与 API Worker 是两个独立目标

> **本文件会随 Cloudflare Pages 公开发布。** 部署 workflow 用 `git archive` 上传跟踪文件树
> （只排除 `.github/` 与 `.gitignore`），所以仓库里所有 Markdown 都能通过站点访问：
> `https://blockquest-classroom.pages.dev/docs/release-runbook.md`。
> 因此这里**只写占位符**：不要写 token、账号 ID、邮箱、主机路径或任何"密钥存在哪"的说明。

## 1. 三个东西，三套发布方式

| 目标 | 标识 | 谁部署 | 触发方式 |
| --- | --- | --- | --- |
| 静态站 | Cloudflare Pages 项目 `blockquest-classroom` | `.github/workflows/deploy-pages.yml` | push 到 `main` 自动部署 |
| API | Cloudflare Worker `blockquest-api`（default/生产环境；无自定义路由，仅 `https://blockquest-api.yanbing2004.workers.dev`） | 人，手动 | 改了 `worker/**` 之后，需 owner 明确批准 |
| 数据库 | D1 `blockquest-classroom`（`worker/schema.sql`） | 人，`wrangler d1 execute` | 只在改 schema 时执行；**不是**部署 |

**合并进 `main` 只部署静态站。** Pages 的绿灯、四哈希一致，只证明 Pages 那一刻的字节；
`worker/**` 改了但没手动部署，线上 API 仍然是旧版本。

2026-12-01 的真实事故：客户端已发布 2–24 字符的账号名规则，Worker 还停在旧的 1–20，
线上 21–24 字符的账号创建全部返回 `400 bad_request`，持续到有人手动部署 Worker v5。

## 2. 发布矩阵：这次改动要发什么

| 改动路径 | Pages | Worker | 说明 |
| --- | --- | --- | --- |
| `index.html`、`js/**`、`data/**`、`shared/**`、`sw.js`、`manifest.json`、`grade-*/**`、`icons/**`、`images/**` | **要**（合并即自动） | 不要 | 动了 `APP_SHELL` 里的资源必须同步 bump `APP_VERSION`（`index.html` 与 `sw.js` 两处一致） |
| `worker/src/**`、`worker/wrangler.toml`、`worker/package.json` | 不要（合并仍会触发一次 Pages 部署同一棵树） | **要**（手动，需批准） | 部署后记录 version id / deployment id 与时间 |
| `worker/schema.sql` | 不要 | **不是部署，是 D1 migration** | 用 `wrangler d1 execute … --remote`；需批准、先备份，并确认旧 Worker 版本也能读新结构（回滚不会回滚数据） |
| `.github/workflows/deploy-pages.yml` | **改的是发布机制本身**（不是用户内容） | 不要 | 会改变生产怎么发、何时发；按生产变更对待，需 owner 批准，并在合并前用新流程试跑 |
| `.github/workflows/validate.yml` | 不要 | 不要 | 设计上是合并门禁；**但当前该 workflow 是 `disabled_manually`，所以它既不阻断合并，也不产生任何 check**（见下方提示） |
| 其他 `.github/**`、`docs/**`、`*.md`、`scripts/**`、`tools/**` | 无用户可见变化（合并会自动发同一棵树） | 不要 | 不需要 bump `APP_VERSION` |

判断方法：改了 `index.html` / `js/` / `data/` / `shared/` / `sw.js` → Pages；
改了 `worker/src/` 或 `worker/wrangler.toml` → Worker；两边同时改了同一份契约 → 两个都要。

> **没有 check 不等于门禁通过。** `Validate` 目前的 `state` 是 `disabled_manually`
> （2026-12-02 核实）：配置还在、会随仓库一起演进，但**不会运行**，也不会阻断任何合并。
> 合并/发布前先确认它是 `active`（`AGENTS.md` 的「测试」节有一条只读检查命令），
> 否则必须在本地跑完整套命令并把结果贴进 PR —— 只有绿勾才算通过。

## 3. 两边都改时：顺序由 API 向后兼容性决定

不要记成"永远 Worker 先"或"永远客户端先"，按契约变化选：

| 情形 | 顺序 |
| --- | --- |
| Worker 改动是**向后兼容的扩展**（旧客户端行为不变） | 先 Worker，再客户端，同一个发布窗口内完成 |
| **客户端需要新的 Worker 行为**（例：2–24 字符规则） | 先 Worker，再客户端。反过来就是 2026-12-01 的事故 |
| Worker 改动**拒绝或移除**了线上客户端仍在发送的东西 | 先发客户端并留兜底，或两端都先加开关；绝不能单独发 Worker |
| 两个方向都不兼容 | 不允许，除非 owner 明确批准一个窗口，并在 PR 里写清用户可见的错误窗口 |

额外约束：Service Worker 会让部分平板在 Pages 发布后仍跑**旧客户端**一段时间。
所以 Worker 必须对"上一个客户端版本"保持兼容，直到缓存轮换完成。

## 4. Worker 部署前预检

在 `worker/` 目录里执行。所有命令都不打印 secret 值。

```bash
cd worker

node -v                          # 需要 Node 22；本轮验证的 wrangler 4.159.0 要求 >=22.12.0
npx wrangler@4 --version          # 记下这次用的 wrangler 版本（仓库没有本地依赖）

git status --porcelain           # 必须为空
git rev-parse HEAD               # 记下提交；应与要发布的提交一致
git diff <目标提交> -- .         # 若从别的分支部署，确认 worker/ 没有额外差异

npx wrangler@4 deploy --dry-run --outdir /tmp/wrangler-dryrun   # 打包但不联网、不上传
npx wrangler@4 whoami             # 确认登录的账号与权限
npx wrangler@4 deployments status # 记下当前版本，作为回滚目标
npx wrangler@4 secret list        # 只列名称与类型，不显示值
```

`--dry-run` 的实测输出（wrangler 4.159.0）：

```text
Total Upload: 30.19 KiB / gzip: 5.94 KiB
Binding                                                     Resource
env.DB (blockquest-classroom)                               D1 Database
env.ALLOWED_ORIGINS ("https://blockquest-classroom.pages.de…")  Environment Variable
```

`secret list` 应只列出 `TOKEN_SECRET`（`secret_text`）。Secret 不会出现在 dry-run 的输出里，
所以这两项要分开确认。

## 5. 部署 Worker

需要 owner 对"具体 Worker + 具体提交"明确批准后才能执行。

认证用 Cloudflare 支持的两种方式之一，二选一：

```bash
# A. 交互式（真人推荐）
npx wrangler@4 login

# B. 非交互（脚本）：环境变量
export CLOUDFLARE_API_TOKEN="<API_TOKEN>"     # 需要 Workers Scripts:Edit 权限
export CLOUDFLARE_ACCOUNT_ID="<ACCOUNT_ID>"
```

> 本仓库没有 `.gitignore`。**不要**在仓库目录里创建 `.env` 放 token —— 它会被 Git 跟踪，
> 并随 Pages 公开发布。

部署（仍在 §4 的 `worker/` 目录里）：

```bash
npx wrangler@4 deploy
```

输出里会有 `Total Upload`、bindings 列表和 `Current Version ID`。把它记进 §10。
`wrangler deploy` 不会删除已有 secret：Cloudflare 文档写明，未随本次上传的 secret
"preserved from the previous version"（见 `--secrets-file` 一节）；但部署后仍要用
`secret list` 复查一次，确认 `TOKEN_SECRET` 还在。

## 6. 部署后验证

### 6.1 记录版本

```bash
npx wrangler@4 deployments status   # deployment 时间、version id、100% 流量
```

### 6.2 冒烟（只读，不建号）

```bash
BASE=https://blockquest-api.yanbing2004.workers.dev

curl -s -o /dev/null -w 'salt: %{http_code}\n' -X POST "$BASE/salt" \
  -H 'Content-Type: application/json' -d '{"name":"smoke"}'
# 期望 200

curl -s -o /dev/null -w 'me(no auth): %{http_code}\n' "$BASE/me"
# 期望 401

curl -si -X OPTIONS "$BASE/create" \
  -H 'Origin: https://blockquest-classroom.pages.dev' \
  -H 'Access-Control-Request-Method: POST' | grep -i 'access-control-allow-origin'
# 期望 https://blockquest-classroom.pages.dev
```

### 6.3 正向契约验证（会建两个合成账号，必须删掉）

**只测非法名字返回 400 不能证明新规则生效**：`POST /create` 对"名字非法"和"名字合法但 payload 非法"
都返回同一个 `400 bad_request`。真正的判据是**24 字符的名字能创建成功**（旧实现会拒绝），
外加 2 字符对照。

```bash
BASE=https://blockquest-api.yanbing2004.workers.dev
VERIFIER="smoke-test-verifier-0000000000000000000"   # 服务端只当作不透明字符串存储
TOKEN=""
BODY=""    # 当前响应体所在的临时文件（全局，供 EXIT trap 清理）

fail() { echo "FAILED: $* — 不要继续；已建的账号必须立刻删掉或报告"; exit 1; }

# 响应体里可能有 bearer token / 账号资料，任何退出路径都必须删掉临时文件：
# 正常结束、fail（exit 1）、Ctrl-C（SIGINT）都会触发 EXIT trap；SIGKILL 捕获不了。
cleanup() { [ -n "$BODY" ] && rm -f "$BODY"; }
trap cleanup EXIT

# 发请求：$1=方法 $2=URL $3=期望 HTTP 码 $4=标签。请求体从 stdin 传（空则不带），
# 有 $TOKEN 时自动加 Authorization。响应体写进全局 $BODY（同一时刻最多一个文件，
# 下次调用前先删上一个），调用方用 jcheck 读完即可，不需要自己 rm。
fetch() {
  local method="$1" url="$2" want="$3" label="$4" code payload
  cleanup                       # 丢掉上一个响应体
  BODY=$(mktemp) || fail "mktemp 失败"
  payload=$(cat)
  local args=(-s -o "$BODY" -w '%{http_code}' -X "$method" "$url" -H 'Content-Type: application/json')
  [ -n "$TOKEN" ] && args+=(-H "Authorization: Bearer $TOKEN")
  [ -n "$payload" ] && args+=(-d "$payload")
  code=$(curl "${args[@]}")
  [ "$code" = "$want" ] || fail "$label 返回 HTTP $code（期望 $want）"
}

# 用真正的 JSON parser 校验 $BODY：$1=模式(salt|token|name|ok) $2=标签 [$3=期望名字]。
# 不是有效 JSON / 顶层不是 object / ok 不是 true / 字段缺失或类型不对 → 非 0 退出。
# salt|token|name 模式把取到的值打到 stdout；调用方必须用 `|| fail ...` 接住失败。
jcheck() {
  python3 - "$BODY" "$1" "$2" "${3:-}" <<'PY'
import base64, binascii, json, sys

path, mode, label = sys.argv[1], sys.argv[2], sys.argv[3]
expected = sys.argv[4] or None

def die(msg):
    sys.exit("FAILED: %s: %s" % (label, msg))

try:
    with open(path, encoding="utf-8") as fh:
        obj = json.load(fh)
except Exception as exc:
    die("响应不是有效 JSON（%s）" % exc)
if not isinstance(obj, dict):
    die("响应 JSON 顶层不是 object")
if obj.get("ok") is not True:
    die("ok 不是 true（%r）" % (obj.get("ok"),))

if mode == "ok":
    pass
elif mode == "salt":
    value = obj.get("salt")
    if not isinstance(value, str):
        die("salt 缺失或不是字符串")
    # 不只看字符集：真正 base64 解码一次，并断言长度就是服务端 randomSalt(16) 的 16 字节。
    try:
        raw = base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError) as exc:
        die("salt 不是有效的 base64（%s）" % exc)
    if len(raw) != 16:
        die("salt 解码后是 %d 字节，期望 16" % len(raw))
    print(value)
elif mode == "token":
    value = obj.get("token")
    if not isinstance(value, str) or not value:
        die("token 缺失或不是非空字符串")
    print(value)
elif mode == "name":
    value = obj.get("name")
    if value != expected:
        die("name 是 %r，期望 %r" % (value, expected))
    print(value)
else:
    die("未知模式 %s" % mode)
PY
}

NAME24="Nice$(LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 20)"
NAME2="$(LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 2)"
[ "${#NAME24}" = "24" ] || fail "24 字符样本长度是 ${#NAME24}"
[ "${#NAME2}" = "2" ] || fail "2 字符样本长度是 ${#NAME2}"
echo "samples: ${#NAME24} chars / ${#NAME2} chars"

for NAME in "$NAME24" "$NAME2"; do
  TOKEN=""
  fetch POST "$BASE/salt" 200 "POST /salt（$NAME）" <<< "{\"name\":\"$NAME\"}"
  SALT=$(jcheck salt "POST /salt（$NAME）") || fail "POST /salt 的响应不合格（$NAME）"

  fetch POST "$BASE/create" 200 "POST /create（$NAME）" \
    <<< "{\"name\":\"$NAME\",\"pinVerifier\":\"$VERIFIER\",\"salt\":\"$SALT\"}"
  TOKEN=$(jcheck token "POST /create（$NAME）") || fail "create 没有返回可用 token（$NAME）"
  echo "create ${#NAME} chars: ok"

  fetch GET "$BASE/me" 200 "GET /me（$NAME）"
  jcheck name "GET /me（$NAME）" "$NAME" >/dev/null || fail "GET /me 没有回显完整名字（$NAME）"
  echo "me echoes the full ${#NAME}-char name"

  # 删除：DELETE /player 需要同一个 pinVerifier
  fetch DELETE "$BASE/player" 200 "DELETE /player（$NAME）" <<< "{\"pinVerifier\":\"$VERIFIER\"}"
  jcheck ok "DELETE /player（$NAME）" >/dev/null || fail "DELETE /player 没返回 ok:true（$NAME）"
  TOKEN=""
  echo "deleted"

  # 清理证明：同名两次 /salt 都必须 HTTP 200、都是有效 JSON 且各自给出合法 salt，
  # 再比较这两个 salt 值 —— 不能比原始响应，否则两次失败但响应体不同也会"通过"。
  fetch POST "$BASE/salt" 200 "清理证明 /salt #1（$NAME）" <<< "{\"name\":\"$NAME\"}"
  A=$(jcheck salt "清理证明 /salt #1（$NAME）") || fail "清理证明第 1 次 /salt 不合格（$NAME）"
  fetch POST "$BASE/salt" 200 "清理证明 /salt #2（$NAME）" <<< "{\"name\":\"$NAME\"}"
  B=$(jcheck salt "清理证明 /salt #2（$NAME）") || fail "清理证明第 2 次 /salt 不合格（$NAME）"
  [ "$A" != "$B" ] || fail "两次 /salt 返回同一个 salt —— $NAME 的玩家行可能还在"
  echo "cleanup OK"
done
echo "all checks passed"
```

每一处失败都用 `exit 1` 终止（包括 HTTP 码不符、响应不是有效 JSON、`ok` 不是 `true`、
字段缺失或类型不对、salt 不是 16 字节 base64、`/me` 没回显完整名字、delete 失败、
清理证明失败），所以最后一行 `all checks passed` 才是真的通过；只看中间某行"看着正常"不算。
`/me` 必须回显**完整**名字 —— 21 字符的截断名说明线上还是旧的 1–20 实现。

响应校验用**真正的 JSON parser**（`python3` 标准库 `json.load`），不是正则：`sed`/`grep` 会把
`not-json "salt":"AbCdEf0123456789==" trailing-garbage` 这类 200 响应当成有效 salt。
`jcheck` 因此分四步：能否 `json.load` → 顶层是否 object → `ok` 是否**严格**为布尔 `true`
（`"true"` 字符串不算）→ 字段是否存在且类型正确。需要 `python3`（仓库工具链本来就用它）。

`salt` 光匹配 `[A-Za-z0-9+/=]` 只证明"字符像 base64"，不证明"是合法 base64"。所以 `jcheck`
还会用 `base64.b64decode(value, validate=True)` 真解码一次，并要求**解码后恰好 16 字节** ——
这正是服务端 `randomSalt(16)` 的产物，随机的 12 字节串或填充错位的串都会被拒。

响应体里可能出现 bearer token 和账号资料，因此临时文件由 `trap cleanup EXIT` 保证删除：
正常结束、`fail`（`exit 1`）、Ctrl-C（SIGINT）都走同一条路径（`SIGKILL` 无法捕获，这是
shell 的限制）。`fetch()` 每次 `mktemp` 前先调 `cleanup` 删掉上一个，所以任何时刻最多只有
一个临时文件，循环里不需要（也不应该）自己 `rm`。

清理证明再**比较两次独立请求取到的 salt 值**，而不是比较原始响应：两次都失败、但错误响应里
带着不同 request id / 时间戳时，比原始响应会假通过。

脚本里的 `fail`/`jcheck` 都在**主 shell** 判定：`jcheck` 只负责打印值或非 0 退出，调用处统一写
`x=$(jcheck …) || fail …`，不要在子 shell 里 `exit`（那样只退出子 shell，主脚本会带着空变量继续跑）。

规则：只用合成名字，不猜真实用户；token 不要贴进 issue/PR/日志；任何一步失败就停下报告，
不要继续建号。更完整的一次性检查（建号 → 登录 → 改 PIN → 删号）见仓库根目录的
`OPENCODE-TEST-*-REPORT.md`。

### 6.4 确认线上跑的是新代码（可选，需要 token）

读回 deployed script，断言客户端与 Worker 共用的那条规则字符串存在、旧守卫不存在：

```bash
BUNDLE=$(curl -s "https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/workers/scripts/blockquest-api" \
  -H "Authorization: Bearer <API_TOKEN>")

printf '%s' "$BUNDLE" | grep -qF 'ACCOUNT_NAME_RULE = "^[A-Za-z0-9 _-]{2,24}$"' \
  && echo "new rule present" || echo "MISSING — 线上不是新版本"

if printf '%s' "$BUNDLE" | grep -qF 'trimmedName.length > 20'; then
  echo "STILL OLD — 旧 1–20 守卫还在"
else
  echo "old guard gone"
fi
```

两条都要成立。不要用宽松的 `'length > 20'`：bundle 里的 `rows.length > 200`
（events 批量上限）会撞上这个子串，产生假阳性。这只证明**代码内容**，契约是否真的生效仍以
§6.3 的 24 字符创建成功为准（单独的 400 不具区分力）。

## 7. 回滚

回滚**也需要 owner 批准**，并且要记录原因。

```bash
# 仍在 worker/ 目录
npx wrangler@4 versions list --json   # 确认目标 version id 还在（只列最近 10 个）
npx wrangler@4 rollback <version-id> -m "原因"
```

语义与限制（Cloudflare 官方文档，2026-11 核实）：

- 回滚会**新建一个 deployment**，把选中的版本设为 100% 流量；不是"撤销"历史。
- **不会回滚绑定的资源**：D1 数据、KV、R2 等保持现状。如果 schema 已经变过，旧代码可能读不了新数据。
- 只能回滚到**最近 100 个版本**；版本保留 **30 天**，除非它在前 100 个里或正在服役。
- 如果该版本之后 secret 变过，API 会返回 `10220` 并要求二次确认 —— 此时先停下，确认清楚再继续。
- 不要加 `-y`：让确认提示正常出现。

回滚后重跑 §6 的冒烟与正向验证。

## 8. Pages 侧

Pages 的部署与验证规则以 `AGENTS.md` 的「Pages（静态站）」小节为准（合并后看那次 run、
四哈希两两相等才算上线、手动兜底脚本）。故障判据与历史事故见 `docs/pages-recovery.md`。

## 9. 明确不做

- 不给 Worker 加 GitHub Actions、定时任务或任何自动生产部署；部署保持手动且需批准。
- 不在没有单独批准的情况下改路由、binding、secret、D1 schema 或数据。
- 不把 token、账号 ID、邮箱、主机路径写进仓库任何文件（它们会公开）。
- 不把 Pages 部署成功的绿灯当作 Worker 已发布。

## 10. 部署记录

| 时间 (UTC) | Worker | 版本 | Version ID | Deployment ID | 备注 |
| --- | --- | --- | --- | --- | --- |
| 2026-12-01T23:03:44Z | `blockquest-api` | 5 | `01bee0c5-a8a6-4d24-a9de-2cb299e069f0` | `e6aacd1a-b3d2-41cc-a488-313069239dc5` | 修复 2–24 字符账号名契约（BUG-003 / #96） |
| 2026-11-01T13:07:35Z | `blockquest-api` | 4 | `7ef51777-cdda-4220-aca1-59729c0c71ca` | `57156252-ebad-438e-80c9-f0e7f2e9d976` | 事故前的旧版本，仍可回滚 |

新增部署时在表顶加一行，写清时间、版本、两个 ID 与一句话原因。
