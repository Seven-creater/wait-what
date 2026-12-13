import { $, blank, nextId, state } from "./state.js"
import { ask } from "./ask.js"
import { open } from "./shelf.js"
import { place } from "./store.js"
import { LINK, bringNote, readLink } from "./bring.js"
import { draw } from "./main.js"

export const see = which => {
  place.keep()                                        // 记一下读到哪（见 10）
  const was = $("book").hidden ? "origin" : "book"
  $("book").hidden = which !== "book"; $("origin").hidden = which !== "origin"
  $("seeBook").setAttribute("aria-pressed", which === "book"); $("seeOrigin").setAttribute("aria-pressed", which === "origin")
  if (was !== which) place.show(which)                // 刚显示的这一栏，滚到记住的位置
}
$("seeBook").onclick = () => see("book")
$("seeOrigin").onclick = () => see("origin")

$("begin").onclick = () => {
  const text = $("material").value.trim()
  if (LINK.test(text)) return readLink(text)                                  // 框里只有一个网址，先去读网页（见 10）
  if (text.length < 10) { $("startError").textContent = "先贴一段学习内容。"; return }
  if (text.length > 12000) { $("startError").textContent = `这段有 ${text.length} 字，一次最多 12000 字，先贴其中一节。`; return }
  $("startError").textContent = ""; bringNote("")
  open({...blank(), material: text, wish: $("wish").value.trim()})          // 新建一份，见 10
  lesson({kind: "explain", wish: state.app.wish})
  $("material").value = $("wish").value = ""
}
$("wish").addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); $("begin").click() } })
$("material").addEventListener("keydown", e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.isComposing) { e.preventDefault(); $("begin").click() } })

export function lesson(body, title) {
  const section = {id: nextId("s"), asked: title || "", body}
  state.app.sections.push(section)
  ask(body, section)
  if (title) {   // 接着讲的新一节：切回讲解，滚到新一节的开头
    see("book")
    requestAnimationFrame(() => $("book").querySelector(`[data-section=${section.id}]`)?.scrollIntoView({block: "start", behavior: "smooth"}))
  }
}

export const lessonText = () => state.app.sections.map(x => x.text).join("\n\n")

// 接着讲主线（左下输入框）
$("more").firstElementChild.onsubmit = e => {
  e.preventDefault(); const text = $("question").value.trim()
  if (!text || state.app.sections.some(x => !x.done)) return $("question").focus()   // 上一节还在写，先不发
  $("question").value = ""
  // 右边最近问过的两个问题：只有这句话提到了右边的内容，才带上
  const recent = state.app.threads.slice(-2).map(t => t.turns.at(-1)).filter(Boolean)
    .map(one => ({q: one.q, text: one.text.slice(0, 800)}))
  const pointsRight = /右边|旁边|刚才|刚刚|那个|问过|问的/.test(text)
  const body = {kind: "follow", question: text, lesson: lessonText()}
  if (pointsRight && recent.length) body.recent = recent
  lesson(body, text)
}
$("question").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("more").firstElementChild.requestSubmit() } })

export function reveal(id) {
  const one = state.app.threads.find(x => x.id === id); if (!one) return
  for (const x of state.app.threads) x.open = x === one        // 只留它展开，不然它会被别的长回答埋住
  draw()
  const node = document.querySelector(`[data-id=${id}]`)
  node?.scrollIntoView({block: "start", behavior: "smooth"})
  node?.animate([{background: "var(--step-bg)"}, {background: "transparent"}], 1600)
}

// 点左边有下划线的句子，右边只展开那一个问题，滚到它的顶上
for (const sheet of [$("book"), $("origin")]) sheet.addEventListener("click", e => {
  if (!getSelection().isCollapsed || e.target.closest("button")) return
  // 点在两行字之间的空隙里，e.target 是段落不是句子，用 caretRangeFromPoint 找最近的那句
  const caret = document.caretRangeFromPoint?.(e.clientX, e.clientY)
  const near = e.target.closest(".s") || caret && (caret.startContainer.nodeType === 1 ? caret.startContainer : caret.startContainer.parentElement).closest(".s")
  const here = near && state.marks[near.dataset.at]
  if (here?.threads.length) reveal(here.threads.at(-1))       // 最近问的那个
})
