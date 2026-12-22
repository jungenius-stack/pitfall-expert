# AGENTS.md — 踩坑专家（pitfall-expert）项目指南

## 先读什么

1. `docs/local/重构-交接总纲-2026-12-20.md`
2. `docs/local/重构-当前状态-2026-12-20.md`
3. `docs/local/方案B-域收缩规划-2026-12-20.md`
4. `docs/local/验证-verifier实跑-2026-12-20.md`
5. `CHANGELOG.md` 的 v0.9.0 段和 `git log -5`

⚠️ `docs/HANDOFF.md` 记录的是 2026 年 11 月的旧状态（124 卡 / 0.8.5），仅供查阅历史。

## 当前事实

- 版本为 0.9.2。活跃卡库 5 域 110 张（code 49 / research-decision 23 / math 17 / agent-security 12 / science 9），退役卡归档在 `cards-archive/`。
- 两档为 `quick`（默认）和 `deep`。命中不可逆动作类别就走深审。有备份也要在深审里核对能否恢复。`standard` 仅供旧调用兼容。
- 结果账记录用户填报。新写入的 `saved` 和 `false-verified` 需要命中账本中的扫描票据和 `--cmd`、`--expect`、`--output`、`--exit` 四项证据。`--verify-outcome` 用于核对已保存的记录。

## 常用命令

- 在仓库根目录运行 `npm test`（开账本；不从 `docs/local/` 发现测试）
- `PITFALL_LEDGER=off npm test`
- `sh skills/pitfall-expert/scripts/selfcheck.sh`
- `node eval/gate.js`（⑰号门）
- `node --test hooks/test/gate.test.js`
- `node --test dsh-plugin/test/plugin.test.mjs`
- `node eval/verifier-run/run.js`（只读实跑）
- 改动 `skills/pitfall-expert/` 下任何文件后，运行 `sh sync-all-agents.sh`，再运行 `sh sync-all-agents.sh --check`，确认全部 OK。

## 约束

- `docs/local/` 被 `.gitignore` 排除，仅保留在本机，禁止提交。
- 不提交、不 push、不发版，除非用户本轮明确同意。
- 标为「已验证」或「已查证」时必须附上命令和原样输出。没跑就写「没查」。
