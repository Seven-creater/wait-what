import { $ } from "./state.js"
import { el } from "./text.js"

// 四道题：存档用的名字、题目、选项。选项要和 server/storage.py 的 FEEDBACK 一致，服务器只收这些
const QUESTIONS = [
  ["what", "你这次用它学的是？", ["课程资料", "论文或技术文档", "面试题", "其他"]],
  ["smooth", "问完问题以后，接着往下读顺不顺？", ["很顺", "还行", "不顺"]],
  ["vs_chat", "和直接在聊天框（ChatGPT、豆包等）里问相比，你更想用哪个学？", ["停一下", "差不多", "聊天框"]],
  ["again", "下次学东西还会用它吗？", ["会", "看情况", "不会"]],
]
const box = $("feedbackBox"), send = $("feedbackSend"), error = $("feedbackError")
let picks = {}, timer      // picks：每道题选了的选项，没选的没有

$("feedbackQuestions").append(...QUESTIONS.map(([key, title, options]) => {
  const row = el("div", {class: "row"})
  for (const option of options) row.append(el("button", {type: "button", "aria-pressed": "false", onclick: e => {
    picks[key] = option
    for (const other of row.children) other.setAttribute("aria-pressed", other === e.currentTarget)
    send.disabled = !picks.smooth            // 至少答了第 2 题才能提交
  }}, option))
  return el("fieldset", {}, el("legend", {}, title), row)
}))

const reset = () => {
  picks = {}
  for (const button of box.querySelectorAll("[aria-pressed]")) button.setAttribute("aria-pressed", "false")
  $("feedbackText").value = ""
  error.hidden = true; send.disabled = true
  $("feedbackBody").hidden = false; $("feedbackThanks").hidden = true
}
$("feedback").onclick = () => { reset(); box.showModal() }
$("feedbackShut").onclick = () => box.close()
box.addEventListener("close", () => clearTimeout(timer))   // 感谢还没显示够 1.5 秒就关了，别把下一次打开的窗口关掉

send.onclick = async () => {
  send.disabled = true; error.hidden = true
  try {
    const reply = await fetch("/api/feedback", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({answers: Object.fromEntries(QUESTIONS.map(([key]) => [key, picks[key] || ""])), text: $("feedbackText").value})})
    const got = await reply.json().catch(() => ({}))
    if (!reply.ok) throw Error(got.error || "没连上服务器，检查网络后再试。")
    $("feedbackBody").hidden = true; $("feedbackThanks").hidden = false
    timer = setTimeout(() => box.close(), 1500)
  } catch (e) {
    error.textContent = e.message; error.hidden = false; send.disabled = false
  }
}
