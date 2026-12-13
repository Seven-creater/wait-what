import { state } from "./state.js"
import { blocks, el, inline } from "./text.js"
import { reveal, see } from "./lesson.js"

let sources = [], lastKey = ""
export const sourceKey = () => lastKey
// 比对时不看空格、标点、公式的 $ 符号
const plainOf = text => text.replace(/\$([^$]*)\$/g, "$1").replace(/[\s*`\\]/g, "").replace(/[，。、；：！？,.;:!?“”"「」『』（）()—…]/g, "")
export function index() {
  const key = state.app.id + state.app.sections.map(x => x.text.length).join() + "|" + state.app.material.length
  if (key === lastKey) return                         // 讲解没变就不重建
  lastKey = key; sources = []
  const add = (src, text) => blocks(text, src === "m").forEach((block, b) => block.parts.forEach((part, s) => {
    const plain = plainOf(part); if (plain.length >= 4) sources.push({at: `${src}|${b}|${s}`, plain})
  }))
  state.app.sections.forEach(x => add(x.id, x.text)); add("m", state.app.material)
}

export function whence(quote) {
  // 引文常常跨好几句，中间用「……」省掉一段：拆开逐段比
  const bits = quote.split(/……|…|\.{3}/).map(plainOf).filter(bit => bit.length >= 5)
  if (!bits.length) return []
  // 一句属于这段引文：两者互相包含，或者这句里有连续 10 个字被一字不差地引了
  const shares = (plain, bit) => plain.includes(bit) || plain.length >= 6 && bit.includes(plain)
    || plain.length >= 14 && [0, plain.length - 10].some(at => bit.includes(plain.slice(at, at + 10)))
  const hits = sources.filter(x => bits.some(bit => shares(x.plain, bit)))
  const told = hits.filter(x => x.at[0] === "s")      // 讲解和原文都对得上时，优先讲解
  const best = told.length ? told : hits
  return best.length && best.length <= 8 ? best.map(x => x.at) : []   // 对上太多句说明是句常见的话，不链
}

const QUOTED = /「[^」\n]{4,}?」|“[^”\n]{4,}?”|"[^"\n]{4,}?"/g
export function cited(text) {
  const out = []; let from = 0
  for (const hit of text.matchAll(QUOTED)) {
    const spots = whence(hit[0].slice(1, -1))
    if (!spots.length) continue                       // 改写的、强调用的引号，不链
    out.push(...inline(text.slice(from, hit.index)),
      el("a", {class: "cite", href: "#", title: "在左边看这句", onclick: e => { e.preventDefault(); e.stopPropagation(); back(spots) }}, ...inline(hit[0])))
    from = hit.index + hit[0].length
  }
  return from ? [...out, ...inline(text.slice(from))] : inline(text)
}
export function back(spots) {
  go(spots[0])
  for (const at of spots) document.querySelector(`[data-at="${at}"]`)
    ?.animate([{background: "var(--step-bg)"}, {background: "var(--step-bg)", offset: .7}, {background: "transparent"}], 2400)
}

export function go(at) {
  if (!at) return
  const src = at.split("|")[0]
  if (src === "m" || src[0] === "s") see(src === "m" ? "origin" : "book")      // 左边：切到讲解或原文
  else reveal(src.split(".")[0])                                              // 某个回答：展开那个问题
  const spot = document.querySelector(`[data-at="${at}"]`); if (!spot) return
  const a = spot.getBoundingClientRect(), b = spot.closest(".sheet,.pane").getBoundingClientRect()
  if (a.top < b.top || a.bottom > b.bottom) spot.scrollIntoView({block: "center", behavior: "smooth"})   // 已经看得见就不滚
  spot.animate([{background: "var(--step-bg)"}, {background: "transparent"}], 1400)
}
