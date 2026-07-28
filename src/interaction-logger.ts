// 交互日志：JSON 事件格式化为多行写入，便于人工阅读
import { appendFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"

// 日志方向标签
export type LogDirection =
  | "USER_IN"
  | "RPC_OUT"
  | "RPC_IN"
  | "AGENT_TEXT"
  | "SYSTEM"

// 将字符串或对象格式化为多行 JSON（解析失败则原样返回）
function formatPayload(content: string | Record<string, unknown>): string {
  if (typeof content === "object" && content !== null) {
    return JSON.stringify(content, null, 2)
  }

  const trimmed = content.trim()
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return content
  }

  try {
    return JSON.stringify(JSON.parse(content) as unknown, null, 2)
  } catch {
    return content
  }
}

// 创建交互日志写入器
export function createInteractionLogger(logsDir: string): {
  filePath: string
  log: (direction: LogDirection, kind: string, content: string | Record<string, unknown>) => void
} {
  // 确保 logs 目录存在
  mkdirSync(logsDir, { recursive: true })

  // 用启动时间戳命名，避免覆盖历史日志
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const filePath = join(logsDir, `interaction-${stamp}.log`)

  // 写入一条日志块：标题行 + 多行 JSON + 空行分隔
  const log = (direction: LogDirection, kind: string, content: string | Record<string, unknown>): void => {
    const time = new Date().toISOString()
    const header = `[${time}] ${direction} | ${kind}\n`
    const body = `${formatPayload(content)}\n\n`
    appendFileSync(filePath, header + body, "utf8")
  }

  return { filePath, log }
}
