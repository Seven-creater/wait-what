import { $, MAC, nextId, state } from "./state.js"
import { el, inline, settled } from "./text.js"
import { keyed, renew, show } from "./render.js"
import { go } from "./cite.js"
import { ask, status } from "./ask.js"
import { lessonText } from "./lesson.js"
import { draw } from "./main.js"

export function drawAsk() {
  const here = state.target ? [] : state.picks           // 选区来自回答时，右上不显示它
  $("picked").replaceChildren(here.length ? pickLine(here)
    : el("p", {class: "none"}, `选中讲解就问那部分，不选就问整篇，按住 ${MAC ? "⌘" : "Ctrl"} 可以多选`))
  $("mine").placeholder = here.length ? "怎么问都行：为什么、举例、列表……" : "问整篇：讲了什么、三句话概括……"
  if (!$("quick").firstChild) $("quick").append(enter("问", () => send($("mine").value)))
  if (window.Highlight) CSS.highlights.set("picked", new Highlight(...state.picks.map(p => p.range)))
  drawPickedHere()
}
/* 选中了什么，一行写完：第一段的开头 + 「N 字」或「等 N 处」 + × */
export const pickLine = list => el("div", {class: "pick"},
  el("span", {class: "line"}, ...inline(list[0].quote.replace(/\s+/g, " "))),
  el("small", {}, list.length > 1 ? `等 ${list.length} 处` : `${list[0].quote.replace(/\s/g, "").length} 字`),
  el("button", {"aria-label": "不问这些了", title: "不问这些了", onclick: unpick}, "×"))

export function unpick() {
  if (!state.target) { $("mine").value = ""; fit() }
  state.picks = []; state.target = null; getSelection().removeAllRanges(); drawAsk()
}
/* 提问框平时一行高，字多了长高，最多 150 像素 */
export function fit() { const box = $("mine"); box.style.height = ""; if (box.scrollHeight > box.clientHeight) box.style.height = Math.min(150, box.scrollHeight + 2) + "px" }
$("mine").addEventListener("input", fit)
$("mine").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send($("mine").value) } })
export function send(text) { const q = text.trim(); if (!q) return $("mine").focus(); newThread(q) }

const ENTER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 5v6a4 4 0 0 1-4 4H5"/><path d="M9 10l-5 5 5 5"/></svg>'
export function enter(label, onclick) {
  const button = el("button", {class: "send", "aria-label": label, title: `${label}（回车）`, onclick})
  button.innerHTML = ENTER          // 全项目唯一用 innerHTML 的地方，内容是写死的
  return button
}

export function newThread(q) {
  const thread = {id: nextId("t"), quotes: state.picks.map(p => p.quote), marks: [...new Set(state.picks.flatMap(p => p.marks))], open: true, turns: []}
  state.app.threads.forEach(t => t.open = false)       // 新问题展开，别的都收起
  state.app.threads.push(thread); unpick(); turn(thread, q)
  $("threads").scrollTop = 0                           // 新问题在最上面
}

const WANTS_EXAMPLE = /(举|来|给|换|要).{0,6}例|例子|打个?比方|比喻|类比/, NO_EXAMPLE = /(不要|别|不用|无需|没有).{0,4}(例|比方|比喻|类比)/

export function turn(thread, q, picked = []) {
  const one = {q, quotes: picked.map(p => p.quote), marks: [...new Set(picked.flatMap(p => p.marks))],
    kind: WANTS_EXAMPLE.test(q) && !NO_EXAMPLE.test(q) ? "example" : "free",
    history: thread.turns.filter(t => t.text).map(t => ({q: asking(t), text: said(t)}))}
  thread.turns.push(one); run(thread, one)
  requestAnimationFrame(() => document.querySelector(`[data-turn="${thread.id}.${thread.turns.length - 1}"]`)
    ?.scrollIntoView({block: thread.turns.length > 1 ? "start" : "nearest", behavior: "smooth"}))
}
/* 在回答里选中一段接着问时，把那段原话带给模型，它才知道你指的是哪几个字 */
export const asking = one => one.quotes?.length ? `关于你上面回答里的${one.quotes.map(x => `「${x}」`).join("和")}：${one.q}` : one.q
export const run = (thread, one) => ask({kind: one.kind, question: asking(one), quotes: thread.quotes, history: one.history, lesson: lessonText()}, one)

