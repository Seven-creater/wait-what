import { $, blank, state } from "./state.js"
import { el } from "./text.js"
import { renew, show } from "./render.js"
import { cloud, place, store } from "./store.js"
import { see } from "./lesson.js"
import { drawAsk } from "./threads.js"
import { draw } from "./main.js"

export function drawShelf() {
  const docs = store.list()
  // 刚开始讲、还没存过的那份也要列出来
  if (state.app.sections.length && !docs.some(d => d.id === state.app.id)) docs.unshift({id: state.app.id, title: state.app.title, at: state.app.at})
  renew($("docs"), [docs, state.app.id, state.app.title], () => docs.length ? docs.map(d => {
    const kill = el("button", {class: "kill", "aria-label": `删除「${d.title || "没有标题"}」`, title: "删除", onclick: () => {
      // 第一下变成红字「确定删除」，3 秒内再点一下才删
      if (!kill.classList.contains("sure")) {
        kill.classList.add("sure"); kill.textContent = "确定删除"
        return setTimeout(() => { kill.classList.remove("sure"); kill.textContent = "×" }, 3000)
      }
      store.drop(d.id)
      if (d.id === state.app.id) { state.app = blank(); sessionStorage.removeItem("now"); show.reset() }
      $("docs").state = null; draw()
    }}, "×")
    const name = d.id === state.app.id ? state.app.title : d.title
    return el("div", {class: "doc", "aria-current": d.id === state.app.id},
      el("button", {class: "title", title: name, onclick: () => d.id !== state.app.id && open(store.read(d.id))}, name || "没有标题"),
      el("small", {}, new Date(d.at).toLocaleDateString("zh-CN", {month: "numeric", day: "numeric"})), kill)
  }) : [el("p", {class: "none"}, "学过的内容会列在这里。")])
}

/* 打开一份：先存当前这份，换过去，清掉选区，恢复它的阅读位置 */
export function open(doc) {
  store.save(state.app); state.app = doc; state.picks = []; state.target = null
  sessionStorage.setItem("now", doc.id); show.reset(); see("book"); drawAsk(); draw(); place.back()
}
$("fresh").onclick = () => {
  store.save(state.app); state.app = blank(); state.picks = []
  sessionStorage.removeItem("now"); show.reset(); drawAsk(); draw(); $("material").focus()
}

// 换电脑
export function drawSync() {
  const {code, left, typing, note} = cloud
  renew($("sync"), [code, left?.asks, typing, note], () => [
    left && left.asks <= 20 ? el("p", {}, `今天还能问 ${left.asks} 次`) : null,
    typing && code ? el("p", {}, "这台电脑的同步码 ", el("button", {class: "plain", title: "点一下复制", onclick: () => {
      navigator.clipboard?.writeText(code); cloud.note = "已复制。在另一台电脑上点「换电脑」，输进去就行。"; drawSync() }}, code)) : null,
    typing ? el("form", {class: "row", onsubmit: e => { e.preventDefault(); useCode(e.target.elements[0].value) }},
      el("input", {"aria-label": "另一台电脑的同步码", placeholder: "或者输入另一台电脑的码", autocomplete: "off"}), el("button", {}, "用它")) : null,
    el("button", {class: "plain", onclick: () => { cloud.typing = !cloud.typing; cloud.note = ""; drawSync() }}, typing ? "收起" : "换电脑"),
    note ? el("p", {}, note) : null])
}
async function useCode(typed) {
  cloud.note = "正在换……"; drawSync()
  try { await cloud.hello(typed); cloud.typing = false; cloud.note = "换好了，两台电脑上的内容已经合在一起。" }
  catch (error) { cloud.note = error.message }
  drawSync()
}

const fold = folded => {
  $("shelf").classList.toggle("folded", folded)
  $("fold").setAttribute("aria-expanded", !folded); $("fold").setAttribute("aria-label", folded ? "展开内容栏" : "收起内容栏")
  localStorage.setItem("study-panes-folded", folded ? 1 : "")
}
$("fold").onclick = () => fold(!$("shelf").classList.contains("folded"))
// 第一次来：窗口窄于 1100 像素就先收起，让讲解宽一点
fold(localStorage.getItem("study-panes-folded") === null ? innerWidth < 1100 : !!localStorage.getItem("study-panes-folded"))
