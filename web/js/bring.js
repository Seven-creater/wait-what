import { $ } from "./state.js"
import { el } from "./text.js"
import { cloud } from "./store.js"
import { drawSync } from "./shelf.js"

export const bringNote = (text, bad) => { $("bringNote").textContent = text; $("bringNote").className = bad ? "err" : "none" }
function put(text, from) {
  const box = $("material"), now = box.value.trim(), all = (now ? now + "\n\n" : "") + text.trim()   // 已有内容就接在后面
  box.value = all
  bringNote(all.length > 12000 ? `读好了${from}，现在一共 ${all.length} 字。一次最多 12000 字，先删到只剩要学的那一节。`
                               : `读好了${from}。看一眼框里的文字对不对，再点「开始讲」。`, all.length > 12000)
}
async function bring(file) {
  if (!file) return
  $("startError").textContent = ""; bringNote(`正在读 ${file.name}`)
  try {
    const text = /\.pdf$/i.test(file.name) || file.type === "application/pdf" ? await readPdf(file)
      : file.type.startsWith("image/") ? await readImage(file)
      : /\.(txt|md|markdown)$/i.test(file.name) || file.type.startsWith("text/") ? await file.text()
      : (() => { throw Error("只能导入 PDF、图片和 txt 文件。") })()
    put(text, `「${file.name}」`)
  } catch (error) { bringNote(/[一-鿿]/.test(error.message) ? error.message : "这个文件没读出来，换一个试试。", true) }
}

async function readPdf(file) {
  const pdf = await import("/vendor/pdfjs/pdf.min.mjs")             // 用到时才加载，1.7MB
  pdf.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs"
  const doc = await pdf.getDocument({data: await file.arrayBuffer()}).promise, pages = []
  for (let n = 1; n <= doc.numPages; n++) {
    bringNote(`正在读第 ${n} / ${doc.numPages} 页`)
    const {items} = await (await doc.getPage(n)).getTextContent()
    let out = "", lastY = null, lastH = 0
    for (const item of items) {
      if (!("str" in item)) continue
      const y = item.transform[5], h = item.height || lastH
      // 换了一行就换行；行距比字高的 1.8 倍还大，说明是新的一段，空一行
      if (lastY !== null && Math.abs(y - lastY) > 1 && item.str.trim()) out += Math.abs(lastY - y) > (h || 10) * 1.8 ? "\n\n" : "\n"
      out += item.str
      if (item.str.trim()) { lastY = y; lastH = h || lastH }
    }
    pages.push(out.trim())
  }
  const text = pages.filter(Boolean).join("\n\n")
  if (text.replace(/\s/g, "").length < 20) throw Error("这个 PDF 里读不出文字，可能是扫描版。把要学的那页截图，再用图片导入。")
  return text
}

async function readImage(file) {
  bringNote("正在读图片里的字，大约 5 到 15 秒")
  const picture = await createImageBitmap(file), scale = Math.min(1, 2000 / Math.max(picture.width, picture.height))
  const canvas = Object.assign(document.createElement("canvas"), {width: Math.round(picture.width * scale), height: Math.round(picture.height * scale)})
  const pen = canvas.getContext("2d")
  pen.fillStyle = "#fff"; pen.fillRect(0, 0, canvas.width, canvas.height)          // 透明背景的 PNG 先铺白，不然转 JPEG 变黑
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height)
  return (await reading({kind: "image", data: canvas.toDataURL("image/jpeg", .9)})).text
}
async function reading(body) {
  await cloud.ready
  const got = await cloud.call("/api/read", "POST", body)
  if (got.left) { cloud.left = got.left; drawSync() }
  return got
}

export const LINK = /^(https?:\/\/|www\.)\S+$/i
export async function readLink(url) {
  bringNote("正在读网页")
  try {
    const got = await reading({kind: "url", url: /^https?:\/\//i.test(url) ? url : "https://" + url})
    $("material").value = ""; put(got.text, got.title ? `「${got.title}」` : "这个网页")
  } catch (error) { bringNote(error.message, true) }
}

// 绑定事件
$("pickFile").onclick = () => $("file").click()
$("file").onchange = () => { bring($("file").files[0]); $("file").value = "" }     // 清空，下次选同一个文件也能触发
for (const [name, on] of [["dragenter", true], ["dragover", true], ["dragleave", false], ["drop", false]])
  $("start").addEventListener(name, e => {
    if (!e.dataTransfer?.types.includes("Files")) return
    e.preventDefault(); $("start").classList.toggle("over", on)
    if (name === "drop") bring(e.dataTransfer.files[0])
  })
$("material").addEventListener("paste", e => {
  const file = [...e.clipboardData.files].find(f => f.type.startsWith("image/")), text = e.clipboardData.getData("text/plain").trim()
  if (file) { e.preventDefault(); bring(file) }
  else if (LINK.test(text) && !$("material").value.trim()) { e.preventDefault(); $("material").value = text; readLink(text) }
})

// 开始页的三个示例按钮
const SAMPLES = {
  "归并排序": "归并排序是一种分治算法。它把长度为 n 的数组递归地对半拆分，直到子数组长度为 1，然后自底向上两两归并。每层归并的总代价为 Θ(n)，递归树的高度为 ⌈log2 n⌉，因此时间复杂度为 Θ(n log n)，且与输入是否有序无关。归并过程需要 Θ(n) 的辅助空间，因此不是原地排序，但它是稳定的。",
  "缩放点积注意力": "Scaled dot-product attention 将 query 与所有 key 做点积，除以 sqrt(d_k) 后经 softmax 得到权重，再对 value 加权求和：Attention(Q,K,V)=softmax(QK^T/sqrt(d_k))V。当 d_k 较大时，点积的量级随之增大，把 softmax 推到梯度极小的区域，因此需要用 1/sqrt(d_k) 进行缩放。多头注意力把 Q、K、V 分别线性投影 h 次并行计算，使模型能同时关注来自不同表示子空间的信息。",
  "比较优势": "一国即使在所有商品的生产上都具有绝对优势，仍能从贸易中获益，因为决定贸易模式的是比较优势而非绝对优势。比较优势指以更低的机会成本生产某种商品的能力。若甲国生产 1 单位布需放弃 2 单位酒，乙国需放弃 4 单位酒，则甲国在布上、乙国在酒上具有比较优势，双方在介于 2 与 4 之间的交换比率上贸易都会变好。"
}
Object.entries(SAMPLES).forEach(([name, text]) => $("samples").append(el("button", {onclick: () => { $("material").value = text; $("material").focus() }}, `试试：${name}`)))
