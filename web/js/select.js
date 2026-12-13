import { $, state } from "./state.js"
import { drawAsk, unpick } from "./threads.js"

export function settle() {
  const sel = getSelection()
  if (!sel.rangeCount || sel.isCollapsed) return                      // 什么都没选
  const up = node => node.nodeType === 1 ? node : node.parentElement
  const zone = up(sel.anchorNode).closest("[data-zone]") || up(sel.focusNode).closest("[data-zone]")
  if (!zone) return                                                   // 选的不是能提问的地方

  // 1. 复制一份选区再改，不动浏览器的
  const range = sel.getRangeAt(0).cloneRange()
  // 2. 拖出了栏外：起点或终点不在这个 zone 里，就收回到 zone 的开头或结尾
  if (!zone.contains(range.startContainer)) range.setStart(zone, 0)
  if (!zone.contains(range.endContainer)) range.setEnd(zone, zone.childNodes.length)
  // 3. 起点或终点落在一个公式中间，就扩到整个公式。半个公式没有意义
  const formula = node => up(node).closest("[data-tex]")
  if (formula(range.startContainer)) range.setStartBefore(formula(range.startContainer))
  if (formula(range.endContainer)) range.setEndAfter(formula(range.endContainer))

  // 4. 算出碰到了哪几句：和选区有交集、而且交集里有真文字（不只是空白）的句子
  const spans = [...zone.querySelectorAll(".s")].filter(s => {
    if (!range.intersectsNode(s)) return false
    const part = document.createRange(); part.selectNodeContents(s)
    if (part.compareBoundaryPoints(Range.START_TO_START, range) < 0) part.setStart(range.startContainer, range.startOffset)
    if (part.compareBoundaryPoints(Range.END_TO_END, range) > 0) part.setEnd(range.endContainer, range.endOffset)
    return part.toString().trim()
  })

  // 5. 取出选中的文字：公式换回原始写法，块和块之间换行，表格格子之间空格
  const copy = range.cloneContents()
  copy.querySelectorAll(".asked-for,button").forEach(x => x.remove())
  copy.querySelectorAll("[data-tex]").forEach(x => x.replaceWith(`$${x.dataset.tex}$`))
  copy.querySelectorAll("p,h2,h3,pre,blockquote,tr,article").forEach(x => x.append("\n"))
  copy.querySelectorAll("td,th").forEach(x => x.append(" "))
  const quote = copy.textContent.replace(/\n{2,}/g, "\n").trim()
  if (!spans.length || !quote) return

  const pick = {quote, range, marks: spans.map(s => s.dataset.at), context: spans[0].textContent}
  // 6. 来自哪里。和上一次不是同一个地方，就不保留上一次的
  const home = zone.closest("#threads [data-id]")?.dataset.id || null
  if (home !== state.target) state.keep = []
  state.target = home
  state.picks = [...state.keep.filter(p => p.quote !== quote), pick]
  drawAsk()                                   // 更新提问区那一行（见 09）

  // 7. 等双击、三击结束了再挪光标（见第五节第 1 条）
  const box = home ? zone.closest("[data-id]").querySelector(".again textarea") : $("mine")
  settle.timer = setTimeout(() => {
    if (!/^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName)) box.focus({preventScroll: true})
  }, 550)
}

let dragging = null      // 这次按下时在哪个 zone 里

addEventListener("mousedown", e => {
  clearTimeout(settle.timer)                          // 又开始点了，别急着挪光标
  dragging = e.target.closest("[data-zone]")
  // detail 是这是第几下点击。只在第一下决定 keep，第二、三下（双击、三击）沿用
  if (dragging && e.detail < 2)
    state.keep = e.shiftKey ? state.picks.slice(0, -1)            // Shift：替换最后一处
               : e.metaKey || e.ctrlKey ? [...state.picks]         // ⌘/Ctrl：保留全部，再加一处
               : []                                                // 普通：重新选
  // Shift 拉长：光标早就跳到提问框了，浏览器的选区已经没了。先把上一次的选区恢复回去，浏览器才能接着拉长
  const last = state.picks.at(-1)?.range
  if (e.shiftKey && last && getSelection().isCollapsed && dragging)
    try { getSelection().setBaseAndExtent(last.startContainer, last.startOffset, last.endContainer, last.endOffset) } catch {}
})

function follow(e) {
  const box = dragging?.getBoundingClientRect(), sel = getSelection()
  if (!box || !sel.rangeCount || !dragging.contains(sel.anchorNode) || e.clientX > box.left && e.clientX < box.right) return false
  const text = (dragging.querySelector("article") || dragging).getBoundingClientRect()
  const y = Math.min(Math.max(e.clientY, box.top + 2), Math.min(box.bottom, innerHeight) - 2)
  const spot = document.caretRangeFromPoint?.(e.clientX >= box.right ? text.right - 3 : text.left + 3, y)
  if (spot && dragging.contains(spot.startContainer)) sel.extend(spot.startContainer, spot.startOffset)
  return true                                          // 告诉调用的人：我改过选区了
}
addEventListener("mousemove", e => { if (e.buttons === 1 && dragging) requestAnimationFrame(() => dragging && follow(e)) })

addEventListener("mouseup", e => {
  const pulled = follow(e), began = dragging; dragging = null
  if (!began) return
  // 普通单击（不是拖、不是双击、没按修饰键）：放掉之前选的。
  // 必须等这次点击结束（setTimeout 0）再看选区是不是空的：如果是双击的第一下，第二下马上会选中词，不能把它放掉
  if (e.detail === 1 && !pulled && !e.shiftKey && !e.metaKey && !e.ctrlKey && state.picks.length)
    setTimeout(() => { if (getSelection().isCollapsed) { state.picks = []; state.target = null; drawAsk() } })
  // 三击：浏览器选到段落里第一个公式就停了。自己把整段选上
  const block = e.detail > 2 && !pulled && e.target.closest?.("p,h2,h3,pre,blockquote,td,th")
  setTimeout(() => { if (block && began.contains(block)) getSelection().selectAllChildren(block); settle() })
})

// Shift + 方向键改选区
addEventListener("keyup", e => {
  if (e.shiftKey && /^(Arrow|Home|End|Page)/.test(e.key) && !/^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName)) { state.keep = []; settle() }
})
addEventListener("keydown", e => {
  const typing = /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName)
  // ⌘A：不在打字时，或者提问框是空的时，选中左边整篇
  if (e.key === "a" && (e.metaKey || e.ctrlKey) && !$("desk").hidden && (!typing || document.activeElement === $("mine") && !$("mine").value)) {
    e.preventDefault(); document.activeElement.blur()
    getSelection().selectAllChildren($("origin").hidden ? $("book") : $("origin"))
    state.keep = []; settle()
  }
  if (e.key === "Escape" && state.picks.length) unpick()
})

// 光标在提问框里时，浏览器的选区已经没了，学生按 ⌘C 会复制不到东西。所以：输入框里没有选中文字时，复制的是 picks
addEventListener("copy", e => {
  const box = document.activeElement
  if (state.picks.length && box.tagName === "TEXTAREA" && box.selectionStart === box.selectionEnd) {
    e.clipboardData.setData("text/plain", state.picks.map(p => p.quote).join("\n\n")); e.preventDefault()
  }
})
