// 从 pi RPC 事件里提取应展示给用户的文本
type ContentBlock = { type?: string; text?: string; thinking?: string }

type AssistantMessage = {
  role?: string
  content?: string | ContentBlock[]
  stopReason?: string
  errorMessage?: string
}

// 从 assistant message 对象提取可读文本（含 errorMessage）
export function extractAssistantDisplayText(message: unknown): string {
  if (!message || typeof message !== "object") {
    return ""
  }

  const assistant = message as AssistantMessage

  if (assistant.role !== "assistant") {
    return ""
  }

  if (assistant.errorMessage) {
    return `[错误] ${assistant.errorMessage}`
  }

  if (typeof assistant.content === "string") {
    return assistant.content
  }

  if (!Array.isArray(assistant.content)) {
    return ""
  }

  const parts: string[] = []

  for (const block of assistant.content) {
    if (!block || typeof block !== "object") {
      continue
    }

    if (block.type === "text" && block.text) {
      parts.push(block.text)
    }
  }

  return parts.join("")
}

// 从 message_update 的 assistantMessageEvent 提取增量或整段文本
export function extractMessageUpdateText(event: unknown): string {
  if (!event || typeof event !== "object") {
    return ""
  }

  const update = event as { type?: string; delta?: string; content?: string }

  if (update.type === "text_delta" && update.delta) {
    return update.delta
  }

  if (update.type === "text_end" && update.content) {
    return update.content
  }

  return ""
}
