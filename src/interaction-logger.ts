// 交互日志：带时间戳追加写入文件
import { appendFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"

// 日志方向标签
export type LogDirection =
  | "USER_IN"
  | "RPC_OUT"
  | "RPC_IN"
  | "AGENT_TEXT"
  | "SYSTEM"

// 创建交互日志写入器
export function createInteractionLogger(logsDir: string): {
  filePath: string
  log: (direction: LogDirection, kind: string, content: string) => void
} {
  // 确保 logs 目录存在
  mkdirSync(logsDir, { recursive: true })

  // 用启动时间戳命名，避免覆盖历史日志
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const filePath = join(logsDir, `interaction-${stamp}.log`)

  // 写入一条日志行
  const log = (direction: LogDirection, kind: string, content: string): void => {
    const time = new Date().toISOString()
    const line = `[${time}] ${direction} | ${kind} | ${content}\n`
    appendFileSync(filePath, line, "utf8")
  }

  return { filePath, log }
}
