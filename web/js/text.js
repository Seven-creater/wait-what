export function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs))
    k === "class" ? node.className = v : k.startsWith("on") ? node[k] = v : v != null && node.setAttribute(k, v)
  node.append(...kids.filter(k => k != null))   // 字符串会变成文字节点，永远不会被当成 HTML
  return node
}

const ROW = /^\|.*\|$/
export function blocks(text, joined) {
  const out = [], lines = text.split("\n")
  let held = []
  const flush = () => { if (held.length) out.push({type: "p", text: held.join("")}); held = [] }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim(), deep = Math.min(3, Math.floor(lines[i].search(/\S|$/) / 2))
    if (line.startsWith("```")) {
      flush(); const code = []
      while (++i < lines.length && !lines[i].trim().startsWith("```")) code.push(lines[i])
      out.push({type: "pre", text: code.join("\n")})
    } else if (ROW.test(line)) {
      flush(); const rows = []
      for (; i < lines.length && ROW.test(lines[i].trim()); i++)
        if (!/^\|[\s:|-]+\|$/.test(lines[i].trim())) rows.push(lines[i].trim().slice(1, -1).split(/(?<!\\)\|/).map(x => x.trim()))
      i--; out.push({type: "table", text: JSON.stringify(rows), rows})
    } else if (!line) flush()
    else if (/^(-{3,}|\*{3,})$/.test(line)) { flush(); out.push({type: "hr", text: ""}) }
    else if (/^#{1,6}\s/.test(line)) { flush(); out.push({type: /^#\s/.test(line) ? "h2" : "h3", text: line.replace(/^#+\s*/, "").replace(/\*\*/g, "")}) }
    else if (/^>/.test(line)) { flush(); out.push({type: "blockquote", text: line.replace(/^>\s*/, "")}) }
    else if (/^(\d+[.、)]|[-•*])\s+/.test(line)) { flush(); out.push({type: "p", item: deep + 1, text: line.replace(/^[-•*]\s+/, "· ")}) }
    else if (!joined) { flush(); out.push({type: "p", text: line, tight: !!lines[i + 1]?.trim()}) }
    else if (!held.length && line.length <= 20 && !/[，。；：、,.;:!?！？）)」』"]$/.test(line)) { flush(); out.push({type: "p", text: line}) }   // 原文里单独一行的短标题：自成一段，不和下一行拼
    else held.push((held.length && /[\w)]$/.test(held.at(-1)) ? " " : "") + line)
  }
  flush()
  return out.map(b => ({...b, parts: b.rows ? b.rows.flat() : /^(p|blockquote)$/.test(b.type) ? sentences(b.text) : [b.text]}))
}

// 还在一个字一个字写的时候：没闭合的公式先不显示，等写完了一次出来
export function settled(text) {
  // 代码里的 $ 不算公式：``` 和 ``` 之间（最后一个 ``` 还没闭合时，它后面全是代码），` 和 ` 之间
  const code = []
  let fence = -1, tick = -1
  for (let i = 0; i < text.length; i++) {
    if (text.startsWith("```", i)) {
      if (fence < 0) fence = i; else { code.push([fence, i]); fence = -1 }
      i += 2
    } else if (fence < 0 && text[i] === "`") {
      if (tick < 0) tick = i; else { code.push([tick, i]); tick = -1 }
    }
  }
  if (fence >= 0) code.push([fence, text.length])
  const at = []
  for (let i = 0; i < text.length; i++)
    if (text[i] === "$" && text[i - 1] !== "\\" && !code.some(([a, b]) => a <= i && i < b)) at.push(i)   // 「\$」不算公式符号
  const inPair = new Set()
  let pairs = 0, last = -1
  for (let k = 0; k < at.length; k++)
    if (at[k + 1] === at[k] + 1) { inPair.add(at[k]); inPair.add(at[k + 1]); pairs++; last = at[k]; k++ }   // 紧挨着的两个是「$$」
  // 后面已经换段了（有空行）：公式不会跨段，这个 $ 不是公式，原样返回
  if (pairs % 2) return text.indexOf("\n\n", last + 2) < 0 ? text.slice(0, last) : text   // 「$$」是单数：最后一个独占一行的公式还没写完
  const single = at.filter(i => !inPair.has(i))
  if (single.length % 2) return text.indexOf("\n\n", single.at(-1) + 1) < 0 ? text.slice(0, single.at(-1)) : text   // 行内公式只写了一半
  return text
}

// 公式、行内代码、加粗：这几种东西里面就算有句号也不切
export const PIECE = /(\$\$[^]+?\$\$|\$[^$\n]+?\$|`[^`\n]+`|\*\*[^*\n]+\*\*)/
export function sentences(text) {
  const out = []; let now = ""
  for (const piece of text.split(PIECE)) {
    if (PIECE.test(piece)) { now += piece; continue }
    for (const bit of piece.split(/(?<=[。！？；!?][”’）」』"]?)(?![”’）」』"])/)) {
      now += bit
      // 引号还没合上，就不在这里断句：一段引文必须完整地留在一句里，原话链接才找得到它
      const open = (now.match(/[「“]/g) || []).length - (now.match(/[」”]/g) || []).length + (now.match(/"/g) || []).length % 2
      if (/[。！？；!?][”’）」』"]?$/.test(now) && open <= 0) { out.push(now); now = "" }
    }
  }
  if (now.trim()) out.push(now)
  return out
}

export function math(tex, wide) {
  const node = el(wide ? "div" : "span", {"data-tex": tex, class: wide ? "math" : ""})
  if (window.katex) katex.render(tex, node, {throwOnError: false, displayMode: wide})
  else node.textContent = tex          // KaTeX 还没加载好时先显示原样，加载好以后会整页重画
  return node
}
export function inline(text) {
  const pieces = text.split(PIECE).filter(Boolean)
  return pieces.flatMap((piece, i) => {
    // 公式后面紧跟的标点，和公式包在一起不换行。不然会出现一行开头是孤零零的「。」
    const stuck = /^\$[^$]+\$$/.test(piece) && piece.length < 28 && pieces[i + 1]?.match(/^[，。、；：！？）」,.;:!?)]+/)?.[0]
    if (stuck) { pieces[i + 1] = pieces[i + 1].slice(stuck.length); return [el("span", {class: "hold"}, math(piece.slice(1, -1), false), stuck)] }
    if (/^\$\$[^]+\$\$$/.test(piece)) return [math(piece.slice(2, -2), true)]     // 独占一行的公式
    if (/^\$[^$]+\$$/.test(piece)) return [math(piece.slice(1, -1), false)]
    if (/^`.+`$/.test(piece)) return [el("code", {}, piece.slice(1, -1))]
    if (/^\*\*.+\*\*$/.test(piece)) return [el("b", {}, ...inline(piece.slice(2, -2)))]
    return [piece.replace(/\*\*/g, "")]
  })
}
