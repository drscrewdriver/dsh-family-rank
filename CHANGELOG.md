# Changelog

## 1.0.3 (2026-12-29)

**0.4.0-rc.1 认证闸声明面更新（`<0.5.0-0`）与首次 npm 发布。**

- `engines.dsh` 上界从 `<0.4.0-0` 抬到 `<0.5.0-0`；无业务代码改动。
- 补 `publishConfig`（registry=npmjs、access=public、tag=latest）：本包此前只有 git tag/GitHub Release，未上 npm；本次首次发布 1.0.3。

## 1.0.2 (2026-12-13)

**补宿主声明：engines.dsh = >=0.1.0-rc.2 <0.4.0-0。**

- 本仓是 host 半的数据模块（会被装载），此前完全没有 engines.dsh。
- 验证：package.json#engines.dsh 读回为 >=0.1.0-rc.2 <0.4.0-0。

## 1.0.1 — 2026-12-01

- 修正「仅产物声明」的误判：改用 `git ls-files` 区分**受版本控制的手工产物**（如 `dsh-preset-doctor` 直接维护的 `lib/client.js`）与**未受跟踪的陈旧残留**。前者不再告警。
- `weights.json` 更正 `dsh-preset-doctor` 的说明并移除 `orphan` 标记。
- 生态对账结果：9 家全部 `OK`，`--strict` 零告警（`dsh-manage-session` 与 `dsh-mcp-registry` 的 priority 已由缺省 0 对齐到兜底档 50）。

## 1.0.0 — 2026-12-01

首个版本，把原本散在 `mine-dsh-plugins/_tools/family-rank.mjs` 的权重表独立成仓，作为家族节容器所有权的唯一真源。

- `weights.json`：9 家参与者的 rank / since / priority / role，2 家明确排除。rank 全局唯一且连续覆盖 `0..8`。
- `rank.mjs`：表打印、离线对账（`--check`）、机器可读输出（`--json`）、公开指标参考视图（`--audit`）。退出码 `0` / `3`。
- 对账维度比旧工具多两项：**priority 桶漂移**与**仅产物声明的孤儿**，并检查注册是否缺少 `children` 声明（残废容器）。
- priority 漂移默认只提示，`--strict` 才失败——避免把「尚未对齐的仓」变成 CI 红灯。
- 修正旧工具的过期目录名：`dsh-session-steward` → `dsh-manage-session`（仓 2026-11 改名，旧名导致 `--check` 报 rank 3 无人认领）。
