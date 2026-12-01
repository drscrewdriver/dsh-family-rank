# dsh-family-rank

`settings.section` 槽位上 **id=`dsh-family`** 那个「起子插件设置」节的**容器所有权权重表**——唯一真源。

多个 DSH 插件都实现了同一个家族节容器：谁先坐位谁渲染，其余贡献 tab。这套「谁先」不是随机、也不是按下载量，而是本仓 `weights.json` 里一张**冻结的人工表**。本仓只提供数据与对账工具，不含任何运行时逻辑。

## 槽位契约

| 项 | 值 |
|---|---|
| `name` | `settings.section` |
| `id` | `dsh-family` |
| `order` | `40` |
| 子席位 key | `dsh-family.tab`（`kind: 'list'`, `scope: 'root'`） |
| 延迟 | `200 + rank × 900` ms（从声明到尝试坐位） |

容器所有者负责渲染 `dsh-family.tab` 账本里的每一张贡献卡。**没有 children 声明的容器是残废容器**：它照样占住导航行，却渲染不出任何成员的卡——所以抢不到 `children` 声明时必须**撤销注册**，不能降级成裸容器（declare-or-withdraw）。

## 权重表

`node rank.mjs` 或 `npm run table` 打印当前表（按 rank 升序，rank 越小越先抢）：

<!-- 打印结果随 weights.json 变化，此处不复制，避免两份真源 -->

| rank | 延迟 | 包 | priority | 角色 |
|---|---|---|---|---|
| 0 | 200ms | dsh-thinking-levels | 0 | owner（钉顶） |
| 1 | 1100ms | dsh-input-traffic | 50 | fallback |
| 2 | 2000ms | dsh-session-guard | 10 | deputy |
| 3 | 2900ms | dsh-manage-session | 50 | fallback |
| 4 | 3800ms | dsh-brief-sidebar | 50 | fallback |
| 5 | 4700ms | dsh-browser-cdp | 50 | fallback |
| 6 | 5600ms | dsh-tidy-display | 50 | fallback |
| 7 | 6500ms | dsh-preset-doctor | 50 | fallback（见「已知缺口」） |
| 8 | 7400ms | dsh-mcp-registry | 50 | fallback |

以下不是参与者：`dsh-bash-terminal-ts`（2026-10-14 起不再注册家族 tab，改留自己的顶级节）、`dsh-free-search`（已划出工作范围）。

## 定序规则

1. `dsh-thinking-levels` **钉 rank 0**——它是家族节的原始持有者。
2. 其余参与者按各仓 **git 首次提交日期**定序：越新，rank 越大，越靠后兜底。
3. rank 全局唯一且连续覆盖 `0..N-1`。延迟由 rank 派生，不单独维护。
4. **rank 不由 star / 周下载量派生。** 实测同量级插件之间该指标没有信号（两家 score 只差 0.0003，即周下载量差 3 次），拿它定序等于让容器归属随流量抖动。`--audit` 会把公开指标打出来，仅供人工参考，**永不作为定序依据**。
5. 表是**冻结**的：只在「谁加入/退出家族」时手工微调，不由任何在线指标自动变化。

## priority 三桶

宿主 `ui-slots` 对同一 cell 的裁定是「同 id 同 priority → 抛错；不同 priority → 并存，**最低者渲染**」。据此分桶：

| 桶 | 语义 |
|---|---|
| `0` | **正牌 owner 档**。owner 上位应能自然遮蔽兜底行。 |
| `10` | **副 owner 档**（guard 类接管者）。 |
| `50` | **兜底档**。必须大于任何正牌 owner，owner 上位后本行被遮蔽。 |

同桶重复是**刻意的**，而且是第二道保险：同 id 同 priority 的第二次注册会被宿主直接抛错，各家 `try/catch` 吞掉后安静让位。所以**不要给每家分配唯一 priority**——那会把「抛错硬互斥」降级成「静默共存」，在 `≤0.1.7` 壳上（每个同 id 条目各占一行）反而更容易出现两条「起子插件设置」。

## 改值流程

顺序不能反，反了就是两边各自漂：

1. 先改 `weights.json`（必要时在本仓提 PR / 审阅）。
2. 再改各插件仓的 `FAMILY_CLAIM_RANK`（以及需要同步的 priority）。
3. 跑对账，必须绿：

```bash
# 在插件根目录（各仓的父目录）下
node /path/to/dsh-family-rank/rank.mjs --check --root .
# 或本仓内（默认 root=..，即兄弟目录布局）
npm run check
```

`--check` 的判定：rank 缺失 / 不一致 / 重复 / 不连续 → **失败（exit 3）**；priority 漂移、产物孤儿、缺 children → **提示（exit 0）**，加 `--strict` 才升级为失败。

## 消费方（各插件仓）如何对账

本仓不发布 npm 包，也不要求插件仓建立依赖。推荐两种离线做法，任选：

- **本地对账**：开发者按上面的命令跑一次，把输出贴进 PR。
- **CI 对账**：job 里 `git clone` 本仓 + `actions/checkout` 各插件仓到兄弟目录，然后跑 `--check --root .`。只用 git，不联网取指标。

## 已知缺口

| 项 | 状态 |
|---|---|
| `dsh-manage-session`、`dsh-mcp-registry` 的 priority | 仓内仍是缺省 `0`（正牌 owner 档），表内已标为 `50`（兜底档）。二者都是兜底宿主，占 owner 档会导致「TL 晚注册时无法遮蔽夺回」。`--check` 会把这条报成提示。 |
| `dsh-preset-doctor` | `src/` 已无 client 半身，只有 `lib/client.js` 陈旧产物仍在注册 `id=dsh-family` 与 `priority:50` 并会接管。要么补回源码，要么从发布清单摘除并重建。 |
| 旧名 | 表内 `dsh-manage-session` 旧称 `dsh-session-steward`（2026-11 改名），历史文档与旧工具里可能仍用旧名。 |

## 运行时约束

- **插件运行时绝不联网取数。** 联网会让容器归属每次开机漂移，tab 账本跟着重排。
- 本仓的 `rank.mjs` 默认模式与 `--check` 都**完全离线**；只有显式 `--audit` 才联网，且结果不写回表。

## 许可

MIT