/* 例子最后一行「一句话：」不显示 */
const BRIEF = /\n*[ \t]*\**一句话[：:]\**[ \t]*([^\n]*)\s*$/
export const split = text => { const hit = text.match(BRIEF); return hit ? {text: text.slice(0, hit.index).trim(), brief: hit[1].replace(/[。.]\s*$/, "").trim()} : {text: text.trim(), brief: ""} }
export const said = one => one.kind === "example" ? split(one.text).text : one.text

export function drawThreads() {
  $("threads").children[1].hidden = state.app.threads.length > 0     // 没问过时显示提示语
  keyed($("threads").lastElementChild, [...state.app.threads].reverse(), t => {
    // 第一次画这个问题时才建，之后只更新内容，打了一半的字不会丢
    const more = el("textarea", {"aria-label": "接着问", placeholder: "接着问这里"})
    const sendHere = () => {
      const q = more.value.trim(); if (!q || !t.turns.every(x => x.done)) return
      const mine = state.target === t.id ? state.picks : []          // 是从这个问题的回答里选的才带上
      more.value = ""; if (mine.length) unpick(); turn(t, q, mine)
    }
    more.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendHere() } }
    return el("div", {class: "item"},
      el("button", {class: "head", onclick: () => { t.open = !t.open; draw() }}),
      el("div", {class: "in"}, el("div"), el("div"), el("div", {class: "picked-here"}), el("div", {class: "again"}, more, enter("问", sendHere))))
  }, (node, t) => {
    const [head, body] = node.children, first = t.quotes[0]?.replace(/[$*]/g, "").replace(/\s+/g, " ") || "整篇"
    head.setAttribute("aria-expanded", !!t.open); body.hidden = !t.open
    renew(head, [t.turns[0].q, t.open], () => [el("b", {}, t.turns[0].q), t.open ? null : el("span", {}, first)])
    if (!t.open) return
    // 选中的原话，点一下回到左边
    renew(body.children[0], [t.quotes, !!window.katex], () => t.quotes.length
      ? t.quotes.map(q => el("button", {class: "from", title: "回到选中的地方", onclick: () => go(t.marks[0])}, el("span", {class: "clip"}, ...inline(q.replace(/\n+/g, " ")))))
      : [el("p", {class: "from"}, "问的是整篇")])
    t.turns.forEach((one, i) => {
      let box = body.children[1].children[i]; const src = `${t.id}.${i}`
      if (!box) body.children[1].append(box = el("div", {"data-turn": src}, el("div", {class: "q"}), el("div", {class: "answer", "data-zone": ""}), el("div")))
      box.children[0].hidden = !i                       // 第一轮的问题就是标题，不重复显示
      renew(box.children[0], [one.q, one.quotes, !!window.katex], () => [
        ...(one.quotes || []).map(q => el("button", {class: "from", title: "回到选中的地方", onclick: () => go(one.marks[0])}, el("span", {class: "clip"}, ...inline(q.replace(/\n+/g, " "))))),
        el("p", {}, one.q)])
      show(box.children[1], src, one.done === true ? said(one) : settled(said(one)))   // 没写完的公式先不显示
      renew(box.children[2], [one.error, !one.text, one.done, one.phase], () => status(one, () => run(t, one)))
    })
  })
  drawPickedHere()
}
/* 每个问题下面：从它的回答里选中的那段，一行，放在「接着问这里」上面 */
export function drawPickedHere() {
  for (const node of $("threads").lastElementChild.children) {
    const box = node.querySelector(".picked-here"), mine = state.target === node.dataset.id ? state.picks : []
    if (box) renew(box, [mine.map(p => p.quote), !!window.katex], () => mine.length ? [pickLine(mine)] : [])
    const more = node.querySelector(".again textarea")
    if (more) more.placeholder = mine.length ? "接着问选中的这段" : "接着问这里"
  }
}
