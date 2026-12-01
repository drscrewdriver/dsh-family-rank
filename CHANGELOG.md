# Changelog

## 1.0.0 — 2026-12-01

首个版本，把原本散在 `mine-dsh-plugins/_tools/family-rank.mjs` 的权重表独立成仓，作为家族节容器所有权的唯一真源。

- `weights.json`：9 家参与者的 rank / since / priority / role，2 家明确排除。rank 全局唯一且连续覆盖 `0..8`。
- `rank.mjs`：表打印、离线对账（`--check`）、机器可读输出（`--json`）、公开指标参考视图（`--audit`）。退出码 `0` / `3`。
- 对账维度比旧工具多两项：**priority 桶漂移**与**仅产物声明的孤儿**，并检查注册是否缺少 `children` 声明（残废容器）。
- priority 漂移默认只提示，`--strict` 才失败——避免把「尚未对齐的仓」变成 CI 红灯。
- 修正旧工具的过期目录名：`dsh-session-steward` → `dsh-manage-session`（仓 2026-11 改名，旧名导致 `--check` 报 rank 3 无人认领）。
