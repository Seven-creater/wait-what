export const SHELF = "study-panes-3:"     // 存档键名前缀，存档样子一改就把 3 加一
export const blank = () => ({id: Date.now().toString(36), title: "", at: Date.now(), material: "", wish: "", sections: [], threads: [], count: 0})
export const state = {
  app: blank(),      // 当前这份学习内容
  picks: [],         // 选中的几段
  target: null,      // 选中的内容来自哪个问题；null 是讲解或原文
  marks: {},         // 地址 → {threads: [问题 id…]}
  running: new Map(),// 正在生成的回答 → AbortController
  keep: [],          // 这次鼠标操作开始前已经选中的（多选用）
}
export const $ = id => document.getElementById(id)
export const MAC = /mac|iphone|ipad/i.test(navigator.userAgentData?.platform || navigator.platform || "")
export const nextId = kind => kind + ++state.app.count     // s1、t2、s3……同一份内容里不会重复
