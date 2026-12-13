import { $, SHELF, blank, state } from "./state.js"
import { show } from "./render.js"
import { see } from "./lesson.js"
import { drawSync } from "./shelf.js"
import { draw } from "./main.js"

export const store = {
  last: {},   // 每份内容上次存的样子。没变就不存、不传，省得每 250 毫秒白写一次
  list: () => Object.keys(localStorage).filter(k => k.startsWith(SHELF)).map(k => {
    try { const d = JSON.parse(localStorage[k]); return {id: d.id, title: d.title, at: d.at} } catch { return null }
  }).filter(Boolean).sort((a, b) => b.at - a.at),
  save: doc => {
    if (!doc.sections.length) return                     // 还没开始讲的不存
    const {edited, ...rest} = doc, now = JSON.stringify(rest)
    if (store.last[doc.id] === now) return
    store.last[doc.id] = now; doc.edited = Date.now()    // 真的变了才更新 edited，同步靠它判断谁新
    try { localStorage.setItem(SHELF + doc.id, JSON.stringify(doc)) }
    catch { $("question").placeholder = "浏览器存不下了，删掉几份以前的内容" }
    cloud.later(doc.id)                                  // 1.5 秒后传到服务器
  },
  raw: id => { try { return JSON.parse(localStorage.getItem(SHELF + id)) } catch { return null } },
  read: id => {
    const d = store.raw(id), {edited, ...rest} = d; store.last[id] = JSON.stringify(rest)
    // 上次没写完就刷新了的，标成「上次没讲完」，页面会显示「再试一次」
    for (const one of [...d.sections, ...d.threads.flatMap(t => t.turns)])
      if (!one.done) { one.done = true; one.error = "上次没讲完。" }
    return d
  },
  drop: id => { localStorage.removeItem(SHELF + id); localStorage.removeItem("study-panes-place:" + id); delete store.last[id]; cloud.drop(id) },
}

export const cloud = {
  code: localStorage.getItem("study-panes-code") || "", left: null, note: "", typing: false, timers: {},
  async call(path, method = "GET", body) {
    const reply = await fetch(path, {method, headers: {"Content-Type": "application/json", "X-Sync-Code": cloud.code}, body: body && JSON.stringify(body)})
    const got = await reply.json().catch(() => ({}))
    if (!reply.ok) throw Object.assign(Error(got.error || "没连上服务器。"), {status: reply.status})
    return got
  },
  /* 启动时，或者学生输入了另一台电脑的码时调用 */
  async hello(typed) {
    let got
    try { got = await cloud.call("/api/me", "POST", {code: typed || cloud.code}) }
    catch (error) {
      if (typed || error.status !== 404) throw error      // 学生手输的码不对，告诉他
      got = await cloud.call("/api/me", "POST", {})        // 服务器不认识我们记住的码（数据被清了）：拿个新的
    }
    cloud.code = got.code; cloud.left = got.left
    localStorage.setItem("study-panes-code", got.code); drawSync()
    await cloud.pull()
  },
  /* 两边对一遍：服务器上新的拿下来，本地新的传上去，服务器上删了的本地也删 */
  async pull() {
    if (!cloud.code) return
    const rows = await cloud.call("/api/docs"), there = new Map(rows.map(r => [r.id, r]))
    for (const row of rows) {
      const mine = store.raw(row.id)
      if (row.id === state.app.id && state.running.size) continue     // 学生正在用的、正在生成的，不从他手底下换掉
      if (row.gone) {
        if (mine && (mine.edited || 0) <= row.edited) {
          localStorage.removeItem(SHELF + row.id)
          localStorage.removeItem("study-panes-place:" + row.id)
          if (row.id === state.app.id) { state.app = blank(); sessionStorage.removeItem("now"); show.reset() }
        }
      } else if (!mine || (mine.edited || 0) < row.edited) {
        const doc = await cloud.call("/api/docs/" + row.id)
        try { localStorage.setItem(SHELF + row.id, JSON.stringify(doc)) } catch { continue }
        if (row.id === state.app.id) { state.app = store.read(row.id); show.reset() }
      }
    }
    for (const {id} of store.list()) {
      const row = there.get(id)
      if (!row || (store.raw(id).edited || 0) > row.edited) cloud.push(id)
    }
    draw()
  },
  later(id) { clearTimeout(cloud.timers[id]); cloud.timers[id] = setTimeout(() => cloud.push(id), 1500) },
  async push(id) {
    const doc = store.raw(id); if (!cloud.code || !doc) return
    doc.edited ||= doc.at || Date.now()                  // 很早以前的存档没有 edited，补一个
    try { await cloud.call("/api/docs/" + id, "PUT", doc) } catch {}      // 409 说明服务器上更新，下次 pull 会拿下来
  },
  async drop(id) { try { await cloud.ready; await cloud.call("/api/docs/" + id, "DELETE") } catch {} },
}

const PLACE = "study-panes-place:"
export const place = {
  key: () => PLACE + state.app.id,
  // 启动时清一次：文章已经没了的，滚动位置记录也删掉
  sweep() { for (const key of Object.keys(localStorage)) if (key.startsWith(PLACE) && !localStorage.getItem(SHELF + key.slice(PLACE.length))) localStorage.removeItem(key) },
  saved() { let at; try { at = JSON.parse(localStorage.getItem(place.key())) } catch {}; return at || {} },
  keep() {
    clearTimeout(place.timer)
    place.timer = setTimeout(() => {
      if (!state.app.sections.length) return
      // 隐藏着的那一栏读出来的滚动位置是 0，沿用上次存的，别把记住的位置冲掉
      const at = place.saved()
      localStorage.setItem(place.key(), JSON.stringify({
        book: $("book").hidden ? at.book || 0 : $("book").scrollTop,
        origin: $("origin").hidden ? at.origin || 0 : $("origin").scrollTop,
        threads: $("threads").scrollTop,
        see: $("book").hidden ? "origin" : "book"}))
    }, 300)
  },
  show(which) { const at = place.saved(); $(which).scrollTop = at[which] || 0 },   // 刚显示的这一栏，滚到记住的位置
  back() {
    let at; try { at = JSON.parse(localStorage.getItem(place.key())) } catch {}
    if (!at) return
    see(at.see || "book")
    $("book").scrollTop = at.book || 0; $("origin").scrollTop = at.origin || 0; $("threads").scrollTop = at.threads || 0
  },
}
for (const pane of [$("book"), $("origin"), $("threads")]) pane.addEventListener("scroll", () => place.keep(), {passive: true})
