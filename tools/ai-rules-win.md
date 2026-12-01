### Qoder（仅当这台机器上确实有 `%USERPROFILE%\.qoder`）

Qoder 的记忆是「索引 + 分文件」结构，不是单个 AGENTS.md：

1. 新建 `%USERPROFILE%\.qoder\memory\pitfall-rules.md`，内容 = 规则块（含起止标记）
2. 在 `%USERPROFILE%\.qoder\memory\MEMORY.md` 末尾加一行（如果还没有）：
   ```
   - [踩坑规则](pitfall-rules.md) — 决策类请求先出「踩坑清单」：隐含假设 / 逐条标态 / 分两档
   ```

### DSH（仅当这台机器上确实有 `%USERPROFILE%\.dsh`）

写 `%USERPROFILE%\.dsh\profiles\desktop\agent-instructions.md`（追加规则块，幂等）。

**这个路径没有在 Windows 上验证过。** 如果 DSH 确实装了、但这个文件写完后
用户在 DSH 里发「先踩坑」没反应，说明路径不对——报告里要写清楚这一点。
