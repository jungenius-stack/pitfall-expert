**只查下面这几个。** 这台是 Windows 包。

Windows 上 `~` = `%USERPROFILE%`（通常是 `C:\Users\<你的名字>`）。

| 客户端 | 技能目录 | 全局规则写在哪 |
|---|---|---|
| **WorkBuddy 中国版** | `%USERPROFILE%\.workbuddy\skills\` | `%USERPROFILE%\.workbuddy\app\app-config.json` → `personalization.customPrompt` |
| **WorkBuddy 国际版** | `%USERPROFILE%\.workbuddy-ai\skills\` | `%USERPROFILE%\.workbuddy-ai\app\app-config.json` → 同上 |
| **Qoder** | `%USERPROFILE%\.qoder\skills\` | `%USERPROFILE%\.qoder\memory\`（新建 `pitfall-rules.md` + 在 `MEMORY.md` 加一行索引） |
| **DeepSeek Harness（DSH）** | `%USERPROFILE%\.dsh\skills\` | `%USERPROFILE%\.dsh\profiles\desktop\agent-instructions.md` |

**这 4 个都查一遍**，存在就装。用户可能在用其中任意几个，不要只装一个就结束。

这 4 个之外，**只有用户在对话里说自己还在用别的客户端时**，才去查那个客户端的目录。
不要主动列一台机器上可能根本没有的客户端清单——报告里出现用户没装的东西，只会让他困惑。

**如果用户说在用的客户端，但上表的目录不存在**：
去它附近找，例如 `%APPDATA%\<名字>\`、`%LOCALAPPDATA%\<名字>\`。
找到就记下真实路径；找不到就报告「这个客户端我找不到技能目录，请打开它的技能设置页截图」。

**注意：Qoder 在国内版本里可能把技能目录放在 `%APPDATA%` 下而不是家目录**，
先看 `%USERPROFILE%\.qoder\skills`；不存在再去 `%APPDATA%` 找。
