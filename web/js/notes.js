import { $, state } from "./state.js"
import { blocks, el } from "./text.js"
import { said } from "./threads.js"

$("save").onclick = () => {
  const told = text => blocks(text).map(block => {
    if (block.type === "pre") return "```\n" + block.text + "\n```"
    if (block.type === "table") return block.rows.map((row, r) => `| ${row.join(" | ")} |` + (r ? "" : "\n|" + row.map(() => " --- |").join(""))).join("\n")
    return {h2: "## ", h3: "### ", blockquote: "> ", hr: "---"}[block.type] + block.parts.join("")
  }).join("\n\n").replaceAll("undefined", "")
  const quoted = list => (list || []).map(q => "> " + q.replace(/\n/g, "\n> "))
  // 点了「停」或者刷新时没写完的，笔记里在正文后面标一行，回头看不会以为回答就这么短
  const unfinished = one => one.error?.startsWith("已停下") || one.error === "上次没讲完。"
  const mark = one => unfinished(one) ? "\n\n> （这条回答没写完）" : ""
  const asked = state.app.threads.map(t => [`### ${t.turns[0].q}`, ...quoted(t.quotes),
    ...t.turns.filter(x => x.text).flatMap((x, i) => [...(i ? [...quoted(x.quotes), `**${x.q}**`] : []), said(x).replace(/^(#{1,6}) /gm, (_, h) => "#".repeat(Math.min(6, h.length + 3)) + " ") + mark(x)])
  ].join("\n\n")).join("\n\n")
  const blob = new Blob([[...state.app.sections.map(x => { const text = told(x.text); return text && text + mark(x) }), asked && "## 我问过的\n\n" + asked].filter(Boolean).join("\n\n")], {type: "text/markdown"})
  const link = el("a", {href: URL.createObjectURL(blob), download: `${state.app.title || "学习笔记"}.md`})
  document.body.append(link); link.click(); link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)   // 不能点完马上作废，有的浏览器来不及下载
}
