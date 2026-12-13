import { state } from "./state.js"
import { el } from "./text.js"
import { soon } from "./render.js"
import { cloud, store } from "./store.js"
import { drawSync } from "./shelf.js"
import { draw } from "./main.js"

export async function ask(body, into, doc = state.app) {
  Object.assign(into, {text: "", error: "", phase: "", done: false})
  const stop = new AbortController(); state.running.set(into, stop); draw()
  try {
    await cloud.ready                                  // 等拿到同步码（见 10）
    const reply = await fetch("/api/ask", {method: "POST", signal: stop.signal,
      headers: {"Content-Type": "application/json", "X-Sync-Code": cloud.code},
      body: JSON.stringify({material: doc.material, ...body})})
    const reader = reply.body.pipeThrough(new TextDecoderStream()).getReader()
    let rest = ""                                      // 上一次没收完整的半行
    for (;;) {
      const {value, done} = await reader.read()
      if (done) break
      const lines = (rest + value).split("\n"); rest = lines.pop()
      for (const line of lines) {
        const piece = JSON.parse(line)
        if (piece.error) throw Error(piece.error)
        if (piece.phase) into.phase = piece.phase
        if (piece.t) into.text += piece.t
        if (piece.done) into.done = true
        if (piece.left) { cloud.left = piece.left; drawSync() }
      }
      soon()                                           // 合并到下一帧再画（见 07）
    }
    if (!into.done) throw Error("讲到一半断了。")
  } catch (error) {
    into.error = stop.signal.aborted
      ? (into.text ? "已停下，上面是写到一半的。" : "已停下。")
      : /[一-鿿]/.test(error.message) ? error.message : "没连上服务器，检查网络后再试。"
    into.done = true
  }
  state.running.delete(into)
  doc === state.app ? draw() : store.save(doc)         // 写的时候学生换到别的内容了，就只存不画
}

export const status = (one, again) =>
  one.error ? [el("p", {class: one.error.startsWith("已停下") ? "none" : "err"}, one.error + " ", el("button", {onclick: again}, "再试一次"))]
  : !one.text ? [el("p", {class: "none"}, el("span", {class: "wait"}, one.phase || "正在想"), " ", el("button", {class: "plain", onclick: () => state.running.get(one)?.abort()}, "停"))]
  : !one.done ? [el("button", {class: "plain", onclick: () => state.running.get(one)?.abort()}, "停")]
  : []
