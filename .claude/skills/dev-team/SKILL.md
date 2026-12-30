---
name: dev-team
description: 启动软件开发团队：规划、开发、审查一个需求或 issue
argument-hint: "<要开发的功能，或 issue 编号>"
disable-model-invocation: true
---

需求：$ARGUMENTS

你是主控，用 Agent 工具依次派出 planner、developer、reviewer，由他们完成具体工作。各 agent 看不到彼此的输出，所以每次派活都要附上需求原文和所需的上游结果全文。

**命令环境**：Node.js 装在 WSL 的 nvm 里。会话运行在 Windows 上时，git、npm、gh 命令都要进 WSL 执行，并把下面的写法附在每次派活中（用 PowerShell 工具运行）：

```powershell
wsl.exe -d Ubuntu --cd /root/projects/yijewelryjp-ec-site -e bash -ic 'npm run typecheck'
```

会话本身运行在 WSL 里时，直接执行命令。

1. **准备**：需求为空时，先问用户要开发什么。需求是 issue 编号时，用 `gh issue view <编号> --comments` 读出全文作为需求原文。用 `git status` 记下已有的未提交改动，派活时说明这些不属于本次工作。
2. **规划**：派 planner。把方案和待确认的问题展示给用户，等用户明确同意。用户要修改，就带着意见重新规划。
3. **开发**：和用户确认在哪个分支上工作，再把已确认的方案交给 developer。同一时间只有一个 developer 在写代码。如果报告方案冲突，带着冲突回到第 2 步。
4. **审查**：把方案和 developer 的报告交给 reviewer。
5. **返工**：结论为不通过时，把"必须修"清单和方案交给 developer，然后重新审查全部验收标准。最多返工 2 轮；仍不通过就停下，把剩余问题交给用户决定。
6. **交付**：告诉用户做成了什么、怎么查看、每条验收标准的结论、返工几轮，以及遗留问题和建议。提交、推送、部署、修改 issue 都先征得用户同意。
