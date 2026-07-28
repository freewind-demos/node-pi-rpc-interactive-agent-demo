## 简介

本 Demo 演示如何用 **Node.js 直接 wrap Pi Agent**：spawn `pi --mode rpc` 子进程，在终端里正常输入、看流式输出；所有用户输入、RPC 命令与 agent 事件写入 `logs/` 日志文件。

不涉及 subagent，就是 Pi 本体。

## 快速开始

### 环境要求

- Node.js 18+
- pnpm
- `pi` 已在 PATH（`~/.local/bin/pi`）
- Pi 已配置好 API key（`~/.pi/agent/`）

### 运行

```bash
cd node-pi-rpc-interactive-agent-demo
pnpm install
pnpm start
```

输入内容回车发送；`Ctrl+C` 退出。日志在 `logs/interaction-*.log`。

## 注意事项

- 会调用真实 LLM，产生 API 费用
- 若终端显示 `[错误] Connection error.`，说明 pi 配置的 LLM 后端不可达（日志里可见 `baseUrl`，如 `http://localhost:3000/v1`）
- 扩展弹窗（confirm/select）demo 内自动应答，详情见日志
- pi 子进程继承 `~/.pi/agent` 全局配置

## 教程

### 1. 关键概念

Pi 提供 **RPC 模式**（`pi --mode rpc`）：stdin 收 JSON 命令，stdout 吐 JSONL 事件。Node 用 `child_process.spawn` 包一层即可做自定义 UI。

### 2. Demo 原理

```
你输入 → Node REPL → stdin: {"type":"prompt",...}
                         ↓
                    pi --mode rpc
                         ↓
              stdout: message_update (text_delta)
                    agent_settled
                         ↓
              终端流式显示 + logs/ 全量记录
```

### 3. 关键代码

- `src/pi-rpc-client.ts`：spawn pi，按 `\n` 分帧读 stdout（不用 readline，符合 RPC 协议）
- `src/repl-loop.ts`：readline 读用户输入，发 `prompt`，等 `agent_settled`
- `src/interaction-logger.ts`：每条交互带时间戳追加写文件
- `src/extension-ui-handler.ts`：自动应答扩展 UI，防止 RPC 卡死
