import { $, state } from "./state.js"
import { blocks, el, settled } from "./text.js"
import { renew, show } from "./render.js"
import { index } from "./cite.js"
import { ask, status } from "./ask.js"
import { see } from "./lesson.js"
import { drawAsk, drawThreads } from "./threads.js"
import { drawShelf, drawSync } from "./shelf.js"
import { cloud, place, store } from "./store.js"
import "./select.js"
import "./bring.js"
import "./notes.js"
import "./feedback.js"

export function draw() {
  const started = state.app.sections.length > 0
  $("start").hidden = started; $("desk").hidden = !started
  drawShelf()                         // 内容栏（见 10）
  if (!started) return
  // 1. 收集下划线表
  state.marks = {}; index()
  const spot = at => state.marks[at] ||= {threads: []}
  for (const t of state.app.threads)
    for (const at of [...t.marks, ...t.turns.flatMap(one => one.marks || [])]) spot(at).threads.push(t.id)
  // 2. 画讲解和原文
  state.app.sections.forEach((section, i) => {
    let box = $("book").children[i]
    if (!box) $("book").append(box = el("article", {"data-section": section.id}, el("div", {class: "asked-for"}), el("div"), el("div")))
    box.children[0].textContent = section.asked
    show(box.children[1], section.id, section.done === true ? section.text : settled(section.text), true)   // 没写完的公式先不显示
    renew(box.children[2], [section.error, !section.text, section.done], () => status(section, () => ask(section.body, section)))
  })
  show($("origin").firstElementChild, "m", state.app.material)   // 原文
  // 3. 目录
  const titles = state.app.sections.map(x => { const first = blocks(x.text)[0]; return /^h/.test(first?.type) ? first.text : x.asked.slice(0, 14) })
  state.app.title = titles[0] || state.app.material.slice(0, 20)
  renew($("outline"), titles, () => titles.length < 2 ? [] : titles.map((t, i) =>
    el("button", {onclick: () => { see("book"); $("book").children[i].scrollIntoView({behavior: "smooth"}) }}, t)))
  drawThreads()
  clearTimeout(draw.timer); const doc = state.app
  draw.timer = setTimeout(() => store.save(doc), 250)    // 画完 250 毫秒后存一次（见 10）
}

// 1. 恢复上次打开的那份
try { const now = sessionStorage.getItem("now"); if (now) state.app = store.read(now) } catch { sessionStorage.removeItem("now") }
// 2. 画出来，恢复阅读位置
see("book"); drawAsk(); draw(); place.sweep(); drawSync(); place.back()
// 3. 拿同步码、同步
cloud.ready = cloud.hello().catch(error => { cloud.note = `${error.message} 内容先存在这个浏览器里。`; drawSync() })
// 切回这个标签页时，拿一下另一台电脑上的改动
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && cloud.code) cloud.pull().catch(() => {}) })

// KaTeX 加载好以后重画一次页面，公式从原样文字变成排好版的样子，再恢复一次位置
const script = Object.assign(document.createElement("script"), {src: "/vendor/katex/katex.min.js", defer: true})
script.onload = () => { drawAsk(); draw(); place.back() }
document.body.append(script)

// 中间分隔线
function grip(handle, name, where) {
  const set = v => { document.documentElement.style.setProperty(name, v + "%"); localStorage.setItem("study-panes" + name, v); handle.at = v }
  handle.at = +localStorage.getItem("study-panes" + name) || where.start
  if (localStorage.getItem("study-panes" + name)) set(handle.at)
  const clamp = v => Math.round(Math.min(where.max, Math.max(where.min, v)))
  handle.onpointerdown = e => { handle.setPointerCapture(e.pointerId); handle.onpointermove = m => set(clamp(where.from(m))) }
  handle.onpointerup = () => handle.onpointermove = null
  handle.onkeydown = e => { const step = {ArrowLeft: -2, ArrowRight: 2}[e.key]; if (step) { e.preventDefault(); set(clamp(handle.at + step)) } }
}
grip($("gripX"), "--split", {start: 55, min: 28, max: 74, from: e => { const r = $("desk").getBoundingClientRect(); return (e.clientX - r.left) / r.width * 100 }})
