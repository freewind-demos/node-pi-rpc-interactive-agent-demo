## 简介

Node wrap **Pi Agent**（`pi --mode rpc`）的交互 REPL。终端**只显示最终回复**；thinking、tool call 等事件**全部写入日志**，且 JSON **多行格式化**便于阅读。

## 快速开始

### 环境要求

- Node.js 18+、pnpm
- `pi` 在 PATH
- `~/.pi/agent` 已配置 API

### 运行

```bash
cd node-pi-rpc-interactive-agent-demo
pnpm install
pnpm start
```

日志目录：`logs/interaction-*.log`

## 注意事项

- 会调用真实 LLM
- 日志块格式：`[时间] 方向 | 类型` + 缩进 JSON + 空行

## 教程

1. **Pi RPC**：stdin 发命令，stdout 收 JSONL 事件。
2. **终端**：等 `agent_settled` 后一次性输出 assistant 文本。
3. **日志**：每条 RPC 事件 `JSON.stringify(..., null, 2)` 写入，不再挤在一行。
