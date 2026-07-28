// 交互 REPL：读用户输入，经 RPC 发给 pi；终端只显示最终回复，事件全写日志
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

// 当前是否在等待 agent 回复
let isBusy = false

// 本轮 assistant 文本缓冲（仅 settled 时一次性输出）
let assistantTextBuffer = ""

// 启动 REPL 主循环
export async function runReplLoop(cwd: string, logsDir: string): Promise<void> {
  const { filePath, log } = createInteractionLogger(logsDir)

  log("SYSTEM", "start", `log_file=${filePath} cwd=${cwd}`)

  output.write("Pi Agent RPC 交互 Demo\n")
  output.write("wrap pi --mode rpc；终端仅显示最终回复；事件以多行 JSON 写入日志\n")
  output.write(`日志: ${filePath}\n\n`)

  // send 引用延后赋值，供 onLine 回调使用
  let sendCommand: (payload: Record<string, unknown>) => void = () => {}

  // 静默累积 assistant 文本，不刷到终端
  const accumulateAssistantText = (text: string): void => {
    if (!text) {
      return
    }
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

      // 流式文本：只缓冲，不显示
      if (line.type === "message_update") {
        const chunk = extractMessageUpdateText(line.assistantMessageEvent)
        if (chunk) {
          accumulateAssistantText(chunk)
        }
        return
      }

      // message_end：仅累积错误文本（正常正文已由 text_delta 缓冲，避免重复）
      if (line.type === "message_end") {
        const message = (line as { message?: unknown }).message as {
          role?: string
          errorMessage?: string
          stopReason?: string
        } | undefined
        const isError =
          message?.role === "assistant" &&
          (Boolean(message.errorMessage) || message.stopReason === "error")
        if (isError) {
          const text = extractAssistantDisplayText(message)
          if (text && !assistantTextBuffer.includes(text)) {
            accumulateAssistantText(text.endsWith("\n") ? text : `${text}\n`)
          }
        }
        return
      }

      // 一轮 agent 完全结束：此时才输出到终端
      if (line.type === "agent_settled") {
        const finalText = assistantTextBuffer.trim()
        if (finalText) {
          output.write(`${finalText}\n`)
          log("AGENT_TEXT", "final", finalText)
        } else {
          output.write("(无文本回复，详见日志)\n")
          log("AGENT_TEXT", "empty", "no text in this turn")
        }
        assistantTextBuffer = ""
        isBusy = false
        settleResolver?.()
        settleResolver = null
        output.write("\n")
        return
      }

      // prompt 被拒绝：终端提示错误
      if (line.type === "response" && line.success === false) {
        const err = String(line.error ?? "unknown error")
        output.write(`[错误] ${err}\n\n`)
        log("SYSTEM", "rpc_error", err)
        isBusy = false
        settleResolver?.()
        settleResolver = null
      }
    },
  })

  sendCommand = client.send

  // pi 子进程是否仍在运行（退出后不可再 prompt）
  let piAlive = true

  const releaseBusyWait = (reason: string, userMessage: string): void => {
    if (!isBusy) {
      return
    }
    log("SYSTEM", reason, userMessage)
    isBusy = false
    settleResolver?.()
    settleResolver = null
    output.write(`\n${userMessage}\n\n`)
  }

  client.child.on("error", (error) => {
    releaseBusyWait("pi_error_while_busy", `[pi 进程错误] ${error.message}`)
  })

  client.child.on("exit", () => {
    piAlive = false
    if (isBusy) {
      releaseBusyWait("pi_exit_while_busy", "[pi 进程已退出]")
    } else {
      log("SYSTEM", "pi_exit", "pi process exited")
      output.write("\n[pi 进程已退出，请重启 demo]\n\n")
    }
  })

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
      output.write("[等待 pi 回复中…]\n")
    }

    const line = await rl.question("你> ")
    const trimmed = line.trim()

    if (!trimmed) {
      continue
    }

    if (!piAlive) {
      output.write("[pi 未运行，请重启 demo]\n")
      continue
    }

    log("USER_IN", "prompt", trimmed)
    output.write("\npi> ")

    isBusy = true
    assistantTextBuffer = ""

    const settledPromise = waitForAgentSettled()
    client.send({ type: "prompt", message: trimmed })
    await settledPromise
  }
}
