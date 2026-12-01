### DSH（仅当这台机器上确实有 `~/.dsh`）

写 `~/.dsh/profiles/desktop/agent-instructions.md`（追加规则块，幂等）。

**这个路径没有跨平台验证过。** 如果 DSH 确实装了、但这个文件写完后
用户在 DSH 里发「先踩坑」没反应，说明路径不对——报告里要写清楚这一点。

### Codex（仅当这台机器上确实有 `~/.codex`）

写 `~/.codex/AGENTS.md`（追加规则块，幂等）。

### 豆包（仅当这台机器上确实有豆包的工作区目录）

写 `~/Library/Application Support/Doubao/Profile 1/.doubao/agent_mode/workspace/SOUL.md`
（追加规则块，幂等）。

注意：豆包运行时会监视这个目录，**删掉的文件它会在约 30 秒内恢复**。
所以只做「追加/替换规则块」，不要整个删 SOUL.md。
