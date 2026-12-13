import { $, state } from "./state.js"
import { blocks, el, inline } from "./text.js"
import { cited, sourceKey } from "./cite.js"
import { draw } from "./main.js"

export function show(box, src, text, big) {
  const list = blocks(text, src === "m"), answer = /^t/.test(src)
  list.forEach((block, b) => {
    const spots = block.parts.map((_, s) => state.marks[`${src}|${b}|${s}`])
    const key = JSON.stringify([block.type, block.text, block.tight, !!window.katex, answer && sourceKey(), spots.map(x => x?.threads)])
    const old = box.children[b]
    if (old?.state === key) return                      // 没变，不动它
    const sentence = (part, s) => [el("span", {
      class: "s" + (spots[s]?.threads.length ? " asked" : ""),     // 被问过就有下划线
      "data-at": `${src}|${b}|${s}`,
    }, ...(answer ? cited(part) : inline(part)))]                  // 回答里的原话要变成链接，见 09
    let node
    if (block.type === "pre") node = el("pre", {}, el("code", {class: "s", "data-at": `${src}|${b}|0`}, block.text))
    else if (block.type === "hr") node = el("hr")
    else if (block.type === "table") { let s = 0; node = el("div", {class: "grid"}, el("table", {}, ...block.rows.map((row, r) => el("tr", {}, ...row.map(cell => el(r ? "td" : "th", {}, ...sentence(cell, s++))))))) }
    else node = el(block.type === "h2" && !big ? "h3" : block.type, {
      class: block.text.startsWith("对回原文") ? "back" : block.tight ? "tight" : "",
      style: block.item ? `padding-left:${block.item * 1.1}em;text-indent:-1.1em` : null,   // 列表项的圆点挂在外面
    }, ...block.parts.flatMap(sentence))
    node.state = key
    old ? old.replaceWith(node) : box.append(node)
  })
  while (box.children.length > list.length) box.lastChild.remove()
}
// 换内容时清空讲解、原文、问题列表三个容器（见 10）
show.reset = () => { for (const box of [$("book"), $("origin").firstElementChild, $("threads").lastElementChild]) box.replaceChildren() }

/* 一小块区域：状态没变就不动它，所以打了一半的字、有焦点的按钮不会被打断 */
export function renew(box, state, kids) {
  state = JSON.stringify(state)
  if (box.state === state) return
  box.state = state
  box.replaceChildren(...kids().filter(Boolean))
}

/* 一个列表：按 id 找回已有的节点，只调整顺序和内容，不整个重建 */
export function keyed(box, items, make, fill) {
  items.forEach((item, i) => {
    let node = [...box.children].find(x => x.dataset.id === item.id)
    if (!node) { node = make(item); node.dataset.id = item.id }
    if (box.children[i] !== node) box.insertBefore(node, box.children[i] || null)
    fill(node, item)
  })
  while (box.children.length > items.length) box.lastChild.remove()
}

let waiting = false
export const soon = () => { if (!waiting) { waiting = true; requestAnimationFrame(() => { waiting = false; draw() }) } }
