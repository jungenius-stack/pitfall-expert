**只查下面这 5 个。** 这台是 Mac 包。

| 客户端 | 技能目录 | 全局规则写在哪 |
|---|---|---|
| **WorkBuddy 中国版** | `~/.workbuddy/skills/` | `~/.workbuddy/app/app-config.json` → `personalization.customPrompt` |
| **WorkBuddy 国际版** | `~/.workbuddy-ai/skills/` | `~/.workbuddy-ai/app/app-config.json` → 同上 |
| **DeepSeek Harness（DSH）** | `~/.dsh/skills/` | `~/.dsh/profiles/desktop/agent-instructions.md` |
| **Codex** | `~/.codex/skills/` | `~/.codex/AGENTS.md` |
| **豆包** | `~/Library/Application Support/Doubao/Profile 1/.doubao/agent_mode/workspace/.user_skills/` | 同目录下 `SOUL.md` |

**这 5 个都查一遍**，存在就装。用户可能在用其中任意几个，不要只装一个就结束。

豆包有两处落点：`.user_skills`（现行）和 `.skills`（v1 旧落点）。
**装 `.user_skills`，并且检查 `.skills` 里有没有旧版**——有就删掉，否则豆包列表里会出现两个同名技能。

这 5 个之外，**只有用户在对话里说自己还在用别的客户端时**，才去查那个客户端的目录。
不要主动列一台机器上可能根本没有的客户端清单——报告里出现用户没装的东西，只会让他困惑。

**如果用户说在用的客户端，但上表的目录不存在**：
去它附近找，例如 `~/Library/Application Support/<名字>/`。找到就记下真实路径；
找不到就报告「这个客户端我找不到技能目录，请打开它的技能设置页截图」。
