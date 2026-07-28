// Demo 入口：Node 进程 wrap pi Agent，提供可交互 REPL
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { runReplLoop } from "./src/repl-loop.js"

// 当前 demo 目录，作为 pi 的工作目录
const demoRoot = dirname(fileURLToPath(import.meta.url))

// 日志目录
const logsDir = join(demoRoot, "logs")

// 启动交互循环
runReplLoop(demoRoot, logsDir).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(`启动失败: ${message}\n`)
  process.exit(1)
})
