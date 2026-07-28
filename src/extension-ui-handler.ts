// 处理 pi 扩展弹窗（confirm/select/input），避免 RPC 模式下 agent 卡住
import type { RpcLine } from "./pi-rpc-client.js"

// 自动应答 extension_ui_request，并写日志
export function handleExtensionUiRequest(
  line: RpcLine,
  send: (payload: Record<string, unknown>) => void,
  logUi: (detail: string | Record<string, unknown>) => void,
): boolean {
  if (line.type !== "extension_ui_request") {
    return false
  }

  const request = line as Extract<RpcLine, { type: "extension_ui_request" }>
  logUi(request as unknown as Record<string, unknown>)

  // confirm：demo 默认允许，避免阻塞
  if (request.method === "confirm") {
    send({
      type: "extension_ui_response",
      id: request.id,
      confirmed: true,
    })
    return true
  }

  // select：选第一项
  if (request.method === "select") {
    const first = request.options?.[0]
    send({
      type: "extension_ui_response",
      id: request.id,
      value: first ?? "",
    })
    return true
  }

  // input / editor：返回空字符串
  if (request.method === "input" || request.method === "editor") {
    send({
      type: "extension_ui_response",
      id: request.id,
      value: "",
    })
    return true
  }

  // notify / setStatus 等 fire-and-forget，无需回复
  const fireAndForget = new Set(["notify", "setStatus", "setWidget", "setTitle", "set_editor_text"])
  if (fireAndForget.has(request.method)) {
    return true
  }

  // 未知 dialog：cancel 以免 pi 永久阻塞、agent_settled 永不到达
  send({
    type: "extension_ui_response",
    id: request.id,
    cancelled: true,
  })
  return true
}
