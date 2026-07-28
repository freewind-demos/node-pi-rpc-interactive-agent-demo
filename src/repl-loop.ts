// 交互 REPL：读用户输入，经 RPC 发给 pi，流式显示回复
import * as readline from "node:readline/promises"
import { stdin as input, stdout as output } from "node:process"
import { createInteractionLogger } from "./interaction-logger.js"
import { handleExtensionUiRequest } from "./extension-ui-handler.js"
import { createPiRpcClient, type RpcLine } from "./pi-rpc-client.js"
import { extractAssistantDisplayText, extractMessageUpdateText } from "./rpc-display.js"

// 等待 agent 本轮完全 settled
function waitForAgentSettled(): Promise<void> {
  return new Promise((resolve) => {
    settleResolver = resolve
  })
}

// settled 回调，由 RPC 事件触发
let settleResolver: (() => void) | null = null

// 当前是否在等待 agent 回复（禁止并发 prompt）
let isBusy = false

// 本轮 assistant 文本缓冲，用于日志聚合
let assistantTextBuffer = ""

// 启动 REPL 主循环
export async function runReplLoop(cwd: string, logsDir: string): Promise<void> {
  const { filePath, log } = createInteractionLogger(logsDir)

  log("SYSTEM", "start", `log_file=${filePath} cwd=${cwd}`)

  output.write("Pi Agent RPC 交互 Demo\n")
  output.write("直接 wrap pi --mode rpc，输入回车发送，Ctrl+C 退出\n")
  output.write(`日志: ${filePath}\n\n`)

  // send 引用延后赋值，供 onLine 回调使用
  let sendCommand: (payload: Record<string, unknown>) => void = () => {}

  // 向终端追加 agent 输出（非流式块自动换行）
  const appendAgentOutput = (text: string, asBlock = false): void => {
    if (!text) {
      return
    }

    if (asBlock && assistantTextBuffer && !assistantTextBuffer.endsWith("\n")) {
      output.write("\n")
      assistantTextBuffer += "\n"
    }

    output.write(text)
    assistantTextBuffer += text
  }

  const client = createPiRpcClient({
    cwd,
    log,
    onLine: (line: RpcLine) => {
      // 扩展 UI 弹窗
      if (handleExtensionUiRequest(line, sendCommand, (detail) => log("RPC_IN", "extension_ui", detail))) {
        return
      }

      // 流式文本增量 / text_end
      if (line.type === "message_update") {
        const chunk = extractMessageUpdateText(line.assistantMessageEvent)
        if (chunk) {
          appendAgentOutput(chunk)
        }
        return
      }

      // 非流式或错误回复：message_end 里带完整 message
      if (line.type === "message_end") {
        const text = extractAssistantDisplayText((line as { message?: unknown }).message)
        if (text && !assistantTextBuffer.includes(text)) {
          appendAgentOutput(text, true)
        }
        return
      }

      // 自动重试状态（LLM 连不上时会重试 3 次）
      if (line.type === "auto_retry_start") {
        const retry = line as { attempt?: number; maxAttempts?: number; errorMessage?: string; delayMs?: number }
        const attempt = retry.attempt ?? "?"
        const max = retry.maxAttempts ?? "?"
        const err = retry.errorMessage ?? "unknown"
        const delaySec = Math.round((retry.delayMs ?? 0) / 1000)
        appendAgentOutput(`[重试 ${attempt}/${max}] ${err}（${delaySec}s 后）\n`, true)
        return
      }

      if (line.type === "auto_retry_end") {
        const retry = line as { success?: boolean; finalError?: string }
        if (retry.success === false && retry.finalError) {
          const msg = `[失败] ${retry.finalError}`
          if (!assistantTextBuffer.includes(msg)) {
            appendAgentOutput(`${msg}\n`, true)
          }
        }
        return
      }

      // 一轮 agent 完全结束
      if (line.type === "agent_settled") {
        if (assistantTextBuffer.trim()) {
          log("AGENT_TEXT", "aggregated", assistantTextBuffer)
        } else {
          appendAgentOutput("(agent 无文本回复，请查看日志)\n", true)
          log("AGENT_TEXT", "empty", "no text in this turn")
        }
        assistantTextBuffer = ""
        isBusy = false
        settleResolver?.()
        settleResolver = null
        output.write("\n")
        return
      }

      // prompt 被拒绝等错误
      if (line.type === "response" && line.success === false) {
        const err = String(line.error ?? "unknown error")
        output.write(`\n[错误] ${err}\n\n`)
        log("SYSTEM", "rpc_error", err)
        isBusy = false
        settleResolver?.()
        settleResolver = null
      }
    },
  })

  sendCommand = client.send

  const releaseBusyWait = (reason: string, userMessage: string): void => {
    if (!isBusy) {
      return
    }
    log("SYSTEM", reason, "released wait")
    isBusy = false
    settleResolver?.()
    settleResolver = null
    output.write(`\n${userMessage}\n\n`)
  }

  // pi 启动失败或异常退出时解除等待，避免 REPL 永久卡住
  client.child.on("error", (error) => {
    releaseBusyWait("pi_error_while_busy", `[pi 进程错误] ${error.message}`)
  })

  client.child.on("exit", () => {
    releaseBusyWait("pi_exit_while_busy", "[pi 进程已退出]")
  })

  // 查询初始状态，确认 pi 已就绪
  client.send({ type: "get_state" })

  const rl = readline.createInterface({ input, output, terminal: true })

  const shutdown = (): void => {
    log("SYSTEM", "shutdown", "user interrupt")
    client.send({ type: "abort" })
    client.close()
    rl.close()
    process.exit(0)
  }

  process.on("SIGINT", shutdown)

  while (true) {
    if (isBusy) {
      output.write("[等待 agent 回复中…]\n")
    }

    const line = await rl.question("你> ")
    const trimmed = line.trim()

    if (!trimmed) {
      continue
    }

    log("USER_IN", "prompt", trimmed)
    output.write("\npi> ")

    isBusy = true
    assistantTextBuffer = ""

    // 先注册 settled 等待，再发 prompt，避免竞态丢事件
    const settledPromise = waitForAgentSettled()
    client.send({ type: "prompt", message: trimmed })
    await settledPromise
  }
}
