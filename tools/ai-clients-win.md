**只查下面这 3 个。** 这台是 Windows 包。

Windows 上 `~` = `%USERPROFILE%`（通常是 `C:\Users\<你的名字>`）。

| 客户端 | 技能目录 | 全局规则写在哪 |
|---|---|---|
| **WorkBuddy 中国版** | `%USERPROFILE%\.workbuddy\skills\` | `%USERPROFILE%\.workbuddy\app\app-config.json` → `personalization.customPrompt` |
| **Qoder** | `%USERPROFILE%\.qoder\skills\` | `%USERPROFILE%\.qoder\memory\`（新建 `pitfall-rules.md` + 在 `MEMORY.md` 加一行索引） |
| **DeepSeek Harness（DSH）** | `%USERPROFILE%\.dsh\skills\` | `%USERPROFILE%\.dsh\profiles\desktop\agent-instructions.md` |

**这 3 个都查一遍**，存在就装。用户可能在用其中任意几个，不要只装一个就结束。

这 3 个之外，**不要主动去查别的客户端**。用户的机器上没装的软件，查出来写进报告
只会让他困惑——他要看的只有自己真在用的那几个。

**如果用户说在用的客户端，但上表的目录不存在**：
去它附近找，例如 `%APPDATA%\<名字>\`、`%LOCALAPPDATA%\<名字>\`。
找到就记下真实路径；找不到就报告「这个客户端我找不到技能目录，请打开它的技能设置页截图」。

**注意：Qoder 在国内版本里可能把技能目录放在 `%APPDATA%` 下而不是家目录**，
先看 `%USERPROFILE%\.qoder\skills`；不存在再去 `%APPDATA%` 找。
