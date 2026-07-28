// Pi RPC 子进程客户端：spawn pi --mode rpc，按 JSONL 协议通信
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process"
import { StringDecoder } from "node:string_decoder"
import type { LogDirection } from "./interaction-logger.js"

// RPC  stdout 上可能出现的 JSON 对象（只声明 demo 用到的字段）
export type RpcLine =
  | { type: "response"; id?: string; command: string; success: boolean; error?: string; data?: unknown }
  | { type: "agent_settled" }
  | { type: "agent_start" }
  | { type: "agent_end"; messages?: unknown[]; willRetry?: boolean }
  | {
      type: "message_update"
      assistantMessageEvent?: {
        type: string
        delta?: string
        content?: string
      }
    }
  | {
      type: "extension_ui_request"
      id: string
      method: string
      title?: string
      message?: string
      options?: string[]
    }
  | { type: string; [key: string]: unknown }

// 日志回调类型
type LogFn = (direction: LogDirection, kind: string, content: string | Record<string, unknown>) => void

// 事件监听器类型
export type RpcEventListener = (line: RpcLine) => void

// 创建并启动 pi RPC 子进程
export function createPiRpcClient(options: {
  cwd: string
  piBinary?: string
  log: LogFn
  onLine: RpcEventListener
}): {
  child: ChildProcessWithoutNullStreams
  send: (payload: Record<string, unknown>) => void
  close: () => void
} {
  // pi 可执行文件，默认从 PATH 查找
  const piBinary = options.piBinary ?? "pi"

  // 直接 wrap pi 本体，走 RPC 模式
  const child = spawn(piBinary, ["--mode", "rpc", "-n", "node-pi-rpc-demo"], {
    cwd: options.cwd,
    stdio: ["pipe", "pipe", "pipe"],
    env: process.env,
  })

  // 自增请求 id，便于关联 response
  let requestSeq = 0

  // stderr 也写入日志，便于排查 pi 启动问题
  child.stderr.on("data", (chunk: Buffer) => {
    const text = chunk.toString("utf8").trim()
    if (text) {
      options.log("RPC_IN", "stderr", text)
    }
  })

  // 按 LF 分帧读取 stdout（RPC 协议要求，不能用 readline）
  const decoder = new StringDecoder("utf8")
  let buffer = ""

  child.stdout.on("data", (chunk: Buffer) => {
    buffer += decoder.write(chunk)

    while (true) {
      const newlineIndex = buffer.indexOf("\n")
      if (newlineIndex === -1) {
        break
      }

      let line = buffer.slice(0, newlineIndex)
      buffer = buffer.slice(newlineIndex + 1)

      if (line.endsWith("\r")) {
        line = line.slice(0, -1)
      }

      if (!line.trim()) {
        continue
      }

      options.log("RPC_IN", "jsonl", line)

      try {
        const parsed = JSON.parse(line) as RpcLine
        options.onLine(parsed)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        options.log("SYSTEM", "parse_error", { message, raw: line })
      }
    }
  })

  child.stdout.on("end", () => {
    buffer += decoder.end()
    if (buffer.length === 0) {
      return
    }

    let line = buffer
    if (line.endsWith("\r")) {
      line = line.slice(0, -1)
    }

    if (!line.trim()) {
      return
    }

    options.log("RPC_IN", "jsonl", line)

    try {
      const parsed = JSON.parse(line) as RpcLine
      options.onLine(parsed)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      options.log("SYSTEM", "parse_error", { message, raw: line })
    }
  })

  child.on("error", (error) => {
    options.log("SYSTEM", "spawn_error", error.message)
  })

  child.on("exit", (code, signal) => {
    options.log("SYSTEM", "exit", `code=${code ?? "null"} signal=${signal ?? "null"}`)
  })

  // 向 pi stdin 发送一条 RPC 命令
  const send = (payload: Record<string, unknown>): void => {
    requestSeq += 1
    const withId = payload.id ? payload : { ...payload, id: `req-${requestSeq}` }
    const line = `${JSON.stringify(withId)}\n`
    options.log("RPC_OUT", String(withId.type ?? "unknown"), withId)
    child.stdin.write(line)
  }

  // 关闭子进程
  const close = (): void => {
    child.stdin.end()
    child.kill("SIGTERM")
  }

  return { child, send, close }
}
